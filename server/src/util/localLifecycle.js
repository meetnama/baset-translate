/**
 * Local (desktop) server life: stay up while the app tab is open, stop when it closes.
 *
 * - A running translation is never cut off: shutdown waits until no run is active.
 * - Browsers slow background tabs to about one timer per minute, so the
 *   missing-heartbeat limit is longer than that.
 * - /api/shutdown is refused for requests from other websites.
 */
const HEARTBEAT_TIMEOUT_MS = 150 * 1000;
const SHUTDOWN_GRACE_MS = 2500;
const BUSY_RECHECK_MS = 5000;

function createLocalLifecycle({
  isBusy = () => false,
  exit = (code) => process.exit(code),
  log = (msg) => console.log(msg),
  heartbeatTimeoutMs = HEARTBEAT_TIMEOUT_MS,
  graceMs = SHUTDOWN_GRACE_MS,
  busyRecheckMs = BUSY_RECHECK_MS,
  now = () => Date.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  let lastHeartbeatAt = 0;
  let pending = null;
  let waitingLogged = false;

  function cancel() {
    if (pending) {
      clearTimer(pending);
      pending = null;
    }
    waitingLogged = false;
  }

  function heartbeat() {
    lastHeartbeatAt = now();
    cancel();
  }

  function finish(reason) {
    if (isBusy()) {
      if (!waitingLogged) {
        log(`${reason} — waiting for the running translation to finish first.`);
        waitingLogged = true;
      }
      pending = setTimer(() => finish(reason), busyRecheckMs);
      return;
    }
    pending = null;
    log(`${reason} — shutting down.`);
    exit(0);
  }

  function requestShutdown(reason) {
    cancel();
    pending = setTimer(() => finish(reason), graceMs);
  }

  /** Called every few seconds. */
  function checkHeartbeat() {
    if (!lastHeartbeatAt || pending) return;
    if (now() - lastHeartbeatAt <= heartbeatTimeoutMs) return;
    if (isBusy()) return;
    log('No browser heartbeat — shutting down.');
    exit(0);
  }

  return { heartbeat, requestShutdown, checkHeartbeat, cancel };
}

/**
 * The shutdown call must come from this app's own page (or a tool with no Origin),
 * never from another website open in the same browser.
 */
function shutdownRequestAllowed(req, originAllowed) {
  const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (site === 'cross-site') return false;
  const origin = req.headers.origin;
  if (origin === 'null') return false;
  if (!origin) return true; // no browser page involved (curl, scripts)
  return Boolean(originAllowed(origin));
}

module.exports = {
  createLocalLifecycle,
  shutdownRequestAllowed,
  HEARTBEAT_TIMEOUT_MS,
  SHUTDOWN_GRACE_MS,
};
