// Auto-reload the backend after source changes — only while no run is active.
//
// A timer scans mtimes across the server source tree. When files change and
// then stay quiet for quietMs, and no translation run is queued/processing
// (pipeline.hasActiveRun), it stops the HTTP server (server.close — in-flight
// requests finish), waits for the port to release, spawns a fresh detached
// `node index.js`, and exits. The launcher opens the browser, not the server
// process, so restarts never pop a tab; the still-open app tab simply
// resumes its heartbeat against the new process. Only armed in local mode
// (config.hosted deployments are managed by the hosting platform). Every
// decision is logged to <dataDir>/auto-reload.log.
const { spawn } = require('child_process');
const net = require('net');
const fs = require('fs');
const path = require('path');

const POLL_MS = 2000; // scan interval
const QUIET_MS = 5000; // changes must be this old before a restart fires
const GRACE_MS = 10000; // ignore churn right after the server starts
const BUSY_POLL_MS = 5000; // re-check busy while a run is active
const PORT_FREE_TIMEOUT_MS = 30000;

const WATCH_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.html', '.css', '.json']);
const SKIP_DIRS = new Set(['__pycache__', 'node_modules', 'dist']);

function scan(root) {
  const found = {};
  const walk = (current, prefix) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch (err) {
      return; // directory vanished or is transiently unreadable: skip it
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(full, rel);
        continue;
      }
      if (!WATCH_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      try {
        found[rel] = fs.statSync(full).mtimeMs;
      } catch (err) {
        // File vanished mid-scan: ignore it this round.
      }
    }
  };
  walk(root, '');
  return found;
}

function log(logPath, message) {
  try {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(
      logPath,
      `[${new Date().toISOString().replace('T', ' ').slice(0, 19)}] ${message}\n`
    );
  } catch (err) {
    // Logging must never break the server.
  }
}

function portFree(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => { socket.destroy(); resolve(false); });
    socket.once('error', () => { socket.destroy(); resolve(true); });
  });
}

async function waitPortFree(port, timeoutMs = PORT_FREE_TIMEOUT_MS) {
  const deadline = Date.now() + timeoutMs;
  while (!(await portFree(port))) {
    if (Date.now() > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  await new Promise((resolve) => setTimeout(resolve, 1000));
  return true;
}

function createWatcher({
  root,
  port,
  isBusy,
  gracefulStop,
  logPath,
  pollMs = POLL_MS,
  quietMs = QUIET_MS,
  graceMs = GRACE_MS,
  busyPollMs = BUSY_POLL_MS,
  spawnImpl = spawn,
  exitImpl = (code) => process.exit(code),
  nowImpl = () => Date.now(),
}) {
  const serverDir = path.dirname(root); // root is src/, child entry is src/index.js
  let known = scan(root);
  let started = nowImpl();
  let changed = null;
  let lastChange = 0;
  let stopping = false;
  const timer = setInterval(() => { void tick(); }, pollMs);
  timer.unref();

  async function tick() {
    if (stopping) return;
    let current;
    try {
      current = scan(root);
    } catch (err) {
      return; // transient filesystem problem: retry on the next poll
    }
    const diff = Object.keys({ ...known, ...current }).filter(
      (name) => current[name] !== known[name]
    );
    known = current;
    if (diff.length) {
      changed = diff;
      lastChange = nowImpl();
      return;
    }
    if (changed === null || nowImpl() - lastChange < quietMs || nowImpl() - started < graceMs) return;
    if (isBusy()) {
      log(logPath, `restart deferred, run active (${changed.length} changed files)`);
      while (isBusy()) await new Promise((resolve) => setTimeout(resolve, busyPollMs));
    }
    stopping = true;
    clearInterval(timer);
    const shown = changed.slice(0, 5).join(', ') + (changed.length > 5 ? '…' : '');
    log(logPath, `restarting: ${changed.length} changed file(s): ${shown}`);
    await gracefulStop(async () => {
      if (!(await waitPortFree(port))) {
        log(logPath, 'gave up: port did not release in time; no respawn');
        exitImpl(0);
        return;
      }
      const child = spawnImpl(process.execPath, [path.join(root, 'index.js')], {
        cwd: serverDir,
        detached: true,
        stdio: 'ignore',
        env: { ...process.env },
      });
      child.unref();
      log(logPath, 'respawned with current code');
      exitImpl(0);
    });
  }

  return {
    stop: () => { stopping = true; clearInterval(timer); },
    tick: () => tick(), // exposed for tests
  };
}

module.exports = { createWatcher, scan };
