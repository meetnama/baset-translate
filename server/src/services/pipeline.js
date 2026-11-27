const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const config = require('../config');
const { createTmsClient } = require('../tms');
const { resolveSetup } = require('./setups');
const { recordWordStat } = require('./wordStats');
const { decodeMultipartFilename, safeDownloadFilename } = require('../util/filenames');
const {
  scanDownloadForPromptLeak,
  sanitizeUploadBuffer,
  canonicalText,
  quotaChargeWords,
  segmentFollowedInstructions,
  outputRevealedHiddenPayload,
  estimateUploadWords,
  neutralizeActiveMarkup,
} = require('../util/promptSafety');
const { getQuotaStatus, reserveRunQuota, commitQuotaHold, releaseQuotaReservation, releaseRunQuota } = require('../auth');
const { publicErrorText } = require('../util/publicError');

/** @type {Map<string, object>} */
const runs = new Map();

/** True while any run is queued or processing (auto-reload busy gate). */
function hasActiveRun() {
  for (const run of runs.values()) {
    if (run.status !== 'completed' && run.status !== 'failed') return true;
  }
  return false;
}

/** True for 0-byte files and UTF-8 BOM-only (EF BB BF) uploads. */
function isEmptyUploadBuffer(buffer) {
  if (!buffer || buffer.length === 0) return true;
  if (
    buffer.length === 3 &&
    buffer[0] === 0xef &&
    buffer[1] === 0xbb &&
    buffer[2] === 0xbf
  ) {
    return true;
  }
  return false;
}

function publicFileError(err) {
  const raw = String(err?.message || '').trim();
  const detailReason = err?.detail ? reasonFromDetail(err.detail) : '';
  let msg = raw;
  if (/^upstream request failed/i.test(raw) && detailReason) msg = detailReason;
  if (!msg && detailReason) msg = detailReason;
  if (msg === 'File is empty') {
    return 'This file is empty. Add content and try again.';
  }
  if (/^Processing timed out$/i.test(msg)) {
    msg = 'Translation timed out while waiting for the translation service. The file may still be within size limits. Try again, or split a very large deck.';
  }
  if (/^Processing failed$/i.test(msg)) {
    msg = detailReason
      ? `The translation service failed this file: ${detailReason}`
      : 'The translation service failed this file and did not give a reason.';
  }
  if (/^No workflow-step downloads produced$/i.test(msg)) {
    msg = 'Translation finished, but the service did not return a file to download.';
  }
  if (/^Empty download at workflow step (\d+)$/i.test(msg)) {
    const step = msg.match(/(\d+)/)?.[1] || '';
    msg = `The translation service returned an empty file at step ${step}.`;
  }
  if (/internalerror/i.test(msg)) {
    msg = 'The translation service could not read this file. Save it as Word or plain text and try again.';
  }
  return publicErrorText(msg, 'This file failed and the server did not return a reason.');
}

function reasonFromDetail(detail) {
  if (detail && typeof detail === 'object') {
    return detail.errorDescription || detail.errorMessage || detail.message || detail.errorCode || '';
  }
  return '';
}

/** TMS project name: project_YYYY-MM-DD_HH-mm-ss_<shortId> */
function projectDateTimeName() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
  return `project_${stamp}_${uuidv4().slice(0, 8)}`;
}

function collectJobUids(importResult, asyncFinished, listedJobs) {
  const pools = [
    asyncFinished?.asyncResponse?.jobs,
    asyncFinished?.asyncResponse?.importedJobs,
    importResult?.jobs,
    importResult?.importedJobs,
    importResult?.content,
    listedJobs,
  ];
  const jobUids = [];
  const seen = new Set();
  for (const pool of pools) {
    for (const j of pool || []) {
      const uid = j?.uid || j?.jobUid || j?.id;
      if (uid && !seen.has(uid)) {
        seen.add(uid);
        jobUids.push(uid);
      }
    }
  }
  return jobUids;
}

