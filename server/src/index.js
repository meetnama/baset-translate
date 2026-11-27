const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const { publicErrorText } = require('./util/publicError');
const config = require('./config');
const { authEnabled, requireAuth } = require('./auth');
const authRoutes = require('./routes/auth');
const translateRoutes = require('./routes/translate');
const customerRoutes = require('./routes/customers');
const wordStatsRoutes = require('./routes/wordStats');
const adminSyncRoutes = require('./routes/adminSync');
const pipeline = require('./services/pipeline');

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(config.runsDir, { recursive: true });

const app = express();

const { createLocalLifecycle, shutdownRequestAllowed } = require('./util/localLifecycle');

// Local only. Never stops while a translation is running (pipeline.hasActiveRun).
const lifecycle = createLocalLifecycle({ isBusy: () => pipeline.hasActiveRun() });
let watchdog = null;

function armWatchdog() {
  if (watchdog) clearInterval(watchdog);
  watchdog = setInterval(() => lifecycle.checkHeartbeat(), 5000);
}

const { createCorsOriginChecker } = require('./util/corsAllowlist');
const { useSharedLoginLimitStore, setTrustForwardedFor } = require('./util/loginRateLimit');
useSharedLoginLimitStore(path.join(config.dataDir, 'login-rate-limit.json'));
setTrustForwardedFor(config.trustForwardedFor);

const corsOriginChecker = createCorsOriginChecker(config.corsOrigin, {
  hosted: config.hosted,
  renderUrl: process.env.RENDER_EXTERNAL_URL || process.env.RENDER_SERVICE_URL || '',
});

function originAllowed(origin) {
  let ok = false;
  corsOriginChecker(origin, (_err, allowed) => { ok = Boolean(allowed); });
  return ok;
}

app.use(
  cors({
    origin: corsOriginChecker,
    credentials: true,
  })
);
app.use(express.json({ limit: '5mb' }));

app.use('/api', authRoutes);
app.use('/api', adminSyncRoutes);

// Heartbeat/shutdown public so login screen can keep local server alive.
const publicApi = new Set(['/login', '/logout', '/me', '/health', '/heartbeat', '/shutdown']);

app.use('/api', (req, res, next) => {
  if (publicApi.has(req.path)) return next();
  return requireAuth(req, res, next);
});

app.post('/api/heartbeat', (_req, res) => {
  lifecycle.heartbeat();
  res.json({ ok: true });
});

// POST only, and only from this app's page: another website cannot stop the local server.
app.post('/api/shutdown', (req, res) => {
  if (config.hosted) return res.json({ ok: true, ignored: true });
  if (!shutdownRequestAllowed(req, originAllowed)) {
    return res.status(403).json({ error: 'Shutdown is allowed only from this app.' });
  }
  lifecycle.requestShutdown('Browser closed');
  res.json({ ok: true });
});

app.use('/api', customerRoutes);
app.use('/api', wordStatsRoutes);
app.use('/api', translateRoutes);

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sendSpa(_req, res) {
  const file = path.join(publicDir, 'index.html');
  const custom = config.appName !== config.defaultAppName;
  let html = fs.readFileSync(file, 'utf8').replace(
    /<title>[^<]*<\/title>/i,
    `<title>${escapeHtml(config.appName)}</title>`
  );
  if (custom) {
    html = html.replace('<html lang="en">', '<html lang="en" data-product="custom">');
    html = html.replace('content="light"', 'content="dark"');
    html = html.replace(
      /href="https:\/\/fonts\.googleapis\.com\/css2\?[^"]+"/,
      'href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap"'
    );
    html = html.replace(
      /<link rel="icon"[^>]*>/,
      '<link rel="icon" href="/basetloc-mark.svg" type="image/svg+xml" />'
    );
  }
  res.type('html').send(html);
}

const publicDir = config.publicDir;
if (fs.existsSync(publicDir)) {
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path === '/' || req.path === '/index.html') return sendSpa(req, res);
    return next();
  });
  app.use(express.static(publicDir, { index: false }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    return sendSpa(req, res);
  });
}

app.use((err, _req, res, _next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: `File exceeds the ${config.maxUploadMb} MB limit.` });
  }
  if (err && err.name === 'MulterError') {
    const code = err.code || 'UPLOAD';
    const detail = publicErrorText(err.message, '');
    if (code === 'LIMIT_FILE_COUNT' || code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: 'Too many files in one upload. Send up to 20 files at a time.' });
    }
    return res.status(400).json({
      error: detail
        ? `Upload was rejected (${code}): ${detail}`
        : `Upload was rejected (${code}).`,
    });
  }
  console.error(err);
  res.status(500).json({
    error: publicErrorText(err && err.message, 'The server hit an unexpected error. Try again.'),
  });
});

const DEFAULT_AUTH_SECRET = 'dev-change-me-lingotrust-translate';
if (config.hosted && (!config.auth.secret || config.auth.secret === DEFAULT_AUTH_SECRET)) {
  console.error('Hosted deploy requires a strong AUTH_SECRET (do not use the default).');
  process.exit(1);
}

function onListening() {
  console.log(`${config.appName} listening on http://${config.host || 'localhost'}:${config.port} (${config.mode})`);
  if (config.hosted) {
    console.log('Hosted mode — browser close will not shut down the server.');
  } else {
    console.log('Local mode — stays up while the app tab is open; stops when you close it.');
    armWatchdog();
  }
  if (authEnabled()) {
    console.log('Auth enabled — sign-in required for API use.');
  } else {
    console.log('Auth disabled — set AUTH_ADMIN_USER and AUTH_ADMIN_PASSWORD in .env to create the first admin.');
  }
}

// Local: listen on this computer only (127.0.0.1). Hosted / Docker: config.host decides.
const server = config.host
  ? app.listen(config.port, config.host, onListening)
  : app.listen(config.port, onListening);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Close the other ${config.appName} instance and try again.`);
    process.exit(1);
  }
  throw err;
});

// Auto-reload on backend source changes; never fires while a run is active.
// Local mode only — hosted deployments are managed by the hosting platform.
if (!config.hosted) {
  const autoReload = require('./watchdog');
  autoReload.createWatcher({
    root: __dirname,
    port: config.port,
    isBusy: () => pipeline.hasActiveRun(),
    gracefulStop: (done) => server.close(() => done()),
    logPath: path.join(config.dataDir, 'auto-reload.log'),
  });
}
