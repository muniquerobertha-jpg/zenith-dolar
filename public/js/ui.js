/** Pequenos utilitários de interface compartilhados pelas telas. */
import { icons } from './icons.js';
import { esc } from './format.js';

export function toast(message, type = 'info', ms = 3800) {
  const box = document.getElementById('toasts');
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.setAttribute('role', type === 'error' ? 'alert' : 'status');
  t.textContent = message;
  box.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

/** Campo de formulário padronizado. */
export function field({ id, label, value = '', prefix, suffix, hint, placeholder = '', inputmode = 'decimal', lg = false, type = 'text', attrs = '' }) {
  return `
  <div class="field">
    <label for="${id}">${esc(label)}</label>
    <div class="input-wrap">
      ${prefix ? `<span class="prefix ${lg ? 'lg' : ''}">${esc(prefix)}</span>` : ''}
      <input class="input ${lg ? 'lg' : ''} ${suffix ? 'has-suffix' : ''}" id="${id}" name="${id}" type="${type}" inputmode="${inputmode}" autocomplete="off" value="${esc(value)}" placeholder="${esc(placeholder)}" aria-describedby="${id}-err" ${attrs}>
      ${suffix ? `<span class="suffix">${esc(suffix)}</span>` : ''}
    </div>
    ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}
    <span class="error" id="${id}-err" role="alert"></span>
  </div>`;
}

/** Mostra/limpa o erro de validação de um campo. */
export function setFieldError(root, id, message) {
  const input = root.querySelector(`#${CSS.escape(id)}`);
  const err = root.querySelector(`#${CSS.escape(id)}-err`);
  if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
  if (err) err.textContent = message || '';
}

export function clearErrors(root) {
  root.querySelectorAll('[aria-invalid="true"]').forEach((n) => n.setAttribute('aria-invalid', 'false'));
  root.querySelectorAll('.error').forEach((n) => { n.textContent = ''; });
}

export function note(text, icon = 'info') {
  return `<div class="note">${icons[icon]}<span>${text}</span></div>`;
}

export function empty(text, icon = 'list') {
  return `<div class="empty">${icons[icon]}<p>${esc(text)}</p></div>`;
}

export function chipTrend(pctValue, dir, text) {
  const cls = dir === 'up' ? 'up' : dir === 'down' ? 'down' : 'flat';
  const ic = dir === 'up' ? icons.up : dir === 'down' ? icons.down : '';
  return `<span class="chip ${cls}">${ic.replace('<svg', '<svg width="12" height="12"')}${esc(text ?? pctValue)}</span>`;
}

/** Debounce simples. */
export function debounce(fn, ms = 180) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

/** localStorage com proteção (pode falhar em modo privado). */
export const storage = {
  get(key, fallback = null) {
    try { const v = localStorage.getItem(`zenith:${key}`); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(`zenith:${key}`, JSON.stringify(value)); } catch { /* ignora */ }
  },
};
