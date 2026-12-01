/**
 * Decimal — aritmética decimal exata baseada em BigInt.
 *
 * Valores monetários NUNCA devem ser calculados com ponto flutuante
 * (0.1 + 0.2 !== 0.3). Este módulo guarda cada número como um inteiro
 * escalado por 10^12, o que dá 12 casas decimais de precisão interna.
 * O arredondamento final (centavos, casas da cotação) é explícito.
 *
 * Módulo ESM compartilhado entre servidor (Node) e navegador.
 */

const SCALE_DIGITS = 12;
const SCALE = 10n ** BigInt(SCALE_DIGITS);

/** Divisão inteira com arredondamento "half-up" (meio para longe de zero). */
function divRound(a, b) {
  if (b === 0n) throw new RangeError('Divisão por zero');
  const neg = (a < 0n) !== (b < 0n);
  const aa = a < 0n ? -a : a;
  const bb = b < 0n ? -b : b;
  let q = aa / bb;
  const r = aa % bb;
  if (r * 2n >= bb) q += 1n;
  return neg ? -q : q;
}

const NUMERIC_RE = /^[+-]?(\d+)(\.(\d+))?$/;

export class Decimal {
  /** @param {bigint} raw valor já escalado por 10^12 */
  constructor(raw) {
    this.raw = raw;
    Object.freeze(this);
  }

  /**
   * Cria um Decimal a partir de string ("1234.56"), número ou outro Decimal.
   * Strings devem usar ponto como separador decimal (normalize antes com
   * `parseUserNumber` para entradas digitadas pelo usuário).
   */
  static from(value) {
    if (value instanceof Decimal) return value;
    if (typeof value === 'bigint') return new Decimal(value * SCALE);
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new RangeError('Número inválido');
      // toPrecision evita artefatos como 0.30000000000000004
      value = Number(value.toPrecision(15)).toString();
      if (/e/i.test(value)) value = Number(value).toFixed(SCALE_DIGITS);
    }
    if (typeof value !== 'string') throw new TypeError('Valor não numérico');
    const s = value.trim();
    const m = NUMERIC_RE.exec(s);
    if (!m) throw new RangeError(`Número inválido: "${value}"`);
    const neg = s.startsWith('-');
    const intPart = m[1];
    let frac = m[3] || '';
    let extra = 0n;
    if (frac.length > SCALE_DIGITS) {
      // arredonda a 13ª casa
      extra = Number(frac[SCALE_DIGITS]) >= 5 ? 1n : 0n;
      frac = frac.slice(0, SCALE_DIGITS);
    }
    frac = frac.padEnd(SCALE_DIGITS, '0');
    let raw = BigInt(intPart) * SCALE + BigInt(frac) + extra;
    if (neg) raw = -raw;
    return new Decimal(raw);
  }

  static zero() { return ZERO; }

  add(o) { return new Decimal(this.raw + Decimal.from(o).raw); }
  sub(o) { return new Decimal(this.raw - Decimal.from(o).raw); }
  mul(o) { return new Decimal(divRound(this.raw * Decimal.from(o).raw, SCALE)); }
  div(o) {
    const d = Decimal.from(o);
    if (d.raw === 0n) throw new RangeError('Divisão por zero');
    return new Decimal(divRound(this.raw * SCALE, d.raw));
  }
  /** Percentual: 10 → multiplica por 0,10 */
  pct(p) { return this.mul(Decimal.from(p).div(100)); }
  neg() { return new Decimal(-this.raw); }
  abs() { return this.raw < 0n ? this.neg() : this; }

  cmp(o) {
    const b = Decimal.from(o).raw;
    return this.raw < b ? -1 : this.raw > b ? 1 : 0;
  }
  eq(o) { return this.cmp(o) === 0; }
  gt(o) { return this.cmp(o) > 0; }
  gte(o) { return this.cmp(o) >= 0; }
  lt(o) { return this.cmp(o) < 0; }
  lte(o) { return this.cmp(o) <= 0; }
  isZero() { return this.raw === 0n; }
  isNegative() { return this.raw < 0n; }

  /** Arredonda para `dp` casas decimais (half-up). */
  round(dp = 2) {
    if (dp < 0 || dp > SCALE_DIGITS) throw new RangeError('Casas inválidas');
    const f = 10n ** BigInt(SCALE_DIGITS - dp);
    return new Decimal(divRound(this.raw, f) * f);
  }

  /** Representação em string com exatamente `dp` casas (padrão: sem zeros à direita). */
  toFixed(dp) {
    const d = dp === undefined ? this : this.round(dp);
    const neg = d.raw < 0n;
    const abs = neg ? -d.raw : d.raw;
    const int = abs / SCALE;
    let frac = (abs % SCALE).toString().padStart(SCALE_DIGITS, '0');
    if (dp === undefined) frac = frac.replace(/0+$/, '');
    else frac = frac.slice(0, dp);
    const body = frac.length ? `${int}.${frac}` : `${int}`;
    return neg && abs !== 0n ? `-${body}` : body;
  }

  toString() { return this.toFixed(); }
  toJSON() { return this.toFixed(); }
  /** Apenas para exibição/gráficos — nunca use em cálculos. */
  toNumber() { return Number(this.toFixed()); }

  static max(...xs) { return xs.map(Decimal.from).reduce((a, b) => (a.gte(b) ? a : b)); }
  static min(...xs) { return xs.map(Decimal.from).reduce((a, b) => (a.lte(b) ? a : b)); }
  static sum(xs) { return xs.map(Decimal.from).reduce((a, b) => a.add(b), ZERO); }
}

const ZERO = new Decimal(0n);

export const D = (v) => Decimal.from(v);
