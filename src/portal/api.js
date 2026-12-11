// Thin client for the auth API. The server decides roles; the browser only follows redirects.
async function call(method, path, body) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Try again.'), { status: res.status });
  return data;
}

export const api = {
  config: () => call('GET', '/api/config'),
  me: () => call('GET', '/api/me'),
  start: (email) => call('POST', '/api/auth/start', { email }),
  code: (email, code) => call('POST', '/api/auth/code', { email, code }),
  google: (credential) => call('POST', '/api/auth/google', { credential }),
  dev: (email) => call('POST', '/api/auth/dev', { email }),
  logout: () => call('POST', '/api/auth/logout', {}),
  adminStats: () => call('GET', '/api/admin/stats'),
  adminUsers: () => call('GET', '/api/admin/users'),
};

export const panelFor = (role) => (role === 'admin' ? '/admin' : '/account');