// How long a finished run (and its folder in data/runs) is kept. RUN_RETENTION_HOURS overrides.
const RUN_TTL_MS = Math.max(1, Number(process.env.RUN_RETENTION_HOURS) || 24) * 60 * 60 * 1000;

// Every run folder made since 27 Nov 2026 holds this file. Only such folders are ever
// deleted, so run folders made before that date are never touched.
const RUN_FILE = '.lingotrust-run.json';

function isInside(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** Saves what is needed to show and download this run after a restart. */
function saveRun(run) {
  if (!run?.runDir) return;
  const data = {
    id: run.id,
    status: run.status,
    progress: run.progress,
    sourceLang: run.sourceLang,
    targetLangs: run.targetLangs,
    setupId: run.setupId,
    username: run.username,
    singleStep: Boolean(run.singleStep),
    createdAt: run.createdAt,
    files: run.files.map((f) => ({
      id: f.id,
      name: f.name,
      status: f.status,
      error: f.error || null,
      downloadPath: f.downloadPath ? path.basename(f.downloadPath) : null,
      downloadName: f.downloadName || null,
      downloads: (f.downloads || []).map((d) => ({
        id: d.id,
        name: d.name,
        path: path.basename(d.path || ''),
        step: d.step,
        stepName: d.stepName,
        lang: d.lang,
      })),
    })),
  };
  const file = path.join(run.runDir, RUN_FILE);
  try {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  } catch (err) {
    console.warn(`[run ${run.id}] could not save run state:`, err.message);
  }
}

function removeRunDir(dir) {
  // Only folders this version created (they hold RUN_FILE), and only inside data/runs.
  if (!isInside(config.runsDir, dir) || !fs.existsSync(path.join(dir, RUN_FILE))) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (err) {
    console.warn('[pipeline] could not remove old run folder:', err.message);
  }
}

const RESTART_MESSAGE = 'The app was restarted before this file finished. Start the translation again.';

/** Brings back recent runs after a restart; removes expired ones made by this version. */
function restoreRuns() {
  let entries = [];
  try {
    entries = fs.readdirSync(config.runsDir, { withFileTypes: true });
  } catch {
    return;
  }
  const cutoff = Date.now() - RUN_TTL_MS;
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(config.runsDir, entry.name);
    const file = path.join(dir, RUN_FILE);
    if (!fs.existsSync(file)) continue; // older folder: left alone
    let data;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    const created = Date.parse(data?.createdAt || '') || 0;
    if (!data?.id || data.id !== entry.name || !created) continue;
    if (created < cutoff) {
      removeRunDir(dir);
      continue;
    }
    const inDir = (name) => {
      if (!name) return null;
      const full = path.join(dir, path.basename(String(name)));
      return isInside(dir, full) && fs.existsSync(full) ? full : null;
    };
    const run = {
      ...data,
      runDir: dir,
      files: (data.files || []).map((f) => {
        const downloads = (f.downloads || [])
          .map((d) => ({ ...d, path: inDir(d.path) }))
          .filter((d) => d.path);
        const downloadPath = inDir(f.downloadPath);
        const ready = f.status === 'ready' && (downloads.length || downloadPath);
        return {
          ...f,
          status: ready ? 'ready' : 'failed',
          error: ready ? null : (f.status === 'failed' && f.error ? f.error : RESTART_MESSAGE),
          downloads,
          downloadPath,
          path: null,
          _jobParts: [],
        };
      }),
    };
    setProgress(run);
    runs.set(run.id, run);
  }
}

function pruneOldRuns() {
  const cutoff = Date.now() - RUN_TTL_MS;
  for (const [id, run] of runs.entries()) {
    const created = Date.parse(run.createdAt || '') || 0;
    const done = run.status === 'completed' || run.status === 'failed';
    if (done && created && created < cutoff) {
      runs.delete(id);
      if (run.runDir) removeRunDir(run.runDir);
    }
  }
}
function ensureDirs() {
  fs.mkdirSync(config.runsDir, { recursive: true });
}

