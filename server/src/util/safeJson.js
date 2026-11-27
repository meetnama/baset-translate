/**
 * Safe saving for the small JSON data files (users, customers, word counts).
 * - Writes a temporary file, then swaps it in, so a crash cannot leave half a file.
 * - Keeps the previous good copy as <file>.bak.
 * - Reading falls back to the .bak copy; when both are unreadable it throws,
 *   so the server stops instead of silently starting with empty data.
 */
const fs = require('fs');
const path = require('path');

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function writeJsonSafe(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const text = JSON.stringify(data, null, 2);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  if (fs.existsSync(file)) {
    try {
      JSON.parse(fs.readFileSync(file, 'utf8'));
      fs.copyFileSync(file, `${file}.bak`);
    } catch {
      /* the current file is already damaged: keep the older .bak */
    }
  }
  // Windows can refuse the swap for a moment while another program reads the file.
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (err) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(err.code) || attempt >= 4) {
        fs.writeFileSync(file, text, 'utf8');
        try { fs.unlinkSync(tmp); } catch { /* ignore */ }
        return;
      }
      sleepSync(50 * (attempt + 1));
    }
  }
}

/**
 * @returns {{ data: any, source: 'file' | 'backup' | 'missing' }}
 * Throws when the file exists but neither it nor its backup can be read.
 */
function readJsonSafe(file) {
  const bak = `${file}.bak`;
  if (!fs.existsSync(file)) {
    if (!fs.existsSync(bak)) return { data: null, source: 'missing' };
  } else {
    try {
      return { data: JSON.parse(fs.readFileSync(file, 'utf8')), source: 'file' };
    } catch (err) {
      if (!fs.existsSync(bak)) {
        throw new Error(`${path.basename(file)} is damaged and there is no backup (${err.message}). Fix or restore the file, then start again.`);
      }
    }
  }
  try {
    const data = JSON.parse(fs.readFileSync(bak, 'utf8'));
    console.warn(`[data] ${path.basename(file)} could not be read; using ${path.basename(bak)} instead.`);
    return { data, source: 'backup' };
  } catch (err) {
    throw new Error(`${path.basename(file)} and its backup are both damaged (${err.message}). Fix or restore the file, then start again.`);
  }
}

module.exports = { writeJsonSafe, readJsonSafe };
