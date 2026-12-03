export const DEFAULT_APP_NAME = 'LingoTrust Translate';

export function productHeading(appName) {
  return appName && appName !== DEFAULT_APP_NAME ? appName : 'Translate';
}

export function bytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

export function extOf(name) {
  return (name.split('.').pop() || '').toLowerCase();
}

export function checkUploadFiles(list, allowedExts) {
  const allowed = new Set((allowedExts || []).map((e) => String(e).toLowerCase()));
  const next = [];
  const skipped = [];
  for (const file of Array.from(list || [])) {
    const ext = extOf(file.name);
    const hasDot = String(file.name || '').includes('.');
    if (!file.size) skipped.push(`${file.name}: empty file`);
    else if (!hasDot || !ext) skipped.push(`${file.name}: missing file type`);
    else if (allowed.size && !allowed.has(ext)) skipped.push(`${file.name}: .${ext} is not supported`);
    else {
      next.push({
        id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        size: file.size,
        file,
      });
    }
  }
  return { next, skipped };
}
