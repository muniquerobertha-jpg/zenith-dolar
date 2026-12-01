/**
 * Regras de cálculo do ZENITH DÓLAR.
 * Todas as funções são puras e usam Decimal (sem ponto flutuante).
 * Compartilhado: o navegador calcula em tempo real e o servidor recalcula
 * antes de gravar qualquer registro.
 */
import { Decimal, D } from './decimal.js';
import {
  ValidationError, parseAmount, parseRate, parsePercent, parseDecimal, LIMITS,
} from './validation.js';

export const DIRECTIONS = Object.freeze({ USD_BRL: 'USD_BRL', BRL_USD: 'BRL_USD' });

/** Valores padrão configuráveis (alíquota de IOF vigente desde jul/2025). */
export const DEFAULTS = Object.freeze({
  iofPct: '3.5',
  cardSpreadPct: '4',
  globalAccountSpreadPct: '1.5',
  cashSpreadPct: '6',
});

/** Cenários prontos para o simulador de compras — todos editáveis. */
export const PURCHASE_PRESETS = Object.freeze([
  { id: 'card', label: 'Cartão de crédito', spreadPct: DEFAULTS.cardSpreadPct, iofPct: DEFAULTS.iofPct },
  { id: 'global', label: 'Conta global / cartão de débito em dólar', spreadPct: DEFAULTS.globalAccountSpreadPct, iofPct: DEFAULTS.iofPct },
  { id: 'cash', label: 'Dólar em espécie (casa de câmbio)', spreadPct: DEFAULTS.cashSpreadPct, iofPct: DEFAULTS.iofPct },
]);

const money = (d) => d.round(2);
const rate4 = (d) => d.round(4);

// ---------------------------------------------------------------------------
// Conversor
// ---------------------------------------------------------------------------

/**
 * Converte valores entre USD e BRL usando uma cotação (R$ por US$ 1).
 * @param {{amount:any, rate:any, direction:string}} input
 */
export function convert({ amount, rate, direction }) {
  if (!Object.values(DIRECTIONS).includes(direction)) {
    throw new ValidationError('Direção de conversão inválida.', 'direction');
  }
  const a = parseAmount(amount);
  const r = parseRate(rate);
  const result = direction === DIRECTIONS.USD_BRL ? a.mul(r) : a.div(r);
  return {
    direction,
    from: direction === DIRECTIONS.USD_BRL ? 'USD' : 'BRL',
    to: direction === DIRECTIONS.USD_BRL ? 'BRL' : 'USD',
    amount: money(a).toFixed(2),
    rate: r.toFixed(),
    inverseRate: D(1).div(r).toFixed(6),
    result: money(result).toFixed(2),
  };
}

/**
 * Cotação efetivamente praticada a partir de uma referência (ex.: PTAX):
 * referência × (1 + spread) × (1 + IOF).
 */
export function effectiveRate({ referenceRate, spreadPct = '0', iofPct = '0' }) {
  const r = parseRate(referenceRate, 'referenceRate', 'Cotação de referência');
  const s = parsePercent(spreadPct, 'spreadPct', 'Spread');
  const i = parsePercent(iofPct, 'iofPct', 'IOF');
  const withSpread = r.mul(D(1).add(s.div(100)));
  const withIof = withSpread.mul(D(1).add(i.div(100)));
  return {
    reference: r.toFixed(),
    withSpread: rate4(withSpread).toFixed(4),
    effective: rate4(withIof).toFixed(4),
    markupPct: withIof.div(r).sub(1).mul(100).round(2).toFixed(2),
  };
}

// ---------------------------------------------------------------------------
// Simulador de compras internacionais
// ---------------------------------------------------------------------------

const FEE_TYPES = ['percent', 'brl', 'usd'];

function parseFees(fees = []) {
  if (!Array.isArray(fees)) throw new ValidationError('Taxas adicionais inválidas.', 'fees');
  if (fees.length > 10) throw new ValidationError('Use no máximo 10 taxas adicionais.', 'fees');
  return fees
    .filter((f) => f && String(f.value ?? '').trim() !== '')
    .map((f, idx) => {
      const type = FEE_TYPES.includes(f.type) ? f.type : null;
      if (!type) throw new ValidationError(`Tipo da taxa ${idx + 1} inválido.`, 'fees');
      const label = String(f.label || `Taxa ${idx + 1}`).slice(0, 60);
      const value = type === 'percent'
        ? parsePercent(f.value, 'fees', `Taxa "${label}"`, true)
        : parseDecimal(f.value, { field: 'fees', label: `Taxa "${label}"`, min: '0', max: LIMITS.amountMax, allowZero: true, maxDecimals: 2, dotThousands: true });
      return { label, type, value };
    });
}

