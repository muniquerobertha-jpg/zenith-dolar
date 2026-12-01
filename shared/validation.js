/**
 * Validação e normalização de entradas numéricas e de datas.
 * Compartilhado entre navegador e servidor: o servidor revalida tudo.
 */
import { Decimal } from './decimal.js';

export class ValidationError extends Error {
  /** @param {string} message @param {string} [field] */
  constructor(message, field) {
    super(message);
    this.name = 'ValidationError';
    this.field = field;
  }
}

/**
 * Converte o que a pessoa digitou em uma string numérica canônica.
 * Aceita formatos brasileiros e internacionais:
 *   "1.234,56" → "1234.56"   "1234,56" → "1234.56"
 *   "1,234.56" → "1234.56"   "1234.56" → "1234.56"
 *   "R$ 10"    → "10"        "US$ 5,5" → "5.5"
 * Retorna null quando a entrada não é um número válido.
 */
export function normalizeNumberInput(input, opts = {}) {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') return Number.isFinite(input) ? String(input) : null;
  if (input instanceof Decimal) return input.toFixed();
  let s = String(input).trim().replace(/^(R\$|US\$|\$|USD|BRL)\s*/i, '').replace(/\s|%/g, '');
  if (!s) return null;
  let sign = '';
  if (s[0] === '-' || s[0] === '+') { sign = s[0] === '-' ? '-' : ''; s = s.slice(1); }
  if (!/^[\d.,]+$/.test(s)) return null;

  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  let intPart; let fracPart = '';
  if (lastComma >= 0 && lastDot >= 0) {
    // O separador que aparece por último é o decimal
    const decSep = lastComma > lastDot ? ',' : '.';
    const thouSep = decSep === ',' ? '.' : ',';
    const idx = s.lastIndexOf(decSep);
    intPart = s.slice(0, idx);
    fracPart = s.slice(idx + 1);
    if (!isValidThousands(intPart, thouSep)) return null;
    intPart = intPart.split(thouSep).join('');
  } else if (lastComma >= 0 || lastDot >= 0) {
    const sep = lastComma >= 0 ? ',' : '.';
    const parts = s.split(sep);
    if (parts.length > 2) {
      // "1.234.567" → milhares
      if (!isValidThousands(s, sep)) return null;
      intPart = parts.join('');
    } else if (sep === '.' && opts.dotThousands && parts[1].length === 3 && /^[1-9]\d{0,2}$/.test(parts[0])) {
      // Em valores monetários digitados no Brasil, "1.500" significa mil e quinhentos
      intPart = parts.join('');
    } else {
      // um único separador é tratado como decimal ("5,25" ou "5.25")
      [intPart, fracPart] = parts;
    }
  } else {
    intPart = s;
  }
  if (intPart === '') intPart = '0';
  if (!/^\d+$/.test(intPart) || (fracPart && !/^\d+$/.test(fracPart))) return null;
  const out = fracPart ? `${intPart}.${fracPart}` : intPart;
  return sign + out.replace(/^0+(?=\d)/, '');
}

function isValidThousands(s, sep) {
  const groups = s.split(sep);
  if (groups.length === 1) return true;
  if (!/^\d{1,3}$/.test(groups[0])) return false;
  return groups.slice(1).every((g) => /^\d{3}$/.test(g));
}

/**
 * Lê um número e valida limites. Lança ValidationError com mensagem em pt-BR.
 * @param {*} input
 * @param {{field?:string,label?:string,min?:string|number,max?:string|number,allowZero?:boolean,required?:boolean,maxDecimals?:number}} opts
 * @returns {Decimal|null}
 */
export function parseDecimal(input, opts = {}) {
  const { field, label = 'Valor', min, max, allowZero = false, required = true, maxDecimals, dotThousands = false } = opts;
  if (input === null || input === undefined || String(input).trim() === '') {
    if (required) throw new ValidationError(`${label} é obrigatório.`, field);
    return null;
  }
  const norm = normalizeNumberInput(input, { dotThousands });
  if (norm === null) throw new ValidationError(`${label} não é um número válido.`, field);
  if (maxDecimals !== undefined) {
    const frac = (norm.split('.')[1] || '').replace(/0+$/, '');
    if (frac.length > maxDecimals) {
      throw new ValidationError(`${label} aceita no máximo ${maxDecimals} casas decimais.`, field);
    }
  }
  const d = Decimal.from(norm);
  if (!allowZero && d.isZero()) throw new ValidationError(`${label} deve ser maior que zero.`, field);
  if (min !== undefined && d.lt(min)) throw new ValidationError(`${label} deve ser no mínimo ${fmtLimit(min)}.`, field);
  if (max !== undefined && d.gt(max)) throw new ValidationError(`${label} deve ser no máximo ${fmtLimit(max)}.`, field);
  return d;
}

function fmtLimit(v) { return String(v).replace('.', ','); }

/** Limites de negócio usados em todo o sistema. */
export const LIMITS = Object.freeze({
  amountMax: '1000000000',   // 1 bilhão em qualquer moeda
  rateMin: '0.5',            // cotação USD/BRL plausível
  rateMax: '50',
  percentMax: '100',
  historyMaxDays: 3660,      // ~10 anos
});

export const parseAmount = (v, field = 'amount', label = 'Valor') =>
  parseDecimal(v, { field, label, min: '0.01', max: LIMITS.amountMax, maxDecimals: 2, dotThousands: true });

export const parseRate = (v, field = 'rate', label = 'Cotação') =>
  parseDecimal(v, { field, label, min: LIMITS.rateMin, max: LIMITS.rateMax, maxDecimals: 6 });

export const parsePercent = (v, field, label = 'Percentual', required = false) => {
  const d = parseDecimal(v, { field, label, min: '0', max: LIMITS.percentMax, allowZero: true, required, maxDecimals: 4 });
  return d ?? Decimal.zero();
};

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Valida data ISO (AAAA-MM-DD) real do calendário. */
export function parseISODate(input, field = 'date', label = 'Data') {
  const m = ISO_DATE.exec(String(input ?? '').trim());
  if (!m) throw new ValidationError(`${label} deve estar no formato AAAA-MM-DD.`, field);
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    throw new ValidationError(`${label} não é uma data válida.`, field);
  }
  return `${m[1]}-${m[2]}-${m[3]}`;
}

/** Valida um intervalo de datas e devolve {start, end}. */
export function parseDateRange(start, end, today) {
  const s = parseISODate(start, 'start', 'Data inicial');
  const e = parseISODate(end, 'end', 'Data final');
  if (s > e) throw new ValidationError('A data inicial deve ser anterior à data final.', 'start');
  if (s < '1994-07-01') throw new ValidationError('Não há PTAX do real antes de julho de 1994.', 'start');
  if (today && s > today) throw new ValidationError('A data inicial não pode estar no futuro.', 'start');
  const days = (Date.parse(e) - Date.parse(s)) / 86400000;
  if (days > LIMITS.historyMaxDays) throw new ValidationError('O período máximo de consulta é de 10 anos.', 'end');
  return { start: s, end: e };
}
