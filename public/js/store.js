/** Estado global mínimo: cotação atual compartilhada entre as telas. */
import { api } from './api.js';

const listeners = new Set();
const state = { quote: null, error: null, loading: false, loadedAt: null };
let inflight = null;

export function getState() { return state; }

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() { for (const fn of listeners) fn(state); }

/** Carrega a cotação (reaproveita a requisição em andamento). */
export function loadQuote({ force = false } = {}) {
  if (inflight) return inflight;
  if (!force && state.quote && Date.now() - state.loadedAt < 60_000) return Promise.resolve(state.quote);
  state.loading = true;
  emit();
  inflight = api.quote()
    .then((q) => { state.quote = q; state.error = null; state.loadedAt = Date.now(); return q; })
    .catch((err) => { state.error = err; return null; })
    .finally(() => { state.loading = false; inflight = null; emit(); });
  return inflight;
}