/**
 * Calcula o custo total em reais de uma compra em dólar.
 *  base US$ (produto + taxas em US$) × cotação  = valor convertido
 *  + spread cambial (% sobre o convertido)
 *  + IOF (% sobre convertido + spread)
 *  + taxas percentuais (sobre convertido + spread) e taxas fixas em R$.
 * Cada linha é arredondada em centavos e o total é a soma das linhas,
 * como numa fatura real.
 */
export function simulatePurchase({ priceUSD, rate, spreadPct = '0', iofPct = DEFAULTS.iofPct, fees = [], label }) {
  const price = parseAmount(priceUSD, 'priceUSD', 'Valor do produto');
  const r = parseRate(rate);
  const spread = parsePercent(spreadPct, 'spreadPct', 'Spread');
  const iof = parsePercent(iofPct, 'iofPct', 'IOF');
  const parsedFees = parseFees(fees);

  const usdFees = parsedFees.filter((f) => f.type === 'usd');
  const baseUSD = price.add(Decimal.sum(usdFees.map((f) => f.value)));
  const lines = [];
  const push = (key, labelText, value, detail) => {
    const v = money(value);
    lines.push({ key, label: labelText, value: v.toFixed(2), detail });
    return v;
  };

  const converted = push('converted', 'Valor convertido pela cotação', baseUSD.mul(r), `US$ ${baseUSD.toFixed(2)} × R$ ${r.toFixed()}`);
  const spreadBRL = push('spread', 'Spread cambial', converted.pct(spread), `${spread.toFixed()}%`);
  const afterSpread = converted.add(spreadBRL);
  const iofBRL = push('iof', 'IOF', afterSpread.pct(iof), `${iof.toFixed()}%`);
  let total = afterSpread.add(iofBRL);
  for (const f of parsedFees) {
    if (f.type === 'percent') total = total.add(push('fee', f.label, afterSpread.pct(f.value), `${f.value.toFixed()}%`));
    if (f.type === 'brl') total = total.add(push('fee', f.label, f.value, 'valor fixo em R$'));
  }
  const reference = money(baseUSD.mul(r));
  const extra = total.sub(reference);
  return {
    label: label ? String(label).slice(0, 60) : undefined,
    input: { priceUSD: price.toFixed(2), rate: r.toFixed(), spreadPct: spread.toFixed(), iofPct: iof.toFixed() },
    baseUSD: baseUSD.toFixed(2),
    usdFees: usdFees.map((f) => ({ label: f.label, value: f.value.toFixed(2) })),
    lines,
    totalBRL: total.toFixed(2),
    effectiveRate: rate4(total.div(baseUSD)).toFixed(4),
    extraCostBRL: extra.toFixed(2),
    extraCostPct: reference.isZero() ? '0.00' : extra.div(reference).mul(100).round(2).toFixed(2),
  };
}

/**
 * Compara cenários (cartão, conta global, espécie…) para a mesma compra.
 * @param {{priceUSD:any, rate:any, fees?:any[], scenarios:Array<{label:string,spreadPct:any,iofPct:any,rate?:any}>}} input
 */
export function compareScenarios({ priceUSD, rate, fees = [], scenarios }) {
  if (!Array.isArray(scenarios) || scenarios.length < 1) {
    throw new ValidationError('Informe ao menos um cenário.', 'scenarios');
  }
  if (scenarios.length > 6) throw new ValidationError('Compare no máximo 6 cenários.', 'scenarios');
  const results = scenarios.map((s, i) => simulatePurchase({
    priceUSD, rate: s.rate ?? rate, fees, spreadPct: s.spreadPct, iofPct: s.iofPct, label: s.label || `Cenário ${i + 1}`,
  }));
  const cheapest = results.reduce((best, cur) => (D(cur.totalBRL).lt(best.totalBRL) ? cur : best));
  return results.map((r) => ({
    ...r,
    cheapest: r === cheapest,
    diffVsCheapestBRL: D(r.totalBRL).sub(cheapest.totalBRL).toFixed(2),
  }));
}

// ---------------------------------------------------------------------------
// Calculadora de viagem
// ---------------------------------------------------------------------------

/**
 * Planeja o orçamento de uma viagem.
 * @param {{days:any, travelers?:any, rate:any, reservePct?:any,
 *   items:Array<{label:string, amountUSD:any, mode:'daily'|'total'}>,
 *   payments:Array<{label:string, sharePct:any, spreadPct:any, iofPct:any}>}} input
 */
