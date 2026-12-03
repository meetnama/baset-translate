export async function api(url, options = {}) {
  const res = await fetch(url, { credentials: 'include', ...options });
  return res;
}
