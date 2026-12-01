/** Histórico de conversões salvas (banco de dados do servidor). */
import { api } from '../api.js';
import { icons } from '../icons.js';
import { brl, usd, rate, dateTime, date, esc } from '../format.js';
import { toast, empty, note } from '../ui.js';
import { Decimal } from '/shared/decimal.js';

const SOURCE_LABEL = { ptax: 'PTAX', manual: 'Manual', market: 'Comercial', estimate: 'Cartão (estim.)' };

export default async function records(root) {
  root.innerHTML = `
    <section class="grid grid-4" id="tiles"></section>
    <section class="card">
      <div class="card-head">
        <div><h2>Conversões registradas</h2><p id="count"></p></div>
        <div class="actions">
          <a class="btn btn-secondary btn-sm" href="#/conversor">${icons.plus}Nova conversão</a>
          <button class="btn btn-danger btn-sm" id="clear" type="button">${icons.trash}Apagar tudo</button>
        </div>
      </div>
      <div id="list"></div>
    </section>`;
  const $ = (s) => root.querySelector(s);
  let items = [];
  let confirmClear = false;

  function render() {
    $('#count').textContent = items.length ? `${items.length} registro(s)` : '';
    $('#clear').hidden = !items.length;
    const usdToBrl = items.filter((c) => c.direction === 'USD_BRL');
    const brlToUsd = items.filter((c) => c.direction === 'BRL_USD');
    $('#tiles').innerHTML = items.length ? [
      { l: 'Registros', v: String(items.length), sub: 'salvos neste servidor' },
      { l: 'Dólares convertidos', v: usd(Decimal.sum(usdToBrl.map((c) => c.amount)).toFixed(2)), sub: `${usdToBrl.length} conversão(ões) US$ → R$` },
      { l: 'Reais convertidos', v: brl(Decimal.sum(brlToUsd.map((c) => c.amount)).toFixed(2)), sub: `${brlToUsd.length} conversão(ões) R$ → US$` },
      { l: 'Último registro', v: date(items[0].createdAt.slice(0, 10)), sub: `taxa ${rate(items[0].rate)}` },
    ].map((t) => `<div class="stat card"><div class="label">${t.l}</div><div class="value num">${t.v}</div><div class="sub">${t.sub}</div></div>`).join('') : '';

    if (!items.length) {
      $('#list').innerHTML = empty('Nenhuma conversão salva. Use o conversor e toque em "Salvar no histórico".');
      return;
    }
    $('#list').innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>Data</th><th class="right">Valor</th><th class="right">Resultado</th><th class="right">Cotação</th><th class="hide-sm">Origem</th><th></th></tr></thead>
      <tbody>${items.map((c) => {
        const isUsd = c.direction === 'USD_BRL';
        return `<tr data-id="${c.id}">
          <td>${dateTime(c.createdAt)}</td>
          <td class="right num">${isUsd ? usd(c.amount) : brl(c.amount)}</td>
          <td class="right num"><strong>${isUsd ? brl(c.result) : usd(c.result)}</strong></td>
          <td class="right num">${rate(c.rate)}</td>
          <td class="hide-sm"><span class="chip ${c.rateSource === 'ptax' ? 'ref' : 'gold'}">${esc(SOURCE_LABEL[c.rateSource] || c.rateSource)}</span>${c.rateDate ? ` <span class="tiny muted">${date(c.rateDate)}</span>` : ''}</td>
          <td class="right"><button class="icon-btn danger" type="button" data-del="${c.id}" aria-label="Excluir registro de ${dateTime(c.createdAt)}">${icons.trash}</button></td>
        </tr>`;
      }).join('')}</tbody></table></div>`;
  }

  async function load() {
    $('#list').innerHTML = '<div class="skeleton" aria-busy="true">carregando</div>';
    try {
      const data = await api.conversions(200);
      items = data.items;
      render();
    } catch (err) {
      $('#list').innerHTML = note(esc(err.message), 'alert');
    }
  }

  $('#list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    b.disabled = true;
    try {
      await api.deleteConversion(b.dataset.del);
      items = items.filter((c) => String(c.id) !== b.dataset.del);
      render();
      toast('Registro excluído.', 'success');
    } catch (err) {
      b.disabled = false;
      toast(err.message, 'error');
    }
  });
  $('#clear').addEventListener('click', async () => {
    const btn = $('#clear');
    if (!confirmClear) {
      confirmClear = true;
      btn.innerHTML = `${icons.alert}Confirmar exclusão de tudo`;
      setTimeout(() => { confirmClear = false; if (btn.isConnected) btn.innerHTML = `${icons.trash}Apagar tudo`; }, 4000);
      return;
    }
    confirmClear = false;
    try {
      const r = await api.clearConversions();
      items = [];
      render();
      toast(`${r.deleted} registro(s) apagado(s).`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  await load();
}
