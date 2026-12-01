import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, createRatesRepo } from '../../server/db/database.js';
import { createPtaxService } from '../../server/services/ptax.js';
import { createMarketService } from '../../server/services/market.js';
import { createFakeFetch } from '../helpers/fake-bcb.js';
import { toBcbDate, todayISO, addDays, periodRange } from '../../server/lib/dates.js';

const silent = { warn() {}, error() {} };
const NOW = () => new Date('2026-11-30T18:00:00Z'); // segunda-feira

function setup(fetchOpts = {}) {
  const db = openDatabase(':memory:');
  const ratesRepo = createRatesRepo(db);
  const fetchImpl = createFakeFetch(fetchOpts);
  const ptax = createPtaxService({ baseUrl: 'https://bcb.test/odata', ratesRepo, fetchImpl, now: NOW, logger: silent, cacheSeconds: 0 });
  return { db, ratesRepo, fetchImpl, ptax };
}

test('datas no formato do BCB e no fuso de São Paulo', () => {
  assert.equal(toBcbDate('2026-11-30'), '11-30-2026');
  assert.equal(todayISO('America/Sao_Paulo', new Date('2026-12-01T02:00:00Z')), '2026-11-30');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.deepEqual(periodRange('7d', '2026-11-30'), { start: '2026-11-23', end: '2026-11-30' });
  assert.equal(periodRange('xx', '2026-11-30'), null);
});

test('busca a PTAX mais recente e monta a URL OData correta', async () => {
  const { ptax, fetchImpl, ratesRepo } = setup();
  const q = await ptax.getLatest();
  assert.equal(q.date, '2026-11-30');
  assert.equal(q.type, 'reference');
  assert.equal(q.stale, false);
  assert.equal(q.isToday, true);
  assert.match(q.sell, /^\d\.\d{4}$/);
  assert.equal(q.previous.date, '2026-11-27'); // sexta anterior
  assert.ok(q.changePct !== null);
  const url = decodeURIComponent(fetchImpl.calls[0]);
  assert.match(url, /CotacaoDolarPeriodo\(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao\)/);
  assert.match(url, /@dataInicial='11-20-2026'/);
  assert.match(url, /@dataFinalCotacao='11-30-2026'/);
  assert.match(url, /\$format=json/);
  assert.equal(ratesRepo.latest().date, '2026-11-30'); // gravou no banco
});

test('quando o BCB falha, devolve o último dado salvo marcado como desatualizado', async () => {
  let failing = false;
  const { ptax } = setup({ fail: () => failing });
  await ptax.getLatest();
  failing = true;
  const q = await ptax.getLatest();
  assert.equal(q.stale, true);
  assert.equal(q.date, '2026-11-30');
  assert.match(q.warning, /Não foi possível conectar/);
});

test('sem conexão e sem cache, erro 503 claro', async () => {
  const { ptax } = setup({ fail: true });
  await assert.rejects(ptax.getLatest(), (err) => err.status === 503 && /cotação manual/.test(err.message));
});

test('status HTTP de erro do BCB é tratado', async () => {
  const { ptax } = setup({ status: 500 });
  await assert.rejects(ptax.getLatest(), (err) => err.status === 503 && /status 500/.test(err.message));
});

test('histórico retorna apenas dias úteis e usa cache local se o BCB cair', async () => {
  let failing = false;
  const { ptax } = setup({ fail: () => failing });
  const h = await ptax.getHistory('2026-11-01', '2026-11-30');
  assert.equal(h.points.length, 21);
  assert.ok(h.points.every((p) => ![0, 6].includes(new Date(`${p.date}T00:00:00Z`).getUTCDay())));
  failing = true;
  const h2 = await ptax.getHistory('2026-11-10', '2026-11-20');
  assert.equal(h2.stale, true);
  assert.equal(h2.points.length, 9);
});

test('cotação comercial de mercado e falha silenciosa', async () => {
  const ok = createMarketService({ url: 'https://economia.awesomeapi.com.br/x', fetchImpl: createFakeFetch(), logger: silent });
  const q = await ok.getQuote();
  assert.equal(q.available, true);
  assert.equal(q.bid, '5.4012');
  assert.equal(q.type, 'commercial');
  const bad = createMarketService({ url: 'https://economia.awesomeapi.com.br/x', fetchImpl: createFakeFetch({ fail: true }), logger: silent });
  assert.equal((await bad.getQuote()).available, false);
  const off = createMarketService({ url: 'x', enabled: false });
  assert.equal((await off.getQuote()).available, false);
});
