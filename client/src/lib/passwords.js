/** Keep in sync with server `validatePasswordStrength` in auth.js */
export const COMMON_PASSWORDS = new Set(
  [
    '0000',
    '1234',
    '12345',
    '123456',
    '1234567',
    '12345678',
    '123456789',
    '1234567890',
    'password',
    'password1',
    'password12',
    'password123',
    'password123!',
    'passw0rd',
    'passw0rd!',
    'qwerty',
    'qwerty1',
    'qwerty12',
    'qwerty123',
    'qwerty123!',
    'admin',
    'admin123',
    'admin123!',
    'welcome',
    'welcome1',
    'welcome12',
    'welcome123',
    'welcome123!',
    'letmein',
    'letmein1',
    'letmein12',
    'letmein123',
    'monkey',
    'dragon',
    'master',
    'login',
    'abc123',
    'abc12345',
    'abcd1234',
    'abcd1234!',
    'changeme',
    'changeme1',
    'changeme!',
    'iloveyou',
    'sunshine',
    'princess',
    'football',
    'baseball',
    'mustang',
    'access',
    'shadow',
    'trustno1',
    'pass1234',
    'pass1234!',
    'p@ssw0rd',
    'p@ssword',
    'p@ssword1',
  ].map((s) => s.toLowerCase())
);

export const PASSWORD_HINT =
  'At least 12 characters, with upper and lower case letters, a number, and a special character (e.g. ! @ # $). Do not use the username, a common password, or a repeated pattern.';

export function isRepetitivePassword(password) {
  const s = String(password || '').toLowerCase();
  if (/(.)\1{3,}/.test(s)) return true;
  for (let size = 1; size <= 4; size += 1) {
    const unit = s.slice(0, size);
    if (!unit) continue;
    const repeats = Math.floor(s.length / size);
    if (repeats >= 3 && unit.repeat(repeats) === s.slice(0, size * repeats) && size * repeats === s.length) {
      return true;
    }
  }
  return false;
}

export function validatePasswordClient(password, username) {
  const p = String(password || '');
  if (p.length < 12) return { ok: false, error: 'Password must be at least 12 characters.' };
  if (!/[a-z]/.test(p) || !/[A-Z]/.test(p)) {
    return { ok: false, error: 'Password must include both uppercase and lowercase letters.' };
  }
  if (!/[0-9]/.test(p)) return { ok: false, error: 'Password must include a number.' };
  if (!/[^A-Za-z0-9]/.test(p)) {
    return { ok: false, error: 'Password must include a special character (e.g. ! @ # $).' };
  }
  if (COMMON_PASSWORDS.has(p.toLowerCase()) || isRepetitivePassword(p)) {
    return { ok: false, error: 'This password is too common or too easy to guess. Choose something harder.' };
  }
  const name = String(username || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const folded = p.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (name.length >= 3 && folded.length >= 3 && (folded.includes(name) || name.includes(folded))) {
    return { ok: false, error: 'Password must not contain the username.' };
  }
  return { ok: true };
}