export function planTravel({ days, travelers = 1, rate, reservePct = '0', items = [], payments }) {
  const nDays = parseDecimal(days, { field: 'days', label: 'Dias de viagem', min: '1', max: '365', maxDecimals: 0 });
  const nTrav = parseDecimal(travelers, { field: 'travelers', label: 'Viajantes', min: '1', max: '50', maxDecimals: 0 });
  const r = parseRate(rate);
  const reserve = parsePercent(reservePct, 'reservePct', 'Reserva de emergência');
  if (!Array.isArray(items) || items.length === 0) throw new ValidationError('Adicione ao menos um gasto.', 'items');
  if (items.length > 30) throw new ValidationError('Use no máximo 30 itens de gasto.', 'items');

  const parsedItems = items
    .filter((it) => String(it?.amountUSD ?? '').trim() !== '')
    .map((it, i) => {
      const mode = it.mode === 'daily' ? 'daily' : 'total';
      const label = String(it.label || `Gasto ${i + 1}`).slice(0, 60);
      const amount = parseDecimal(it.amountUSD, { field: 'items', label: `"${label}"`, min: '0', max: LIMITS.amountMax, allowZero: true, maxDecimals: 2, dotThousands: true });
      const subtotal = mode === 'daily' ? amount.mul(nDays) : amount;
      return { label, mode, amountUSD: amount.toFixed(2), subtotalUSD: money(subtotal).toFixed(2), _sub: money(subtotal) };
    });
  if (parsedItems.length === 0) throw new ValidationError('Adicione ao menos um gasto com valor.', 'items');

  const itemsUSD = Decimal.sum(parsedItems.map((i) => i._sub));
  const reserveUSD = money(itemsUSD.pct(reserve));
  const totalUSD = itemsUSD.add(reserveUSD);

  const pays = Array.isArray(payments) && payments.length
    ? payments
    : [{ label: 'Cartão de crédito', sharePct: '100', spreadPct: DEFAULTS.cardSpreadPct, iofPct: DEFAULTS.iofPct }];
  if (pays.length > 6) throw new ValidationError('Use no máximo 6 formas de pagamento.', 'payments');
  const parsedPays = pays.map((p, i) => ({
    label: String(p.label || `Forma ${i + 1}`).slice(0, 60),
    share: parsePercent(p.sharePct, 'payments', `Participação de "${p.label || i + 1}"`, true),
    spread: parsePercent(p.spreadPct, 'payments', 'Spread'),
    iof: parsePercent(p.iofPct, 'payments', 'IOF'),
  }));
  const shareSum = Decimal.sum(parsedPays.map((p) => p.share));
  if (!shareSum.eq(100)) {
    throw new ValidationError(`A soma das formas de pagamento deve ser 100% (atual: ${shareSum.toFixed()}%).`, 'payments');
  }

  // Distribui o total em US$ entre as formas, garantindo que a soma feche no centavo
  let allocated = Decimal.zero();
  const paymentResults = parsedPays.map((p, idx) => {
    const usd = idx === parsedPays.length - 1 ? totalUSD.sub(allocated) : money(totalUSD.pct(p.share));
    allocated = allocated.add(usd);
    const eff = r.mul(D(1).add(p.spread.div(100))).mul(D(1).add(p.iof.div(100)));
    const brl = money(usd.mul(eff));
    return {
      label: p.label, sharePct: p.share.toFixed(), spreadPct: p.spread.toFixed(), iofPct: p.iof.toFixed(),
      amountUSD: usd.toFixed(2), effectiveRate: rate4(eff).toFixed(4), amountBRL: brl.toFixed(2), _brl: brl,
    };
  });
  const totalBRL = Decimal.sum(paymentResults.map((p) => p._brl));
  const referenceBRL = money(totalUSD.mul(r));

  return {
    days: nDays.toFixed(), travelers: nTrav.toFixed(), rate: r.toFixed(),
    items: parsedItems.map(({ _sub, ...rest }) => rest),
    itemsUSD: itemsUSD.toFixed(2),
    reservePct: reserve.toFixed(),
    reserveUSD: reserveUSD.toFixed(2),
    totalUSD: totalUSD.toFixed(2),
    payments: paymentResults.map(({ _brl, ...rest }) => rest),
    totalBRL: totalBRL.toFixed(2),
    referenceBRL: referenceBRL.toFixed(2),
    costsBRL: totalBRL.sub(referenceBRL).toFixed(2),
    perTravelerBRL: money(totalBRL.div(nTrav)).toFixed(2),
    perDayBRL: money(totalBRL.div(nDays)).toFixed(2),
  };
}

/**
 * Compara cotações oferecidas (casas de câmbio, bancos, fintechs) para
 * comprar um mesmo valor em dólar.
 * @param {{amountUSD:any, quotes:Array<{label:string, rate:any, iofPct?:any, feeBRL?:any}>}} input
 */
