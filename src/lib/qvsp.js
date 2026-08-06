import { config } from '../config.js';

const BASE = config.qvsp.baseUrl;
const KEY = config.qvsp.apiKey;

class QvspError extends Error {
  constructor(message, { code, status, body } = {}) {
    super(message);
    this.name = 'QvspError';
    this.code = code;
    this.status = status;
    this.body = body;
  }
}
export { QvspError };

async function call(method, pathname, { body, timeoutMs = 30000 } = {}) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(BASE + pathname, {
      method,
      headers: {
        Authorization: `Bearer ${KEY}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(t);
    throw new QvspError(`network error calling ${method} ${pathname}: ${err.message}`, {
      code: 'network_error',
    });
  }
  clearTimeout(t);

  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }

  if (!res.ok || data?.ok === false) {
    throw new QvspError(data?.message || `QVSP ${res.status} on ${pathname}`, {
      code: data?.error || String(res.status),
      status: res.status,
      body: data,
    });
  }
  return data;
}

// Retry only on transient failures, always with the SAME idempotency key upstream.
async function callWithRetry(method, pathname, opts, { retries = 2 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await call(method, pathname, opts);
    } catch (err) {
      lastErr = err;
      const transient = ['network_error', 'checkout_unavailable', 'server_error', '500', '502'].includes(err.code);
      if (!transient) throw err;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw lastErr;
}

export const qvsp = {
  ping: () => call('GET', '/ping'),
  regions: (kind) => call('GET', `/regions?kind=${encodeURIComponent(kind)}`),
  stock: (kind, region) => {
    const q = new URLSearchParams({ kind });
    if (region) q.set('region', region);
    return call('GET', `/stock?${q.toString()}`);
  },

  // pay_with: 'checkout' (default) or 'wallet'
  createOrder(payload) {
    // skinned accounts run a live login check -> allow a long timeout, retry same key
    return callWithRetry('POST', '/orders', { body: payload, timeoutMs: 185000 }, { retries: 2 });
  },

  getOrder: (id) => call('GET', `/orders/${id}`),
  listOrders: (limit = 50) => call('GET', `/orders?limit=${limit}`),
  cancelOrder: (id) => call('POST', `/orders/${id}/cancel`),

  balance: () => call('GET', '/balance'),
  earnings: () => call('GET', '/earnings'),

  getWebhook: () => call('GET', '/webhook'),
  setWebhook: (url, rotate = false) =>
    call('PUT', '/webhook', { body: { url, ...(rotate ? { rotate_secret: true } : {}) } }),
  deleteWebhook: () => call('DELETE', '/webhook'),
  testWebhook: () => call('POST', '/webhook/test'),

  replace: (payload) => call('POST', '/replace', { body: payload }),
  getReplace: (ticketId) => call('GET', `/replace/${ticketId}`),
};
