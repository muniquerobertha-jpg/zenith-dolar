/** Calculadora de viagem: orçamento, formas de pagamento e comparação de cotações. */
import { loadQuote, getState, subscribe } from '../store.js';
import { icons } from '../icons.js';
import { brl, usd, rate, num, esc, toInput, date } from '../format.js';
import { field, storage, note, debounce } from '../ui.js';
import { planTravel, compareQuotes } from '/shared/calculators.js';
import { Decimal } from '/shared/decimal.js';
import { normalizeNumberInput } from '/shared/validation.js';

const DEFAULT_STATE = () => ({
  days: '7', travelers: '2', rate: '', rateTouched: false, reservePct: '10',
  items: [
    { label: 'Hospedagem', mode: 'daily', amountUSD: '150' },
    { label: 'Alimentação', mode: 'daily', amountUSD: '80' },
    { label: 'Transporte local', mode: 'daily', amountUSD: '30' },
    { label: 'Passeios e ingressos', mode: 'total', amountUSD: '400' },
    { label: 'Compras', mode: 'total', amountUSD: '500' },
  ],
  payments: [
    { label: 'Cartão de crédito', sharePct: '50', spreadPct: '4', iofPct: '3,5' },
    { label: 'Conta global', sharePct: '30', spreadPct: '1,5', iofPct: '3,5' },
    { label: 'Dólar em espécie', sharePct: '20', spreadPct: '6', iofPct: '3,5' },
  ],
  buyAmount: '1000',
  quotes: [
    { label: 'Casa de câmbio A', rate: '', iofPct: '3,5', feeBRL: '' },
    { label: 'Banco B', rate: '', iofPct: '3,5', feeBRL: '' },
    { label: 'Fintech C (VET)', rate: '', iofPct: '0', feeBRL: '' },
  ],
});