export function compareQuotes({ amountUSD, quotes }) {
  const amount = parseAmount(amountUSD, 'amountUSD', 'Valor em dólar');
  if (!Array.isArray(quotes) || quotes.length < 1) throw new ValidationError('Informe ao menos uma cotação.', 'quotes');
  if (quotes.length > 8) throw new ValidationError('Compare no máximo 8 cotações.', 'quotes');
  const res = quotes.map((q, i) => {
    const label = String(q.label || `Opção ${i + 1}`).slice(0, 60);
    const r = parseRate(q.rate, 'quotes', `Cotação de "${label}"`);
    const iof = parsePercent(q.iofPct ?? '0', 'quotes', 'IOF');
    const fee = parseDecimal(q.feeBRL ?? '0', { field: 'quotes', label: 'Tarifa', min: '0', max: LIMITS.amountMax, allowZero: true, required: false, maxDecimals: 2, dotThousands: true }) ?? Decimal.zero();
    const base = money(amount.mul(r));
    const iofBRL = money(base.pct(iof));
    const total = base.add(iofBRL).add(fee);
    return {
      label, rate: r.toFixed(), iofPct: iof.toFixed(), feeBRL: fee.toFixed(2),
      baseBRL: base.toFixed(2), iofBRL: iofBRL.toFixed(2), totalBRL: total.toFixed(2),
      effectiveRate: rate4(total.div(amount)).toFixed(4),
    };
  });
  const best = res.reduce((b, c) => (D(c.totalBRL).lt(b.totalBRL) ? c : b));
  return {
    amountUSD: amount.toFixed(2),
    quotes: res.map((q) => ({ ...q, best: q === best, diffVsBestBRL: D(q.totalBRL).sub(best.totalBRL).toFixed(2) })),
  };
}

// ---------------------------------------------------------------------------
// Histórico — estatísticas
// ---------------------------------------------------------------------------

/**
 * Analisa uma série de cotações ordenada por data.
 * @param {Array<{date:string, sell:string, buy?:string}>} points
 */
export function analyzeSeries(points, field = 'sell') {
  const valid = (points || []).filter((p) => p && p[field] != null);
  if (valid.length === 0) return null;
  const sorted = [...valid].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let max = null; let min = null; let ups = 0; let downs = 0; let flat = 0;
  let biggestUp = null; let biggestDown = null;
  const days = sorted.map((p, i) => {
    const v = D(p[field]);
    if (!max || v.gt(max.value)) max = { date: p.date, value: v };
    if (!min || v.lt(min.value)) min = { date: p.date, value: v };
    if (i === 0) return { date: p.date, value: v.toFixed(4), change: null, changePct: null, direction: 'flat' };
    const prev = D(sorted[i - 1][field]);
    const ch = v.sub(prev);
    const chPct = ch.div(prev).mul(100);
    const direction = ch.isZero() ? 'flat' : ch.isNegative() ? 'down' : 'up';
    if (direction === 'up') { ups += 1; if (!biggestUp || chPct.gt(biggestUp.pct)) biggestUp = { date: p.date, pct: chPct }; }
    if (direction === 'down') { downs += 1; if (!biggestDown || chPct.lt(biggestDown.pct)) biggestDown = { date: p.date, pct: chPct }; }
    if (direction === 'flat') flat += 1;
    return { date: p.date, value: v.toFixed(4), change: ch.round(4).toFixed(4), changePct: chPct.round(2).toFixed(2), direction };
  });
  const first = D(sorted[0][field]);
  const last = D(sorted[sorted.length - 1][field]);
  const avg = Decimal.sum(sorted.map((p) => p[field])).div(sorted.length);
  const amplitude = max.value.sub(min.value);
  return {
    count: sorted.length,
    start: { date: sorted[0].date, value: first.toFixed(4) },
    end: { date: sorted[sorted.length - 1].date, value: last.toFixed(4) },
    changeAbs: last.sub(first).round(4).toFixed(4),
    changePct: last.sub(first).div(first).mul(100).round(2).toFixed(2),
    max: { date: max.date, value: max.value.toFixed(4) },
    min: { date: min.date, value: min.value.toFixed(4) },
    average: avg.round(4).toFixed(4),
    amplitudePct: amplitude.div(min.value).mul(100).round(2).toFixed(2),
    ups, downs, flat,
    biggestUp: biggestUp && { date: biggestUp.date, pct: biggestUp.pct.round(2).toFixed(2) },
    biggestDown: biggestDown && { date: biggestDown.date, pct: biggestDown.pct.round(2).toFixed(2) },
    days,
  };
}