function publicDownloads(file, singleStep) {
  let list = Array.isArray(file.downloads) ? file.downloads : [];
  if (singleStep && list.length > 1) {
    const byLang = new Map();
    for (const d of list) byLang.set(d.lang || '_', d);
    list = [...byLang.values()];
  }
  return list.map((d) => ({
    id: d.id,
    name: d.name,
    step: d.step,
    stepName: d.stepName,
    lang: d.lang,
  }));
}

function publicRun(run) {
  const singleStep = Boolean(run.singleStep);
  return {
    id: run.id,
    status: run.status,
    progress: run.progress,
    sourceLang: run.sourceLang,
    targetLangs: run.targetLangs,
    setupId: run.setupId,
    customerId: run.setupId,
    singleStep,
    createdAt: run.createdAt,
    files: run.files.map((f) => {
      const downloads = publicDownloads(f, singleStep);
      return {
        id: f.id,
        name: f.name,
        status: f.status,
        error: f.error || undefined,
        downloadName: (singleStep ? downloads[0]?.name : f.downloadName) || f.downloadName || undefined,
        downloads,
      };
    }),
  };
}

function setProgress(run) {
  const total = run.files.length || 1;
  const weights = { queued: 0, processing: 0.5, ready: 1, failed: 1 };
  const sum = run.files.reduce((a, f) => a + (weights[f.status] ?? 0), 0);
  run.progress = Math.round((sum / total) * 100);
  if (run.files.every((f) => f.status === 'ready' || f.status === 'failed')) {
    run.status = run.files.some((f) => f.status === 'ready') ? 'completed' : 'failed';
    if (run.status === 'completed' && run.files.every((f) => f.status === 'ready')) {
      run.progress = 100;
    }
  } else if (run.files.some((f) => f.status === 'processing')) {
    run.status = 'processing';
  }
}

async function createRun({ files, sourceLang, targetLangs, setupId, username, quotaRemainingAtStart }) {
  ensureDirs();
  pruneOldRuns();
  const id = uuidv4();
  const setup = resolveSetup(setupId);
  const owner = username ? String(username).trim() : null;
  const planned = files.map((f) => {
    let estimate = 0;
    try {
      estimate = estimateUploadWords(fs.readFileSync(f.path), f.originalname) || 0;
    } catch {
      estimate = 0;
    }
    return {
      id: uuidv4(),
      name: decodeMultipartFilename(f.originalname),
      status: 'queued',
      path: f.path,
      size: f.size,
      estimate,
      error: null,
      downloadPath: null,
      downloadName: null,
      _projectUid: null,
      _jobParts: [],
    };
  });

  if (owner) {
    const hold = reserveRunQuota(owner, id, planned);
    if (!hold.ok) {
      const err = new Error(hold.error);
      err.code = 'QUOTA';
      err.wordQuota = hold.status || null;
      throw err;
    }
  }

  const runDir = path.join(config.runsDir, id);
  try {
    fs.mkdirSync(runDir, { recursive: true });
  } catch (err) {
    if (owner) releaseRunQuota(owner, id);
    throw err;
  }

  const liveQuota = owner ? getQuotaStatus(owner) : null;
  const run = {
    id,
    status: 'queued',
    progress: 0,
    sourceLang,
    targetLangs,
    setupId: setup.id,
    username: owner,
    quotaRemainingAtStart:
      liveQuota && !liveQuota.unlimited
        ? liveQuota.remaining + planned.reduce((sum, f) => sum + (f.estimate || 0), 0)
        : quotaRemainingAtStart == null || Number.isNaN(Number(quotaRemainingAtStart))
          ? null
          : Math.max(0, Number(quotaRemainingAtStart)),
    singleStep: Boolean(setup.singleStep),
    createdAt: new Date().toISOString(),
    runDir,
    files: planned,
  };

  runs.set(id, run);
  saveRun(run);
  processRun(run).catch((err) => {
    console.error(`[run ${id}] fatal`, err.message);
    run.status = 'failed';
    run.files.forEach((f) => {
      if (f.status !== 'ready') {
        f.status = 'failed';
        f.error = publicFileError(err);
      }
    });
    if (owner) releaseRunQuota(owner, id);
    setProgress(run);
    saveRun(run);
  });

  return publicRun(run);
}

