// The run being shown, so a page reload or a dropped connection can come back to it.
export const ACTIVE_RUN_KEY = 'lt.activeRun';

export function rememberRun(id, user) {
  try {
    localStorage.setItem(ACTIVE_RUN_KEY, JSON.stringify({ id, user: user || '' }));
  } catch {
    /* storage blocked: resume is just not available */
  }
}

export function forgetRun() {
  try {
    localStorage.removeItem(ACTIVE_RUN_KEY);
  } catch {
    /* ignore */
  }
}

export function recalledRunId(user) {
  try {
    const saved = JSON.parse(localStorage.getItem(ACTIVE_RUN_KEY) || 'null');
    return saved && saved.id && (saved.user || '') === (user || '') ? String(saved.id) : null;
  } catch {
    return null;
  }
}

// About 30 seconds of failed checks before giving up (the server keeps translating).
export const POLL_MAX_FAILURES = 25;
