/** Conversor de moedas USD ⇄ BRL. */
import { api } from '../api.js';
import { loadQuote, subscribe, getState } from '../store.js';
import { icons } from '../icons.js';
import { brl, usd, rate, num, date, dateTime, esc, toInput } from '../format.js';
import { field, toast, storage, note, empty } from '../ui.js';
import { convert } from '/shared/calculators.js';
import { parseRate } from '/shared/validation.js';

const SOURCES = [
  { id: 'ptax', label: 'PTAX' },
  { id: 'market', label: 'Comercial' },
  { id: 'estimate', label: 'Cartão (estim.)' },
  { id: 'manual', label: 'Manual' },
];

export default async function converter(root) {
  const saved = storage.get('converter', {});
  const st = {
    direction: saved.direction === 'BRL_USD' ? 'BRL_USD' : 'USD_BRL',
    source: SOURCES.some((s) => s.id === saved.source) ? saved.source : 'ptax',
    amount: saved.amount || '100',
    manual: saved.manual || '',
    last: null,
  };

  root.innerHTML = `
    <section class="grid grid-side">
      <article class="card">
        <div class="card-head">
          <div><h2>Converter</h2><p>O resultado atualiza enquanto você digita</p></div>
          <div class="seg" role="group" aria-label="Direção">
            <button type="button" data-dir="USD_BRL">US$ → R$</button>
            <button type="button" data-dir="BRL_USD">R$ → US$</button>
          </div>
        </div>
        <div class="converter">
          <div id="amountField"></div>
          <div class="actions" id="quick"></div>
          <div class="swap-wrap"><button class="swap-btn" id="swap" type="button" aria-label="Inverter moedas">${icons.swap}</button></div>
          <div class="result-box" aria-live="polite">
            <span class="eyebrow" id="resultLabel"></span>
            <div class="value num" id="result">—</div>
            <div class="rate-used" id="rateUsed"></div>
          </div>
          <div class="field">
            <span class="label">Cotação utilizada no cálculo</span>
            <div class="seg" role="group" aria-label="Origem da cotação" id="sources">
              ${SOURCES.map((s) => `<button type="button" data-src="${s.id}">${s.label}</button>`).join('')}
            </div>
          </div>
          <div id="manualWrap">${field({ id: 'manualRate', label: 'Sua cotação (R$ por US$ 1)', prefix: 'R$', placeholder: 'ex.: 5,4500', value: st.manual, hint: 'Use a cotação informada pelo seu banco, cartão ou casa de câmbio.' })}</div>
          <div id="sourceNote"></div>
          <div class="actions">
            <button class="btn btn-primary" id="save" type="button">${icons.save}Salvar no histórico</button>
            <a class="btn btn-secondary" href="#/registros">${icons.list}Ver registros</a>
          </div>
        </div>
      </article>
      <aside class="card">
        <div class="card-head"><div><h3>Últimas conversões salvas</h3><p>Os 5 registros mais recentes</p></div></div>
        <div id="recent"></div>
      </aside>
    </section>`;

  const $ = (s) => root.querySelector(s);

  function renderAmountField() {
    const isUsd = st.direction === 'USD_BRL';
    $('#amountField').innerHTML = field({ id: 'amount', label: isUsd ? 'Valor em dólar' : 'Valor em real', prefix: isUsd ? 'US$' : 'R$', value: toInput(st.amount), lg: true });
    $('#amount').addEventListener('input', (e) => { st.amount = e.target.value; update(); });
    $('#quick').innerHTML = ['1', '10', '100', '1000', '5000'].map((v) => `<button class="btn btn-secondary btn-sm" type="button" data-q="${v}">${isUsd ? 'US$' : 'R$'} ${num(v, 0)}</button>`).join('');
    $('#quick').querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
      st.amount = b.dataset.q; $('#amount').value = b.dataset.q; update();
    }));
    root.querySelectorAll('[data-dir]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.dir === st.direction)));
  }

  /** Devolve {rate, label, date} da origem escolhida ou lança erro legível. */
  function currentRate() {
    const q = getState().quote;
    if (st.source === 'manual') {
      const r = parseRate(st.manual, 'manualRate', 'Cotação manual');
      return { rate: r.toFixed(), label: 'Cotação manual', date: null };
    }
    if (!q) throw new Error('Cotação oficial indisponível no momento. Selecione "Manual" e informe a cotação.');
    if (st.source === 'ptax') return { rate: q.ptax.sell, label: `PTAX venda de ${date(q.ptax.date)}`, date: q.ptax.date };
    if (st.source === 'market') {
      if (!q.market?.available) throw new Error('Cotação comercial indisponível agora. Use a PTAX ou informe uma cotação manual.');
      return { rate: q.market.ask, label: `Comercial venda · ${dateTime(q.market.updatedAt)}`, date: q.market.updatedAt?.slice(0, 10) || null };
    }
    const card = q.estimates.find((e) => e.id === 'card');
    return { rate: card.effective, label: `Estimativa no cartão (PTAX + ${num(card.spreadPct, 1)}% spread + ${num(card.iofPct, 1)}% IOF)`, date: q.ptax.date };
  }

  function update() {
    storage.set('converter', { direction: st.direction, source: st.source, amount: st.amount, manual: st.manual });
    root.querySelectorAll('[data-src]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.src === st.source)));
    $('#manualWrap').hidden = st.source !== 'manual';
    const isUsd = st.direction === 'USD_BRL';
    $('#resultLabel').textContent = isUsd ? 'Você recebe / paga em reais' : 'Equivale em dólares';
    const notes = {
      ptax: 'A PTAX é a referência oficial do Banco Central. Na prática, instituições cobram spread e IOF além dela.',
      market: 'Cotação comercial de mercado (fonte externa). Varia ao longo do dia e também não inclui spread nem IOF.',
      estimate: 'Estimativa do custo no cartão de crédito internacional. Ajuste os percentuais no simulador de compras.',
      manual: 'Informe a cotação efetivamente oferecida a você para obter o valor real da operação.',
    };
    $('#sourceNote').innerHTML = note(notes[st.source]);
    $('#amount').setAttribute('aria-invalid', 'false');
    $('#amount-err').textContent = '';
    $('#manualRate').setAttribute('aria-invalid', 'false');
    $('#manualRate-err').textContent = '';
    let r;
    try {
      r = currentRate();
    } catch (err) {
      st.last = null;
      $('#result').textContent = '—';
      $('#rateUsed').innerHTML = `<span class="down">${esc(err.message)}</span>`;
      if (st.source === 'manual' && String(st.manual).trim()) {
        $('#manualRate').setAttribute('aria-invalid', 'true');
        $('#manualRate-err').textContent = err.message;
      }
      return;
    }
    try {
      const out = convert({ amount: st.amount, rate: r.rate, direction: st.direction });
      st.last = { ...out, source: st.source, rateDate: r.date };
      $('#result').textContent = isUsd ? brl(out.result) : usd(out.result);
      $('#rateUsed').innerHTML = `<span class="chip ${st.source === 'ptax' ? 'ref' : 'gold'}">Taxa: ${rate(out.rate, 4)}</span><span>${esc(r.label)}</span><span class="muted">US$ 1 = ${rate(out.rate)} · R$ 1 = US$ ${num(out.inverseRate, 4)}</span>`;
    } catch (err) {
      st.last = null;
      $('#result').textContent = '—';
      $('#rateUsed').textContent = '';
      if (String(st.amount).trim()) {
        $('#amount').setAttribute('aria-invalid', 'true');
        $('#amount-err').textContent = err.message;
      }
    }
  }

  async function renderRecent() {
    const box = $('#recent');
    try {
      const { items } = await api.conversions(5);
      if (!root.isConnected) return;
      box.innerHTML = items.length ? `<div class="breakdown">${items.map((c) => `
        <div class="line"><span>${c.direction === 'USD_BRL' ? usd(c.amount) : brl(c.amount)} → <strong>${c.direction === 'USD_BRL' ? brl(c.result) : usd(c.result)}</strong><br><span class="d">${dateTime(c.createdAt)} · taxa ${rate(c.rate)}</span></span></div>`).join('')}</div>`
        : empty('Nenhuma conversão salva ainda.');
    } catch (err) {
      box.innerHTML = note(esc(err.message), 'alert');
    }
  }

  root.querySelectorAll('[data-dir]').forEach((b) => b.addEventListener('click', () => {
    if (st.direction === b.dataset.dir) return;
    st.direction = b.dataset.dir;
    renderAmountField(); update();
  }));
  $('#swap').addEventListener('click', () => {
    // Inverte e leva o resultado atual para o campo de valor
    if (st.last) st.amount = st.last.result;
    st.direction = st.direction === 'USD_BRL' ? 'BRL_USD' : 'USD_BRL';
    renderAmountField(); update();
  });
  root.querySelectorAll('[data-src]').forEach((b) => b.addEventListener('click', () => {
    st.source = b.dataset.src; update();
    if (st.source === 'manual') $('#manualRate').focus();
  }));
  $('#manualRate').addEventListener('input', (e) => { st.manual = e.target.value; update(); });
  $('#save').addEventListener('click', async () => {
    if (!st.last) { toast('Corrija os campos antes de salvar.', 'error'); return; }
    const btn = $('#save');
    btn.disabled = true;
    try {
      await api.saveConversion({ amount: st.last.amount, direction: st.direction, rate: st.last.rate, rateSource: st.source, rateDate: st.last.rateDate });
      toast('Conversão salva no histórico.', 'success');
      renderRecent();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  renderAmountField();
  const unsub = subscribe(() => update());
  update();
  renderRecent();
  loadQuote();
  return unsub;
}