function getRun(id) {
  const run = runs.get(id);
  return run ? publicRun(run) : null;
}

function getRunInternal(id) {
  return runs.get(id) || null;
}

/**
 * Runs include uploaded source files and translated output, so they must not be
 * readable by another signed-in user. Local deployments with authentication
 * disabled deliberately retain the original shareable behavior.
 */
function canAccessRun(run, { authEnabled, username, isAdmin = false } = {}) {
  if (!run) return false;
  if (!authEnabled) return true;
  if (isAdmin) return true;
  return Boolean(run.username) && run.username === String(username || '').trim();
}

async function processRun(run) {
  const tms = createTmsClient();
  run.status = 'processing';
  const setup = resolveSetup(run.setupId);

  // Template keeps its own MT. Otherwise attach Agent (AI setup) or account default.
  let mtUid = null;
  if (!setup.useTemplate) {
    mtUid = setup.agentMtId || null;
    if (!mtUid && typeof tms.getDefaultMtUid === 'function') {
      try {
        mtUid = await tms.getDefaultMtUid();
      } catch (err) {
        console.warn('[pipeline] could not load MT engines:', err.message);
      }
    }
  }

  for (const file of run.files) {
    file.status = 'processing';
    setProgress(run);
    saveRun(run);
    try {
      await processFile(tms, run, file, mtUid, setup);
      file.status = 'ready';
      file.error = null;
    } catch (err) {
      console.error(`[run ${run.id}] file ${file.name}:`, err.message, err.detail || '');
      file.status = 'failed';
      file.error = publicFileError(err);
    } finally {
      if (run.username) releaseQuotaReservation(run.username, `${run.id}:${file.id}`);
    }
    setProgress(run);
    saveRun(run);
  }
}

