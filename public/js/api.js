/** Cliente HTTP da API, com timeout e mensagens de erro legíveis. */

export class ApiError extends Error {
  constructor(message, { status, code, field } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

async function request(method, path, body, { timeout = 15000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch (err) {
    throw new ApiError(err.name === 'AbortError' ? 'O servidor demorou demais para responder.' : 'Sem conexão com o servidor do ZENITH DÓLAR.', { code: 'NETWORK' });
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 204) return null;
  let data = null;
  try { data = await res.json(); } catch { /* sem corpo */ }
  if (!res.ok) {
    const e = data?.error || {};
    throw new ApiError(e.message || `Erro ${res.status}`, { status: res.status, code: e.code, field: e.field });
  }
  return data;
}

export const api = {
  quote: () => request('GET', '/api/quote'),
  config: () => request('GET', '/api/config'),
  history: (params) => request('GET', `/api/history?${new URLSearchParams(params)}`, undefined, { timeout: 25000 }),
  conversions: (limit = 100) => request('GET', `/api/conversions?limit=${limit}`),
  saveConversion: (body) => request('POST', '/api/conversions', body),
  deleteConversion: (id) => request('DELETE', `/api/conversions/${encodeURIComponent(id)}`),
  clearConversions: () => request('DELETE', '/api/conversions'),
};
