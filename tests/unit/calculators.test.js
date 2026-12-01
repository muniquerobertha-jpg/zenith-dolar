import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  convert, effectiveRate, simulatePurchase, compareScenarios, planTravel, compareQuotes, analyzeSeries, DIRECTIONS,
} from '../../shared/calculators.js';

test('converte USD → BRL e BRL → USD', () => {
  const a = convert({ amount: '100', rate: '5.4321', direction: DIRECTIONS.USD_BRL });
  assert.equal(a.result, '543.21');
  assert.equal(a.from, 'USD');
  const b = convert({ amount: '543,21', rate: '5,4321', direction: DIRECTIONS.BRL_USD });
  assert.equal(b.result, '100.00');
  assert.equal(b.inverseRate, '0.184091');
});

test('conversão valida direção e entradas', () => {
  assert.throws(() => convert({ amount: '10', rate: '5', direction: 'EUR' }), /Direção/);
  assert.throws(() => convert({ amount: 'x', rate: '5', direction: 'USD_BRL' }), /número válido/);
});

test('cotação efetiva = referência × (1+spread) × (1+IOF)', () => {
  const r = effectiveRate({ referenceRate: '5.0000', spreadPct: '4', iofPct: '3.5' });
  // 5 × 1,04 = 5,2 × 1,035 = 5,382
  assert.equal(r.withSpread, '5.2000');
  assert.equal(r.effective, '5.3820');
  assert.equal(r.markupPct, '7.64');
});

test('simulador de compras: linhas e total fecham no centavo', () => {
  const s = simulatePurchase({
    priceUSD: '100', rate: '5', spreadPct: '4', iofPct: '3.5',
    fees: [{ label: 'Frete', type: 'usd', value: '20' }, { label: 'Tarifa', type: 'brl', value: '10' }, { label: 'Imposto', type: 'percent', value: '10' }],
  });
  // base 120 × 5 = 600; spread 24; após spread 624; IOF 21,84; imposto 62,40; tarifa 10
  assert.equal(s.baseUSD, '120.00');
  const byKey = Object.fromEntries(s.lines.map((l) => [l.label, l.value]));
  assert.equal(byKey['Valor convertido pela cotação'], '600.00');
  assert.equal(byKey['Spread cambial'], '24.00');
  assert.equal(byKey.IOF, '21.84');
  assert.equal(byKey.Imposto, '62.40');
  assert.equal(byKey.Tarifa, '10.00');
  assert.equal(s.totalBRL, '718.24');
  const sum = s.lines.reduce((acc, l) => acc + Math.round(Number(l.value) * 100), 0);
  assert.equal(sum, 71824);
  assert.equal(s.effectiveRate, '5.9853');
  assert.equal(s.extraCostBRL, '118.24');
});

test('simulador valida taxas', () => {
  assert.throws(() => simulatePurchase({ priceUSD: '10', rate: '5', fees: [{ type: 'xyz', value: '1' }] }), /Tipo/);
  assert.throws(() => simulatePurchase({ priceUSD: '10', rate: '5', spreadPct: '-1' }), /mínimo/);
});

test('comparação de cenários aponta o mais barato', () => {
  const res = compareScenarios({
    priceUSD: '200', rate: '5.5',
    scenarios: [
      { label: 'Cartão', spreadPct: '4', iofPct: '3.5' },
      { label: 'Conta global', spreadPct: '1.5', iofPct: '3.5' },
    ],
  });
  assert.equal(res.find((r) => r.cheapest).label, 'Conta global');
  assert.equal(res.find((r) => r.cheapest).diffVsCheapestBRL, '0.00');
  assert.ok(Number(res.find((r) => !r.cheapest).diffVsCheapestBRL) > 0);
});

test('planejamento de viagem', () => {
  const p = planTravel({
    days: '10', travelers: '2', rate: '5', reservePct: '10',
    items: [
      { label: 'Hospedagem', amountUSD: '100', mode: 'daily' },
      { label: 'Passeios', amountUSD: '500', mode: 'total' },
    ],
    payments: [
      { label: 'Cartão', sharePct: '60', spreadPct: '4', iofPct: '3.5' },
      { label: 'Espécie', sharePct: '40', spreadPct: '6', iofPct: '3.5' },
    ],
  });
  assert.equal(p.itemsUSD, '1500.00');
  assert.equal(p.reserveUSD, '150.00');
  assert.equal(p.totalUSD, '1650.00');
  assert.equal(p.payments[0].amountUSD, '990.00');
  assert.equal(p.payments[1].amountUSD, '660.00');
  // 990 × 5,382 = 5328,18 ; 660 × 5 × 1,06 × 1,035 = 3620.43
  assert.equal(p.payments[0].amountBRL, '5328.18');
  assert.equal(p.payments[1].amountBRL, '3620.43');
  assert.equal(p.totalBRL, '8948.61');
  assert.equal(p.referenceBRL, '8250.00');
  assert.equal(p.perTravelerBRL, '4474.31');
});

test('viagem exige formas de pagamento somando 100%', () => {
  assert.throws(() => planTravel({
    days: 3, rate: '5', items: [{ label: 'x', amountUSD: '10', mode: 'total' }],
    payments: [{ label: 'a', sharePct: '50' }, { label: 'b', sharePct: '30' }],
  }), /100%/);
});

test('viagem distribui centavos sem perder valor', () => {
  const p = planTravel({
    days: 1, rate: '5', items: [{ label: 'x', amountUSD: '100', mode: 'total' }],
    payments: [{ label: 'a', sharePct: '33.3333' }, { label: 'b', sharePct: '33.3333' }, { label: 'c', sharePct: '33.3334' }],
  });
  const sum = p.payments.reduce((a, x) => a + Math.round(Number(x.amountUSD) * 100), 0);
  assert.equal(sum, 10000);
});

test('comparação de cotações de casas de câmbio', () => {
  const c = compareQuotes({
    amountUSD: '1000',
    quotes: [
      { label: 'Casa A', rate: '5.60', iofPct: '3.5' },
      { label: 'Banco B', rate: '5.55', iofPct: '3.5', feeBRL: '30' },
      { label: 'Fintech C (VET)', rate: '5.80', iofPct: '0' },
    ],
  });
  const best = c.quotes.find((q) => q.best);
  assert.equal(best.label, 'Banco B'); // 5550 + 194,25 + 30 = 5774,25
  assert.equal(best.totalBRL, '5774.25');
  assert.equal(c.quotes[0].totalBRL, '5796.00');
});

test('análise de série histórica', () => {
  const a = analyzeSeries([
    { date: '2026-01-02', sell: '5.0000' },
    { date: '2026-01-05', sell: '5.1000' },
    { date: '2026-01-06', sell: '4.9000' },
    { date: '2026-01-07', sell: '4.9000' },
    { date: '2026-01-08', sell: '5.2000' },
  ]);
  assert.equal(a.count, 5);
  assert.equal(a.changePct, '4.00');
  assert.equal(a.max.date, '2026-01-08');
  assert.equal(a.min.value, '4.9000');
  assert.equal(a.ups, 2);
  assert.equal(a.downs, 1);
  assert.equal(a.flat, 1);
  assert.equal(a.biggestUp.pct, '6.12');
  assert.equal(a.biggestDown.pct, '-3.92');
  assert.equal(a.average, '5.0200');
  assert.equal(analyzeSeries([]), null);
});