async function processFile(tms, run, file, mtUid, setup) {
  try {
    const buffer = fs.readFileSync(file.path);
    if (isEmptyUploadBuffer(buffer)) {
      throw new Error('File is empty');
    }
    const sourceText = canonicalText(buffer, file.name);
    const projectName = projectDateTimeName();
    const useTemplate = Boolean(setup?.useTemplate);
    const templateUid = setup?.templateUid || '';
    const agentMtId = setup?.agentMtId || '';

    const project = await tms.createProject({
      name: projectName,
      sourceLang: run.sourceLang,
      targetLangs: run.targetLangs,
      mtUid: useTemplate ? undefined : mtUid,
      templateUid,
      setupId: setup?.id,
      singleStep: Boolean(setup?.singleStep),
    });
    const projectUid = project.uid || project.id;
    file._projectUid = projectUid;

    if (!useTemplate && mtUid && typeof tms.setProjectMtSettings === 'function') {
      const mtAttached = await tms.setProjectMtSettings({
        projectUid,
        targetLangs: run.targetLangs,
        mtUid,
      });
      const attached = mtAttached?.mtSettingsPerLangList || [];
      const hasEngine = attached.some(
        (row) => row?.machineTranslateSettings?.id || row?.machineTranslateSettings?.uid
      );
      if (!hasEngine) {
        console.warn('[pipeline] MT settings not attached to project', projectUid, mtUid);
      }
    }

    const jobResult = await tms.createJob({
      projectUid,
      fileBuffer: buffer,
      fileName: file.name,
      targetLangs: run.targetLangs,
    });

    const importAsyncId = jobResult?.asyncRequest?.id;
    let importFinished = null;
    if (importAsyncId && tms.waitAsync) {
      importFinished = await tms.waitAsync(importAsyncId);
    }

    let listedJobs = [];
    let jobUids = collectJobUids(jobResult, importFinished, listedJobs);
    if (!jobUids.length) {
      listedJobs = await tms.listProjectJobs(projectUid, { workflowLevel: 1 });
      jobUids = collectJobUids(null, null, listedJobs);
    }

    let workflowLevels = [1];
    if (setup?.singleStep) {
      workflowLevels = [1];
    } else if (typeof tms.getProject === 'function') {
      try {
        const proj = await tms.getProject(projectUid);
        const steps = proj.workflowSteps || [];
        if (steps.length) {
          workflowLevels = [...new Set(steps.map((s) => Number(s.workflowLevel) || 1))].sort(
            (a, b) => a - b
          );
        }
      } catch (err) {
        console.warn('[pipeline] could not read workflow steps:', err.message);
      }
    }
    if (setup?.forceThreeSteps && workflowLevels.length < 2) {
      workflowLevels = [1, 2, 3];
    }

    const quotaStatus = run.username ? getQuotaStatus(run.username) : { unlimited: true };

    const outputFileName = safeDownloadFilename(file.name);
    const base = path.parse(outputFileName).name;
    const ext = path.parse(outputFileName).ext || '';
    const saved = [];

    for (const level of workflowLevels) {
      let parts = await tms.listProjectJobs(projectUid, { workflowLevel: level });
      parts = (parts || [])
        .map((j) => ({ uid: j.uid || j.id, ...j }))
        .filter((j) => j.uid);
      if (!parts.length) {
        console.warn(`[pipeline] no jobs at workflow level ${level}`);
        continue;
      }

      const stepName =
        parts[0]?.workflowStep?.name ||
        parts[0]?.workflowStep?.abbreviation ||
        `Step ${level}`;
      const isLast = level === workflowLevels[workflowLevels.length - 1];
      const useAgent = Boolean(agentMtId) && (setup?.singleStep || (isLast && useTemplate));

      if (useAgent) {
        if (typeof tms.setProjectMtEngine === 'function') {
          await tms.setProjectMtEngine(projectUid, agentMtId);
        }
        const pre = await tms.preTranslate({
          projectUid,
          jobParts: parts,
          mtUid: agentMtId,
          overwrite: true,
        });
        if (pre?.asyncRequest?.id && tms.waitAsync) await tms.waitAsync(pre.asyncRequest.id);
      } else {
        const needsPre = parts.some((p) => {
          const s = String(p.status || '').toUpperCase();
          return s !== 'COMPLETED' && s !== 'COMPLETED_BY_LINGUIST' && s !== 'DELIVERED';
        });
        if (needsPre || level > 1) {
          const pre = await tms.preTranslate({
            projectUid,
            jobParts: parts,
            mtUid: useTemplate ? undefined : mtUid,
            useProjectSettings: useTemplate,
            overwrite: level > 1,
          });
          if (pre?.asyncRequest?.id && tms.waitAsync) await tms.waitAsync(pre.asyncRequest.id);
        }
      }

      for (const part of parts) {
        if (typeof tms.listJobSegments === 'function') {
          try {
            const segments = await tms.listJobSegments(projectUid, part.uid);
            const replaced = (segments || []).find((seg) => {
              const source = seg?.source;
              const translation = seg?.translation ?? seg?.target;
              return segmentFollowedInstructions(source, translation)
                || outputRevealedHiddenPayload(source, translation);
            });
            if (replaced) {
              throw new Error(
                'A sentence in this file was not translated and was blocked. Remove notes that tell the translator what to do, then try again.'
              );
            }
          } catch (err) {
            if (/was not translated/i.test(err.message)) throw err;
            console.warn('[pipeline] segment check skipped:', err.message);
          }
        }
        const lang = part.targetLang || 'xx';
        const downloaded = await tms.downloadTarget({
          projectUid,
          jobPartUid: part.uid,
          fileName: file.name,
        });
        if (!downloaded?.buffer?.length) {
          throw new Error(`Empty download at workflow step ${level}`);
        }
        const cleaned = sanitizeUploadBuffer(downloaded.buffer, downloaded.fileName || file.name);
        const leak = scanDownloadForPromptLeak(cleaned, downloaded.fileName || file.name, sourceText);
        if (!leak.ok) {
          throw new Error(leak.error);
        }
        const hardened = neutralizeActiveMarkup(cleaned, downloaded.fileName || file.name);
        const outExt = ext || path.parse(downloaded.fileName || '').ext || '';
        const outName = setup?.singleStep
          ? `${base}_${lang}${outExt}`
          : `${base}_v${level}_${lang}${outExt}`;
        const outPath = path.join(run.runDir, `${file.id}-${outName}`);
        fs.writeFileSync(outPath, hardened);
        saved.push({
          id: uuidv4(),
          name: outName,
          path: outPath,
          step: level,
          stepName,
          lang,
        });
      }

      if (typeof tms.setJobsStatus === 'function') {
        try {
          await tms.setJobsStatus({ projectUid, jobParts: parts, status: 'COMPLETED' });
        } catch (err) {
          // Metadata failure must be visible without discarding a valid download.
          console.warn(`[pipeline] Could not update job status for project ${projectUid}:`, err.message);
        }
        if (!setup?.singleStep) {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    }

    if (!saved.length) {
      throw new Error('No workflow-step downloads produced');
    }

    // Bill the larger of the source and the finished translation.
    // A small upload cannot hide a long result, and Chinese is not counted as one chunk.
    const chargeFiles = saved.map((d) => ({
      lang: d.lang,
      step: d.step,
      text: canonicalText(fs.readFileSync(d.path), d.name),
    }));
    const words = quotaChargeWords(sourceText, chargeFiles);
    if (run.username && !quotaStatus.unlimited) {
      const commit = commitQuotaHold(run.username, `${run.id}:${file.id}`, words);
      if (!commit.ok) {
        for (const d of saved) {
          try {
            fs.unlinkSync(d.path);
          } catch {
            /* ignore */
          }
        }
        throw new Error(
          `This translation is ${words.toLocaleString()} words, over your remaining quota (${Number(commit.remaining).toLocaleString()} left). Contact admin for more.`
        );
      }
    }
    try {
      recordWordStat({
        runId: run.id,
        projectUid,
        projectName,
        createdAt: run.createdAt,
        customerId: setup?.id,
        username: run.username,
        fileName: file.name,
        fileCount: new Set(chargeFiles.map((d) => d.lang || '_')).size || 1,
        totalWords: words,
      });
    } catch (err) {
      if (
        /over your remaining quota/i.test(err.message) ||
        /looked unsafe and was blocked/i.test(err.message)
      ) {
        throw err;
      }
      console.warn('[pipeline] word count analysis failed:', err.message);
    }

    if (setup?.singleStep && saved.length > 1) {
      const byLang = new Map();
      for (const d of saved) byLang.set(d.lang || '_', d);
      saved.length = 0;
      saved.push(...byLang.values());
    }

    file.downloads = saved;
    file.downloadPath = saved[0].path;
    file.downloadName = saved[0].name;
    file._extraDownloads = saved.slice(1).map((d) => ({ path: d.path, name: d.name }));
    file._jobParts = [];
  } finally {
    // Drop the original upload once processed (success or failure).
    if (file.path) {
      try {
        fs.unlinkSync(file.path);
      } catch {
        /* ignore */
      }
    }
  }
}

restoreRuns();
// Hourly clean-up of expired runs (does not keep the process alive).
setInterval(pruneOldRuns, 60 * 60 * 1000).unref();

module.exports = {
  createRun,
  restoreRuns,
  pruneOldRuns,
  RUN_FILE,
  hasActiveRun,
  getRun,
  getRunInternal,
  publicRun,
  canAccessRun,
  isEmptyUploadBuffer,
};
