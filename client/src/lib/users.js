export function userInitials(name) {
  const parts = String(name || '').trim().split(/[\s._-]+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((part) => part[0].toUpperCase()).join('');
  return letters || '?';
}

export function processIdFromUser(user) {
  if (!Array.isArray(user?.allowedCustomerIds)) return 'all';
  return user.allowedCustomerIds[0] || 'none';
}

export function allowedIdsFromProcess(processId) {
  if (!processId || processId === 'all') return null;
  if (processId === 'none') return [];
  return [processId];
}

export function processLabel(user, customers) {
  if (user.role === 'admin') return 'All processes';
  const id = processIdFromUser(user);
  if (id === 'all') return 'All processes';
  if (id === 'none') return 'No processes assigned';
  const c = customers.find((x) => x.id === id);
  if (c) return c.mode === 'workflow' ? `${c.name} (three-step)` : `${c.name} (one pass)`;
  return id;
}

export function userSummaryLine(user, customers) {
  if (user.role === 'admin') return 'Admin · all processes · unlimited words';
  return `${processLabel(user, customers)} · ${quotaLabel(user)}`;
}

export function quotaLabel(user) {
  if (user.role === 'admin' || user.wordQuota == null) return 'Unlimited words';
  const used = user.wordsUsed ?? 0;
  const left = user.wordsRemaining ?? Math.max(0, user.wordQuota - used);
  return `${used.toLocaleString()} / ${user.wordQuota.toLocaleString()} words · ${left.toLocaleString()} left`;
}

export function formatStatDate(dateStr) {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}
