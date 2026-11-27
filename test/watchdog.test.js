const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createWatcher, scan } = require('../server/src/watchdog');

function tmpRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lingotrust-watchdog-'));
  fs.writeFileSync(path.join(root, 'index.js'), '// before\n', 'utf-8');
  return root;
}

function touch(file, serial) {
  fs.utimesSync(file, new Date(serial * 1000), new Date(serial * 1000));
}

test('scan watches code files and skips vendor/build noise', () => {
  const root = tmpRoot();
  try {
    fs.mkdirSync(path.join(root, 'sub'));
    fs.writeFileSync(path.join(root, 'app.js'), 'x', 'utf-8');
    fs.writeFileSync(path.join(root, 'sub', 'util.js'), 'x', 'utf-8');
    fs.mkdirSync(path.join(root, 'node_modules'));
    fs.writeFileSync(path.join(root, 'node_modules', 'dep.js'), 'x', 'utf-8');
    fs.mkdirSync(path.join(root, 'dist'));
    fs.writeFileSync(path.join(root, 'dist', 'bundle.js'), 'x', 'utf-8');
    fs.writeFileSync(path.join(root, 'logo.png'), 'x', 'utf-8');
    assert.deepEqual(Object.keys(scan(root)).sort(), ['app.js', 'index.js', 'sub/util.js']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function build(root, overrides = {}) {
  const events = { spawns: [], exits: [] };
  let clock = 1_000_000;
  let stopped = false;
  const watcher = createWatcher({
    root,
    port: 8787,
    isBusy: () => false,
    gracefulStop: (done) => done(),
    logPath: path.join(root, 'auto-reload.log'),
    pollMs: 60000, // never fires; tests drive tick() manually
    quietMs: 5000,
    graceMs: 0,
    busyPollMs: 10,
    spawnImpl: (command, args, opts) => {
      events.spawns.push({ command, args, opts });
      return { unref() {} };
    },
    exitImpl: (code) => events.exits.push(code),
    nowImpl: () => clock,
    ...overrides,
  });
  return {
    watcher,
    events,
    advance: (ms) => { clock += ms; },
    stop: () => { if (!stopped) { stopped = true; watcher.stop(); } },
  };
}

test('watcher restarts only after the quiet window and respawns detached', async () => {
  const root = tmpRoot();
  const harness = build(root);
  try {
    await harness.watcher.tick(); // baseline: no change
    assert.deepEqual(harness.events.spawns, []);

    fs.writeFileSync(path.join(root, 'index.js'), '// after\n', 'utf-8');
    touch(path.join(root, 'index.js'), 2000);
    harness.advance(1);
    await harness.watcher.tick(); // change detected
    assert.deepEqual(harness.events.spawns, []); // quiet window not passed

    harness.advance(6000);
    await harness.watcher.tick(); // quiet reached -> restart
    assert.equal(harness.events.spawns.length, 1);
    const { command, args, opts } = harness.events.spawns[0];
    assert.equal(command, process.execPath);
    assert.match(args[0], /index\.js$/);
    assert.equal(opts.detached, true);
    assert.deepEqual(harness.events.exits, [0]);
    const logText = fs.readFileSync(path.join(root, 'auto-reload.log'), 'utf-8');
    assert.match(logText, /restarting/);
  } finally {
    harness.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('watcher defers the restart while a run is active', async () => {
  const root = tmpRoot();
  const checks = { n: 0 };
  const harness = build(root, {
    isBusy: () => ++checks.n <= 2, // busy for the first two checks
  });
  try {
    await harness.watcher.tick();
    fs.writeFileSync(path.join(root, 'index.js'), '// after\n', 'utf-8');
    touch(path.join(root, 'index.js'), 2000);
    harness.advance(1);
    await harness.watcher.tick();
    harness.advance(6000);
    await harness.watcher.tick(); // busy -> deferral, then idle -> restart
    assert.equal(harness.events.spawns.length, 1);
    const logText = fs.readFileSync(path.join(root, 'auto-reload.log'), 'utf-8');
    assert.match(logText, /restart deferred/);
    assert.match(logText, /restarting/);
  } finally {
    harness.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('watcher does nothing without changes', async () => {
  const root = tmpRoot();
  const harness = build(root);
  try {
    await harness.watcher.tick();
    await harness.watcher.tick();
    harness.advance(60000);
    await harness.watcher.tick();
    assert.deepEqual(harness.events.spawns, []);
    assert.deepEqual(harness.events.exits, []);
  } finally {
    harness.stop();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
