/**
 * Formatação pt-BR feita sobre strings decimais (sem passar por float),
 * para que o que aparece na tela seja exatamente o valor calculado.
 */
import { D } from '/shared/decimal.js';

function group(intStr) {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** "1234.5" → "1.234,50" */
export function num(value, dp = 2) {
  if (value === null || value === undefined || value === '') return '—';
  const s = D(value).toFixed(dp);
  const neg = s.startsWith('-');
  const [i, f] = (neg ? s.slice(1) : s).split('.');
  return `${neg ? '−' : ''}${group(i)}${f ? `,${f}` : ''}`;
}

export const brl = (v) => (v == null ? '—' : `R$ ${num(v, 2)}`);
export const usd = (v) => (v == null ? '—' : `US$ ${num(v, 2)}`);
export const rate = (v, dp = 4) => (v == null ? '—' : `R$ ${num(v, dp)}`);

/** Variação com sinal: "+1,23%" */
export function pct(v, dp = 2) {
  if (v == null || v === '') return '—';
  const d = D(v);
  const sign = d.gt(0) ? '+' : '';
  return `${sign}${num(v, dp)}%`;
}

export function trend(v) {
  if (v == null) return 'flat';
  const d = D(v);
  return d.gt(0) ? 'up' : d.lt(0) ? 'down' : 'flat';
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** "2026-11-30" → "30/11/2026" */
export function date(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}
/** "2026-11-30" → "30 nov" */
export function dateShort(iso, withYear = false) {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${Number(d)} ${MONTHS[Number(m) - 1]}${withYear ? ` ${y.slice(2)}` : ''}`;
}
export function monthYear(iso) {
  const [y, m] = iso.split('-');
  return `${MONTHS[Number(m) - 1]}/${y.slice(2)}`;
}
export function weekday(iso) {
  return WEEKDAYS[new Date(`${iso.slice(0, 10)}T12:00:00Z`).getUTCDay()];
}

/** Data/hora ISO (UTC) → horário de Brasília legível */
export function dateTime(isoOrBcb) {
  if (!isoOrBcb) return '—';
  // dataHoraCotacao do BCB já vem no horário de Brasília: "2026-11-30 13:09:28.512"
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(isoOrBcb)) {
    return `${date(isoOrBcb)} às ${isoOrBcb.slice(11, 16)}`;
  }
  const d = new Date(isoOrBcb);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d).replace(',', ' às');
}

export function relativeTime(iso) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!Number.isFinite(diff)) return '';
  if (diff < 60) return 'agora mesmo';
  if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`;
  return `há ${Math.floor(diff / 86400)} dia(s)`;
}

/** Valor que vai para um <input> editável: "5.4321" → "5,4321" */
export const toInput = (v) => (v == null ? '' : String(v).replace('.', ','));

/** Escapa HTML (todo texto vindo do usuário passa por aqui). */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
