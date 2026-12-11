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
  start: (email, turnstile) => call('POST', '/api/auth/start', { email, turnstile }),
  nonce: () => call('GET', '/api/auth/nonce'),
  code: (email, code) => call('POST', '/api/auth/code', { email, code }),
  google: (credential, turnstile) => call('POST', '/api/auth/google', { credential, turnstile }),
  dev: (email) => call('POST', '/api/auth/dev', { email }),
  logout: () => call('POST', '/api/auth/logout', {}),
  adminStats: () => call('GET', '/api/admin/stats'),
  adminUsers: () => call('GET', '/api/admin/users'),
  application: () => call('GET', '/api/application'),
  submitApplication: (data) => call('POST', '/api/application', data),
  applications: (status) => call('GET', `/api/admin/applications?status=${status}`),
  review: (id, decision, note = '') => call('POST', `/api/admin/applications/${id}/review`, { decision, note }),
  catalog: () => call('GET', '/api/catalog'),
};

// Server sends `home` on /api/me; this is the fallback.
export const panelFor = (role, status) =>
  role === 'admin' ? '/admin' : status === 'approved' ? '/account' : '/welcome';
