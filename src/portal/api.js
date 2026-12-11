// Thin client for the auth API. The server decides roles; the browser only follows redirects.
import i18n from '../i18n/index.js';

// Every request says which language the page is in, so the server answers errors in it.
const lang = () => ({ 'Accept-Language': i18n.resolvedLanguage || 'en' });

// Pages that need a session. If it ends there (expired, idle timeout, signed out elsewhere), go to the login page.
export const PRIVATE = ['/admin', '/account', '/welcome', '/terms'];
let leaving = false;
export function sessionEnded() {
  if (!PRIVATE.includes(location.pathname.replace(/(.)\/+$/, '$1'))) return false;
  if (!leaving) { leaving = true; location.replace('/login?expired=1'); }
  return true;
}
// A request that ended the session never settles, so the page shows no error while it navigates away.
const never = () => new Promise(() => {});

// Also notice an ended session while the page just sits open: on return to the tab, and every minute.
export function watchSession() {
  const check = () => { if (document.visibilityState === 'visible') api.me().catch(() => {}); };
  document.addEventListener('visibilitychange', check);
  window.addEventListener('focus', check);
  const timer = setInterval(check, 60000);
  return () => { document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check); clearInterval(timer); };
}

async function call(method, path, body) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body ? { ...lang(), 'Content-Type': 'application/json' } : lang(),
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (res.status === 401 && !path.startsWith('/api/auth/') && sessionEnded()) return never();
  if (!res.ok) throw Object.assign(new Error(data.error || i18n.t('portal.common.errors.generic')), { status: res.status });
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
  messages: (status) => call('GET', `/api/admin/messages?status=${status}`),
  messageStatus: (id, status) => call('POST', `/api/admin/messages/${id}`, { status }),
  readAllMessages: () => call('POST', '/api/admin/messages/read-all', {}),
  inviteCustomer: (body) => call('POST', '/api/admin/customers/invite', body),
  addCustomer: (body) => call('POST', '/api/admin/customers', body),
  staffOrder: (body) => call('POST', '/api/admin/orders', body),
  placeOrder: (items, note) => call('POST', '/api/orders', { items, note }),
  myOrders: () => call('GET', '/api/orders'),
  adminOrders: (status) => call('GET', `/api/admin/orders?status=${status}`),
  updateOrder: (id, status, staffNote) => call('POST', `/api/admin/orders/${id}`, { status, staff_note: staffNote }),
  settings: () => call('GET', '/api/admin/settings'),
  outreach: () => call('GET', '/api/admin/outreach'),
  setOutreach: (key, body) => call('POST', `/api/admin/outreach/${key}`, body),
  saveSettings: (values) => call('POST', '/api/admin/settings', { values }),
  invoices: (frm, to) => call('GET', `/api/admin/invoices?frm=${frm}&to=${to}`),
  setDelivery: (orderId, method, to) => call('POST', `/api/admin/orders/${orderId}/delivery`, { method, to }),
  removeOrderFile: (orderId, fileId) => call('POST', `/api/admin/orders/${orderId}/files/${fileId}/remove`, {}),
  sendOrderFiles: (orderId) => call('POST', `/api/admin/orders/${orderId}/send-files`, {}),
  issueInvoice: (orderId, treatment, supplyDate) => call('POST', `/api/admin/orders/${orderId}/invoice`, { treatment, supply_date: supplyDate }),
  creditInvoice: (id, reason) => call('POST', `/api/admin/invoices/${id}/credit`, { reason }),
  markPaid: (id, paidDate) => call('POST', `/api/admin/invoices/${id}/paid`, { paid_date: paidDate }),
  myInvoices: () => call('GET', '/api/invoices'),
  products: () => call('GET', '/api/admin/products'),
  createProduct: (p) => call('POST', '/api/admin/products', p),
  updateProduct: (id, p) => call('POST', `/api/admin/products/${id}`, p),
  deleteProduct: (id) => call('POST', `/api/admin/products/${id}/delete`, {}),
  importProducts: (rows) => call('POST', '/api/admin/products/import', rows),
  companyLookup: (number, country) => call('GET', `/api/company-lookup/${encodeURIComponent(number)}?country=${encodeURIComponent(country || 'IT')}`),
  removeDocument: (id) => call('POST', `/api/application/documents/${id}/remove`, {}),
  terms: () => call('GET', '/api/terms'),
  signTerms: (version, name, title, agree, specificApproval, strokes) =>
    call('POST', '/api/terms/sign', { version, name, title, agree, specific_approval: specificApproval, strokes }),
  phoneLink: (version, name, title) => call('POST', '/api/terms/phone-link', { version, name, title }),
  phoneLinkSigner: (id, name, title) => call('POST', `/api/terms/phone-link/${id}/signer`, { name, title }),
  phoneLinkStatus: (id) => call('GET', `/api/terms/phone-link/${id}`),
  signPage: (token) => call('GET', `/api/sign/${encodeURIComponent(token)}`),
  signOnPhone: (token, strokes, agree, specificApproval) =>
    call('POST', `/api/sign/${encodeURIComponent(token)}`, { strokes, agree, specific_approval: specificApproval }),
};

// Uploads send the file itself as the body (PDF, JPG or PNG, up to 10 MB).
export async function uploadDocument(kind, file) {
  const res = await fetch(`/api/application/documents?kind=${encodeURIComponent(kind)}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { ...lang(), 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
    body: file,
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401 && sessionEnded()) return never();
  if (!res.ok) throw new Error(res.status === 413 ? i18n.t('portal.common.errors.fileTooBig') : data.error || i18n.t('portal.common.errors.uploadFailed'));
  return data;
}

// Staff: a file for digital delivery of an order (any of the types the server lists, up to 10 MB).
export async function uploadOrderFile(orderId, file) {
  const res = await fetch(`/api/admin/orders/${orderId}/files`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { ...lang(), 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(file.name) },
    body: file,
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401 && sessionEnded()) return never();
  if (!res.ok) throw new Error(res.status === 413 ? i18n.t('portal.common.errors.orderFileTooBig', { name: file.name }) : data.error || i18n.t('portal.common.errors.uploadFailed'));
  return data;
}

export const docUrl = {
  orderFile: (id) => `/api/documents/order-file/${id}`,
  orderFiles: (ref) => `/api/documents/order-files/${encodeURIComponent(ref)}`,
  invoice: (number) => `/api/documents/invoice/${encodeURIComponent(number)}`,
  proforma: (ref) => `/api/documents/proforma/${encodeURIComponent(ref)}`,
  kyc: (id) => `/api/documents/kyc/${id}`,
  agreement: (id) => `/api/documents/agreement/${id}`,
};
export const exportUrl = (name, frm, to) => `/api/admin/exports/${name}?frm=${frm}&to=${to}`;

// Server sends `home` on /api/me; this is the fallback.
export const panelFor = (role, status) =>
  role === 'admin' ? '/admin' : status === 'approved' ? '/terms' : '/welcome';
