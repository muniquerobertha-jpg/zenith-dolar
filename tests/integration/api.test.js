import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../../server/app.js';
import { getConfig } from '../../server/config.js';
import { createFakeFetch } from '../helpers/fake-bcb.js';

let server; let base; let failing = false;

before(async () => {
  const config = { ...getConfig({}), databasePath: ':memory:', port: 0, host: '127.0.0.1', rateLimitPerMinute: 1000, quoteCacheSeconds: 0 };
  ({ server } = createServer(config, {
    fetchImpl: createFakeFetch({ fail: () => failing }),
    now: () => new Date('2026-11-30T18:00:00Z'),
    logger: { warn() {}, error() {} },
  }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

const get = (p) => fetch(base + p);
const send = (method, p, body) => fetch(base + p, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

test('health e página inicial com cabeçalhos de segurança', async () => {
  const h = await get('/api/health');
  assert.equal(h.status, 200);
  assert.equal((await h.json()).status, 'ok');
  const page = await get('/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(page.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  const shared = await get('/shared/decimal.js');
  assert.equal(shared.status, 200);
  assert.match(shared.headers.get('content-type'), /javascript/);
});

test('bloqueia path traversal', async () => {
  const r = await get('/shared/..%2f..%2fpackage.json');
  assert.equal(r.status, 404);
  const r2 = await get('/..%2fpackage.json');
  assert.equal(r2.status, 404);
});

test('GET /api/quote diferencia referência, comercial e estimativas', async () => {
  const r = await get('/api/quote');
  assert.equal(r.status, 200);
  const q = await r.json();
  assert.equal(q.ptax.type, 'reference');
  assert.equal(q.ptax.date, '2026-11-30');
  assert.equal(q.market.available, true);
  assert.equal(q.market.type, 'commercial');
  assert.equal(q.estimates.length, 3);
  const card = q.estimates.find((e) => e.id === 'card');
  assert.ok(Number(card.effective) > Number(q.ptax.sell));
  assert.equal(q.defaults.iofPct, '3.5');
});

test('GET /api/history por período e por datas, com estatísticas', async () => {
  const r = await get('/api/history?period=30d');
  const h = await r.json();
  assert.equal(r.status, 200);
  assert.ok(h.points.length > 15);
  assert.ok(h.stats.max && h.stats.min && h.stats.changePct !== undefined);
  const r2 = await get('/api/history?start=2026-11-02&end=2026-11-06');
  assert.equal((await r2.json()).points.length, 5);
  const bad = await get('/api/history?start=2026-11-10&end=2026-11-01');
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, 'VALIDATION_ERROR');
  const badPeriod = await get('/api/history?period=99y');
  assert.equal(badPeriod.status, 400);
});

test('POST /api/convert valida e calcula', async () => {
  const ok = await send('POST', '/api/convert', { amount: '1.000,00', rate: '5,40', direction: 'USD_BRL' });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).result, '5400.00');
  const bad = await send('POST', '/api/convert', { amount: '-1', rate: '5', direction: 'USD_BRL' });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.field, 'amount');
});

test('erros de requisição: JSON inválido, content-type, rota inexistente', async () => {
  const r = await fetch(`${base}/api/convert`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
  assert.equal(r.status, 400);
  const r2 = await fetch(`${base}/api/convert`, { method: 'POST', body: 'x' });
  assert.equal(r2.status, 415);
  const r3 = await get('/api/nada');
  assert.equal(r3.status, 404);
});

test('CRUD do histórico de conversões', async () => {
  await send('DELETE', '/api/conversions');
  // PTAX: o servidor ignora a cotação enviada e usa a oficial
  const c1 = await send('POST', '/api/conversions', { amount: '100', direction: 'USD_BRL', rateSource: 'ptax', rate: '1.00' });
  assert.equal(c1.status, 201);
  const saved = await c1.json();
  assert.equal(saved.rateDate, '2026-11-30');
  assert.notEqual(saved.rate, '1');
  const c2 = await send('POST', '/api/conversions', { amount: '500', direction: 'BRL_USD', rateSource: 'manual', rate: '5' });
  assert.equal((await c2.json()).result, '100.00');
  const invalid = await send('POST', '/api/conversions', { amount: '500', direction: 'BRL_USD', rateSource: 'hack', rate: '5' });
  assert.equal(invalid.status, 400);

  const list = await (await get('/api/conversions')).json();
  assert.equal(list.total, 2);
  assert.equal(list.items[0].rateSource, 'manual'); // mais recente primeiro

  const del = await send('DELETE', `/api/conversions/${saved.id}`);
  assert.equal(del.status, 204);
  const del404 = await send('DELETE', `/api/conversions/${saved.id}`);
  assert.equal(del404.status, 404);
  const clear = await (await send('DELETE', '/api/conversions')).json();
  assert.equal(clear.deleted, 1);
});

test('simuladores via API', async () => {
  const p = await (await send('POST', '/api/simulate/purchase', {
    priceUSD: '100', rate: '5', scenarios: [{ label: 'A', spreadPct: '4', iofPct: '3.5' }, { label: 'B', spreadPct: '1', iofPct: '3.5' }],
  })).json();
  assert.equal(p.scenarios.find((s) => s.cheapest).label, 'B');
  const t = await send('POST', '/api/simulate/travel', { days: 5, rate: '5', items: [{ label: 'Hotel', amountUSD: '100', mode: 'daily' }] });
  assert.equal(t.status, 200);
  assert.equal((await t.json()).totalUSD, '500.00');
  const q = await send('POST', '/api/simulate/quotes', { amountUSD: '100', quotes: [{ label: 'X', rate: '5.5' }] });
  assert.equal((await q.json()).quotes[0].totalBRL, '550.00');
});

test('com o BCB fora do ar, cotação vem do cache e salvar via PTAX ainda funciona', async () => {
  await get('/api/quote');
  failing = true;
  try {
    const q = await (await get('/api/quote')).json();
    assert.equal(q.ptax.stale, true);
    const c = await send('POST', '/api/conversions', { amount: '10', direction: 'USD_BRL', rateSource: 'ptax' });
    assert.equal(c.status, 201);
  } finally {
    failing = false;
  }
});