export default async function travel(root) {
  const st = { ...DEFAULT_STATE(), ...storage.get('travel', {}) };

  root.innerHTML = `
    <section class="grid grid-side">
      <article class="card">
        <div class="card-head"><div><h2>Orçamento da viagem</h2><p>Gastos previstos em dólar</p></div></div>
        <div class="form">
          <div class="row row-3">
            ${field({ id: 'days', label: 'Dias', value: st.days, inputmode: 'numeric' })}
            ${field({ id: 'travelers', label: 'Viajantes', value: st.travelers, inputmode: 'numeric' })}
            ${field({ id: 'reservePct', label: 'Reserva extra', suffix: '%', value: st.reservePct, hint: 'imprevistos' })}
          </div>
          <div class="row">
            ${field({ id: 'rate', label: 'Cotação de referência', prefix: 'R$', value: st.rate })}
            <div class="field"><span class="label">&nbsp;</span><button class="btn btn-secondary" id="usePtax" type="button">${icons.refresh}Usar PTAX atual</button><span class="hint" id="rateInfo"></span></div>
          </div>
          <div class="list-head item-row"><span>Gasto</span><span>Como conta</span><span>Valor (US$)</span><span></span></div>
          <div class="list-rows" id="items"></div>
          <div><button class="btn btn-secondary btn-sm" id="addItem" type="button">${icons.plus}Adicionar gasto</button></div>
        </div>
      </article>
      <aside class="card">
        <div class="card-head"><div><h3>Estimativa total</h3><p>Com spread e IOF de cada forma de pagamento</p></div></div>
        <div id="summary"></div>
      </aside>
    </section>

    <section class="card">
      <div class="card-head"><div><h2>Formas de pagamento</h2><p>Como você vai dividir os gastos — a soma deve ser 100%</p></div><span class="chip neutral" id="shareSum"></span></div>
      <div class="list-head pay-row"><span>Forma</span><span>Participação %</span><span>Spread %</span><span>IOF %</span><span></span></div>
      <div class="list-rows" id="payments"></div>
      <div class="actions"><button class="btn btn-secondary btn-sm" id="addPay" type="button">${icons.plus}Adicionar forma</button></div>
      <div class="table-wrap"><table><thead><tr><th>Forma</th><th class="right">US$</th><th class="right">Dólar efetivo</th><th class="right">R$</th></tr></thead><tbody id="payTable"></tbody></table></div>
      <span class="error" id="planErr" role="alert"></span>
    </section>

    <section class="card">
      <div class="card-head"><div><h2>Simular compra de moeda</h2><p>Compare cotações oferecidas por casas de câmbio, bancos e fintechs</p></div></div>
      <div class="form">
        <div class="row">
          ${field({ id: 'buyAmount', label: 'Quanto você quer comprar', prefix: 'US$', value: st.buyAmount })}
          <div class="field"><span class="label">&nbsp;</span><button class="btn btn-secondary" id="useCash" type="button">${icons.wallet}Usar parcela em espécie do plano</button></div>
        </div>
        <div class="list-head quote-row"><span>Onde</span><span>Cotação (R$)</span><span>IOF %</span><span>Tarifa R$</span><span></span></div>
        <div class="list-rows" id="quotes"></div>
        <div><button class="btn btn-secondary btn-sm" id="addQuote" type="button">${icons.plus}Adicionar cotação</button></div>
        <div id="quoteResult"></div>
        ${note('Se a instituição informar o VET (Valor Efetivo Total), ele já inclui IOF e tarifas: nesse caso use IOF 0% e tarifa vazia.')}
      </div>
    </section>`;

  const $ = (s) => root.querySelector(s);
  const persist = () => storage.set('travel', st);
  let lastPlan = null;

  function rowsHtml(list, kind) {
    return list.map((x, i) => {
      if (kind === 'items') {
        return `<div class="item-row" data-list="items" data-i="${i}">
          <input class="input" data-k="label" value="${esc(x.label)}" aria-label="Nome do gasto ${i + 1}" placeholder="Descrição">
          <label class="cell"><span class="cap">Como conta</span><select class="input" data-k="mode" aria-label="Como conta o gasto ${i + 1}"><option value="daily" ${x.mode === 'daily' ? 'selected' : ''}>por dia</option><option value="total" ${x.mode !== 'daily' ? 'selected' : ''}>total</option></select></label>
          <label class="cell"><span class="cap">Valor (US$)</span><input class="input" data-k="amountUSD" inputmode="decimal" value="${esc(x.amountUSD)}" aria-label="Valor em dólar do gasto ${i + 1}" placeholder="0"></label>
          <button class="icon-btn danger" type="button" data-rm="items" data-i="${i}" aria-label="Remover gasto">${icons.trash}</button></div>`;
      }
      if (kind === 'payments') {
        return `<div class="pay-row" data-list="payments" data-i="${i}">
          <input class="input" data-k="label" value="${esc(x.label)}" aria-label="Forma de pagamento ${i + 1}">
          <label class="cell"><span class="cap">Participação %</span><input class="input" data-k="sharePct" inputmode="decimal" value="${esc(x.sharePct)}" aria-label="Participação % da forma ${i + 1}"></label>
          <label class="cell"><span class="cap">Spread %</span><input class="input" data-k="spreadPct" inputmode="decimal" value="${esc(x.spreadPct)}" aria-label="Spread % da forma ${i + 1}"></label>
          <label class="cell"><span class="cap">IOF %</span><input class="input" data-k="iofPct" inputmode="decimal" value="${esc(x.iofPct)}" aria-label="IOF % da forma ${i + 1}"></label>
          <button class="icon-btn danger" type="button" data-rm="payments" data-i="${i}" aria-label="Remover forma">${icons.trash}</button></div>`;
      }
      return `<div class="quote-row" data-list="quotes" data-i="${i}">
        <input class="input" data-k="label" value="${esc(x.label)}" aria-label="Nome da opção ${i + 1}">
        <label class="cell"><span class="cap">Cotação (R$)</span><input class="input" data-k="rate" inputmode="decimal" value="${esc(x.rate)}" aria-label="Cotação da opção ${i + 1}" placeholder="ex.: 5,75"></label>
        <label class="cell"><span class="cap">IOF %</span><input class="input" data-k="iofPct" inputmode="decimal" value="${esc(x.iofPct)}" aria-label="IOF % da opção ${i + 1}"></label>
        <label class="cell"><span class="cap">Tarifa R$</span><input class="input" data-k="feeBRL" inputmode="decimal" value="${esc(x.feeBRL)}" aria-label="Tarifa em reais da opção ${i + 1}" placeholder="0"></label>
        <button class="icon-btn danger" type="button" data-rm="quotes" data-i="${i}" aria-label="Remover opção">${icons.trash}</button></div>`;
    }).join('');
  }
  const renderLists = () => { $('#items').innerHTML = rowsHtml(st.items, 'items'); $('#payments').innerHTML = rowsHtml(st.payments, 'payments'); $('#quotes').innerHTML = rowsHtml(st.quotes, 'quotes'); };

  function computePlan() {
    persist();
    ['days', 'travelers', 'reservePct', 'rate'].forEach((id) => { $(`#${id}`).setAttribute('aria-invalid', 'false'); $(`#${id}-err`).textContent = ''; });
    $('#planErr').textContent = '';
    // Soma das participações (feedback imediato)
    try {
      const sum = Decimal.sum(st.payments.map((p) => normalizeNumberInput(p.sharePct) || '0'));
      $('#shareSum').textContent = `Soma: ${num(sum.toFixed(), 2).replace(',00', '')}%`;
      $('#shareSum').className = `chip ${sum.eq(100) ? 'up' : 'warn'}`;
    } catch { $('#shareSum').textContent = ''; }
    try {
      lastPlan = planTravel(st);
    } catch (err) {
      lastPlan = null;
      if (['days', 'travelers', 'reservePct', 'rate'].includes(err.field)) {
        $(`#${err.field}`).setAttribute('aria-invalid', 'true'); $(`#${err.field}-err`).textContent = err.message;
      } else $('#planErr').textContent = err.message;
      $('#summary').innerHTML = note(esc(err.message), 'alert');
      $('#payTable').innerHTML = '';
      return;
    }
    const p = lastPlan;
    $('#summary').innerHTML = `
      <div class="eyebrow">Custo estimado em reais</div>
      <div class="hero-value"><span class="cur">R$</span><span class="big num">${num(p.totalBRL, 2)}</span></div>
      <div class="hero-pair">
        <div class="stat"><div class="label">Por viajante</div><div class="value num">${brl(p.perTravelerBRL)}</div></div>
        <div class="stat"><div class="label">Por dia</div><div class="value num">${brl(p.perDayBRL)}</div></div>
      </div>
      <div class="breakdown">
        <div class="line"><span>Gastos previstos</span><span class="num">${usd(p.itemsUSD)}</span></div>
        <div class="line"><span>Reserva (${num(p.reservePct, 0)}%)</span><span class="num">${usd(p.reserveUSD)}</span></div>
        <div class="line"><span><strong>Orçamento em dólar</strong></span><strong class="num">${usd(p.totalUSD)}</strong></div>
        <div class="line"><span>Pela cotação de referência</span><span class="num">${brl(p.referenceBRL)}</span></div>
        <div class="line"><span>Spread + IOF</span><span class="num down">+ ${brl(p.costsBRL)}</span></div>
      </div>`;
    $('#payTable').innerHTML = p.payments.map((x) => `<tr><td>${esc(x.label)} <span class="muted tiny">${num(x.sharePct, 0)}%</span></td><td class="right num">${usd(x.amountUSD)}</td><td class="right num">${rate(x.effectiveRate)}</td><td class="right num"><strong>${brl(x.amountBRL)}</strong></td></tr>`).join('')
      + `<tr class="total"><td>Total</td><td class="right num">${usd(p.totalUSD)}</td><td></td><td class="right num">${brl(p.totalBRL)}</td></tr>`;
  }

  function computeQuotes() {
    persist();
    $('#buyAmount').setAttribute('aria-invalid', 'false'); $('#buyAmount-err').textContent = '';
    const filled = st.quotes.filter((q) => String(q.rate).trim());
    if (!filled.length) { $('#quoteResult').innerHTML = '<p class="tiny muted">Preencha ao menos uma cotação para comparar.</p>'; return; }
    try {
      const res = compareQuotes({ amountUSD: st.buyAmount, quotes: filled });
      const worst = res.quotes.reduce((a, b) => (Number(b.totalBRL) > Number(a.totalBRL) ? b : a));
      $('#quoteResult').innerHTML = `<div class="table-wrap"><table>
        <thead><tr><th>Opção</th><th class="right">Cotação</th><th class="right hide-sm">IOF</th><th class="right">Total R$</th><th class="right">Efetivo</th></tr></thead>
        <tbody>${res.quotes.map((q) => `<tr><td>${esc(q.label)} ${q.best ? '<span class="chip up">melhor</span>' : ''}</td><td class="right num">${rate(q.rate)}</td>
          <td class="right num hide-sm">${brl(q.iofBRL)}</td><td class="right num"><strong>${brl(q.totalBRL)}</strong>${q.best ? '' : `<br><span class="tiny down">+ ${brl(q.diffVsBestBRL)}</span>`}</td><td class="right num">${rate(q.effectiveRate)}</td></tr>`).join('')}</tbody></table></div>
        ${worst.best ? '' : note(`Escolhendo a melhor opção você economiza <strong>${brl(worst.diffVsBestBRL)}</strong> em relação à mais cara.`, 'trophy')}`;
    } catch (err) {
      if (err.field === 'amountUSD') { $('#buyAmount').setAttribute('aria-invalid', 'true'); $('#buyAmount-err').textContent = err.message; }
      $('#quoteResult').innerHTML = note(esc(err.message), 'alert');
    }
  }

  const computeAll = debounce(() => { computePlan(); computeQuotes(); }, 120);

  function setRateFromQuote(force) {
    const q = getState().quote;
    if (q && (force || !st.rateTouched || !String(st.rate).trim())) {
      st.rate = toInput(q.ptax.sell); st.rateTouched = false;
      $('#rate').value = st.rate;
      $('#rateInfo').textContent = `PTAX de ${date(q.ptax.date)}${q.demo ? ' (simulada)' : ''}`;
      computePlan();
    }
  }

  for (const id of ['days', 'travelers', 'reservePct', 'rate', 'buyAmount']) {
    $(`#${id}`).addEventListener('input', (e) => {
      st[id] = e.target.value;
      if (id === 'rate') { st.rateTouched = true; $('#rateInfo').textContent = 'Cotação informada por você'; }
      computeAll();
    });
  }
  root.addEventListener('input', (e) => {
    const row = e.target.closest('[data-list]'); if (!row || !e.target.dataset.k) return;
    st[row.dataset.list][Number(row.dataset.i)][e.target.dataset.k] = e.target.value;
    computeAll();
  });
  root.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]'); if (!rm) return;
    const list = st[rm.dataset.rm];
    if (list.length <= 1) return;
    list.splice(Number(rm.dataset.i), 1); renderLists(); computePlan(); computeQuotes();
  });
  $('#addItem').addEventListener('click', () => { if (st.items.length < 30) { st.items.push({ label: '', mode: 'total', amountUSD: '' }); renderLists(); } });
  $('#addPay').addEventListener('click', () => { if (st.payments.length < 6) { st.payments.push({ label: 'Outra forma', sharePct: '0', spreadPct: '2', iofPct: '3,5' }); renderLists(); computePlan(); } });
  $('#addQuote').addEventListener('click', () => { if (st.quotes.length < 8) { st.quotes.push({ label: `Opção ${st.quotes.length + 1}`, rate: '', iofPct: '3,5', feeBRL: '' }); renderLists(); } });
  $('#usePtax').addEventListener('click', async () => { await loadQuote(); setRateFromQuote(true); });
  $('#useCash').addEventListener('click', () => {
    const cash = lastPlan?.payments.find((p) => /esp[eé]cie|cash|dinheiro/i.test(p.label)) || lastPlan?.payments.at(-1);
    if (!cash) return;
    st.buyAmount = toInput(cash.amountUSD); $('#buyAmount').value = st.buyAmount; computeQuotes();
  });

  renderLists();
  computePlan();
  computeQuotes();
  const unsub = subscribe(() => setRateFromQuote(false));
  await loadQuote();
  setRateFromQuote(false);
  return unsub;
}
