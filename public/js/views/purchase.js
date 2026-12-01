/** Simulador de compras internacionais com comparação de cenários. */
import { loadQuote, getState, subscribe } from '../store.js';
import { icons } from '../icons.js';
import { brl, usd, rate, num, pct, esc, toInput, date } from '../format.js';
import { field, storage, note, debounce } from '../ui.js';
import { compareScenarios, PURCHASE_PRESETS } from '/shared/calculators.js';

const FEE_TYPES = [['percent', '% sobre o valor'], ['brl', 'R$ fixo'], ['usd', 'US$ (convertido)']];

export default async function purchase(root) {
  const saved = storage.get('purchase', null);
  const st = saved || {
    priceUSD: '199,90',
    rate: '',
    rateTouched: false,
    fees: [{ label: 'Frete', type: 'usd', value: '' }],
    scenarios: PURCHASE_PRESETS.map((p) => ({ label: p.label, spreadPct: toInput(p.spreadPct), iofPct: toInput(p.iofPct) })),
  };

  root.innerHTML = `
    <section class="grid grid-side">
      <article class="card">
        <div class="card-head"><div><h2>Dados da compra</h2><p>Produto, cotação e taxas adicionais</p></div></div>
        <div class="form">
          <div class="row">
            ${field({ id: 'priceUSD', label: 'Valor do produto', prefix: 'US$', value: st.priceUSD })}
            ${field({ id: 'rate', label: 'Cotação utilizada', prefix: 'R$', value: st.rate, hint: '' })}
          </div>
          <div class="actions"><button class="btn btn-secondary btn-sm" id="usePtax" type="button">${icons.refresh}Usar PTAX atual</button><span class="tiny muted" id="rateInfo"></span></div>
          <div>
            <div class="eyebrow">Outras taxas (opcional)</div>
            <p class="tiny muted">Frete, impostos de importação, tarifas da plataforma… Percentuais incidem sobre o valor convertido com spread.</p>
          </div>
          <div class="list-head fee-row"><span>Descrição</span><span>Tipo</span><span>Valor</span><span></span></div>
          <div class="list-rows" id="fees"></div>
          <div><button class="btn btn-secondary btn-sm" id="addFee" type="button">${icons.plus}Adicionar taxa</button></div>
          <span class="error" id="formErr" role="alert"></span>
        </div>
      </article>
      <aside class="card">
        <div class="card-head"><div><h3>Resultado</h3><p>Melhor cenário para esta compra</p></div></div>
        <div id="summary"></div>
      </aside>
    </section>

    <section>
      <div class="card-head"><div><h2>Comparação de cenários</h2><p>Edite nome, spread e IOF de cada forma de pagamento</p></div>
        <button class="btn btn-secondary btn-sm" id="addScenario" type="button">${icons.plus}Novo cenário</button></div>
      <div class="grid grid-3" id="scenarios"></div>
    </section>

    <section class="card">
      <div class="card-head"><div><h2>Quadro comparativo</h2></div></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Cenário</th><th class="right">Total em R$</th><th class="right">Dólar efetivo</th><th class="right hide-sm">Custo além da cotação</th><th class="right">Diferença</th></tr></thead>
        <tbody id="table"></tbody>
      </table></div>
      ${note('O IOF de 3,5% é a alíquota vigente para cartões internacionais e compra de moeda (Decreto 12.499/2025). Spreads variam por instituição: consulte a sua. Impostos de importação dependem do produto e do programa da plataforma.')}
    </section>`;

  const $ = (s) => root.querySelector(s);
  const persist = () => storage.set('purchase', st);

  function renderFees() {
    $('#fees').innerHTML = st.fees.map((f, i) => `
      <div class="fee-row" data-i="${i}">
        <input class="input" data-k="label" aria-label="Descrição da taxa ${i + 1}" value="${esc(f.label)}" placeholder="Descrição">
        <label class="cell"><span class="cap">Tipo</span><select class="input" data-k="type" aria-label="Tipo da taxa ${i + 1}">${FEE_TYPES.map(([v, l]) => `<option value="${v}" ${f.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="cell"><span class="cap">Valor</span><input class="input" data-k="value" inputmode="decimal" aria-label="Valor da taxa ${i + 1}" value="${esc(f.value)}" placeholder="0"></label>
        <button class="icon-btn danger" type="button" data-rm="${i}" aria-label="Remover taxa">${icons.trash}</button>
      </div>`).join('') || '<p class="tiny muted">Nenhuma taxa adicional.</p>';
  }

  function renderScenarioInputs() {
    $('#scenarios').innerHTML = st.scenarios.map((s, i) => `
      <div class="scenario" data-s="${i}">
        <div class="head"><input data-k="label" value="${esc(s.label)}" aria-label="Nome do cenário ${i + 1}" maxlength="60">
          ${st.scenarios.length > 1 ? `<button class="icon-btn danger" type="button" data-rms="${i}" aria-label="Remover cenário">${icons.trash}</button>` : ''}</div>
        <div class="row">
          ${field({ id: `sp${i}`, label: 'Spread', suffix: '%', value: s.spreadPct }).replace('<input', '<input data-k="spreadPct"')}
          ${field({ id: `iof${i}`, label: 'IOF', suffix: '%', value: s.iofPct }).replace('<input', '<input data-k="iofPct"')}
        </div>
        <div data-out></div>
      </div>`).join('');
  }

  function compute() {
    persist();
    $('#formErr').textContent = '';
    ['priceUSD', 'rate'].forEach((id) => { $(`#${id}`).setAttribute('aria-invalid', 'false'); $(`#${id}-err`).textContent = ''; });
    let results;
    try {
      results = compareScenarios({ priceUSD: st.priceUSD, rate: st.rate, fees: st.fees, scenarios: st.scenarios });
    } catch (err) {
      const target = err.field === 'priceUSD' || err.field === 'rate' ? err.field : null;
      if (target) { $(`#${target}`).setAttribute('aria-invalid', 'true'); $(`#${target}-err`).textContent = err.message; }
      else $('#formErr').textContent = err.message;
      root.querySelectorAll('[data-out]').forEach((o) => { o.innerHTML = ''; });
      $('#table').innerHTML = '';
      $('#summary').innerHTML = note(esc(err.message), 'alert');
      return;
    }
    results.forEach((r, i) => {
      const card = root.querySelector(`[data-s="${i}"]`);
      card.classList.toggle('best', r.cheapest);
      card.querySelector('[data-out]').innerHTML = `
        <div class="breakdown">${r.lines.map((l) => `<div class="line"><span>${esc(l.label)} <span class="d">${esc(l.detail || '')}</span></span><span class="num">${brl(l.value)}</span></div>`).join('')}
        <div class="line total"><span>Total</span><span class="num">${brl(r.totalBRL)}</span></div></div>
        <div class="actions"><span class="chip gold">US$ 1 = ${rate(r.effectiveRate)}</span>${r.cheapest ? `<span class="chip up">${icons.trophy.replace('<svg', '<svg width="12" height="12"')}Mais barato</span>` : `<span class="chip down">+ ${brl(r.diffVsCheapestBRL)}</span>`}</div>`;
    });
    $('#table').innerHTML = results.map((r) => `
      <tr><td>${esc(r.label)} ${r.cheapest ? '<span class="chip up">melhor</span>' : ''}</td>
      <td class="right num"><strong>${brl(r.totalBRL)}</strong></td><td class="right num">${rate(r.effectiveRate)}</td>
      <td class="right num hide-sm">${brl(r.extraCostBRL)} <span class="muted">(${pct(r.extraCostPct)})</span></td>
      <td class="right num">${r.cheapest ? '—' : `+ ${brl(r.diffVsCheapestBRL)}`}</td></tr>`).join('');
    const best = results.find((r) => r.cheapest);
    const worst = results.reduce((a, b) => (Number(b.totalBRL) > Number(a.totalBRL) ? b : a));
    $('#summary').innerHTML = `
      <div class="eyebrow">Melhor opção</div>
      <h3>${esc(best.label)}</h3>
      <div class="hero-value"><span class="cur">R$</span><span class="big num">${num(best.totalBRL, 2)}</span></div>
      <div class="breakdown">
        <div class="line"><span>Valor em dólar (com taxas em US$)</span><span class="num">${usd(best.baseUSD)}</span></div>
        <div class="line"><span>Pela cotação pura</span><span class="num">${brl(results[0].lines[0].value)}</span></div>
        <div class="line"><span>Dólar efetivo</span><span class="num">${rate(best.effectiveRate)}</span></div>
        ${worst !== best ? `<div class="line"><span>Economia vs. ${esc(worst.label)}</span><strong class="num up">${brl(worst.diffVsCheapestBRL)}</strong></div>` : ''}
      </div>`;
  }
  const computeSoon = debounce(compute, 120);

  function setRateFromQuote(force) {
    const q = getState().quote;
    if (q && (force || !st.rateTouched || !String(st.rate).trim())) {
      st.rate = toInput(q.ptax.sell);
      st.rateTouched = false;
      $('#rate').value = st.rate;
      $('#rateInfo').textContent = `PTAX venda de ${date(q.ptax.date)}${q.demo ? ' (simulada)' : ''}`;
      compute();
    } else if (!q && !String(st.rate).trim()) {
      $('#rateInfo').textContent = 'PTAX indisponível — digite a cotação.';
    }
  }

  // Eventos
  $('#priceUSD').addEventListener('input', (e) => { st.priceUSD = e.target.value; computeSoon(); });
  $('#rate').addEventListener('input', (e) => { st.rate = e.target.value; st.rateTouched = true; $('#rateInfo').textContent = 'Cotação informada por você'; computeSoon(); });
  $('#usePtax').addEventListener('click', async () => { await loadQuote(); setRateFromQuote(true); });
  $('#fees').addEventListener('input', (e) => {
    const row = e.target.closest('[data-i]'); if (!row) return;
    st.fees[Number(row.dataset.i)][e.target.dataset.k] = e.target.value; computeSoon();
  });
  $('#fees').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm]'); if (!b) return;
    st.fees.splice(Number(b.dataset.rm), 1); renderFees(); compute();
  });
  $('#addFee').addEventListener('click', () => {
    if (st.fees.length >= 10) return;
    st.fees.push({ label: '', type: 'percent', value: '' }); renderFees();
    root.querySelector(`[data-i="${st.fees.length - 1}"] input`).focus();
  });
  $('#scenarios').addEventListener('input', (e) => {
    const card = e.target.closest('[data-s]'); if (!card || !e.target.dataset.k) return;
    st.scenarios[Number(card.dataset.s)][e.target.dataset.k] = e.target.value; computeSoon();
  });
  $('#scenarios').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rms]'); if (!b) return;
    st.scenarios.splice(Number(b.dataset.rms), 1); renderScenarioInputs(); compute();
  });
  $('#addScenario').addEventListener('click', () => {
    if (st.scenarios.length >= 6) return;
    st.scenarios.push({ label: `Cenário ${st.scenarios.length + 1}`, spreadPct: '2', iofPct: '3,5' });
    renderScenarioInputs(); compute();
  });

  renderFees();
  renderScenarioInputs();
  compute();
  const unsub = subscribe(() => setRateFromQuote(false));
  await loadQuote();
  setRateFromQuote(false);
  return unsub;
}
