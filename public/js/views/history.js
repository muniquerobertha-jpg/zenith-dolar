/** Histórico da PTAX: gráfico, filtros de período, variações, altas e baixas. */
import { api } from '../api.js';
import { lineChart } from '../chart.js';
import { rate, pct, trend, date, weekday, num, esc } from '../format.js';
import { note, storage, toast } from '../ui.js';

const PERIODS = [['7d', '7 dias'], ['30d', '30 dias'], ['90d', '90 dias'], ['6m', '6 meses'], ['1y', '1 ano'], ['5y', '5 anos'], ['custom', 'Personalizado']];

export default async function historyView(root) {
  const st = { period: storage.get('historyPeriod', '90d'), filter: 'all', data: null };
  const todayIso = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

  root.innerHTML = `
    <section class="card">
      <div class="card-head">
        <div class="seg" role="group" aria-label="Período">${PERIODS.map(([k, l]) => `<button type="button" data-p="${k}">${l}</button>`).join('')}</div>
        <button class="btn btn-secondary btn-sm" id="csv" type="button">Exportar CSV</button>
      </div>
      <form class="row row-3" id="customForm" hidden>
        <div class="field"><label for="start">Data inicial</label><input class="input" type="date" id="start" min="1994-07-01" max="${todayIso}"></div>
        <div class="field"><label for="end">Data final</label><input class="input" type="date" id="end" min="1994-07-01" max="${todayIso}"></div>
        <div class="field"><span class="label">&nbsp;</span><button class="btn btn-primary" type="submit">Aplicar período</button></div>
      </form>
    </section>

    <section class="grid grid-4" id="stats"></section>

    <section class="card chart-card">
      <div class="card-head"><div><h2>Evolução do dólar (PTAX venda)</h2><p id="chartSub"></p></div></div>
      <div class="chart" id="chart"></div>
      <div class="legend"><span><i class="l-line"></i>PTAX venda</span><span><i class="l-avg"></i>Média do período</span><span><i class="l-max"></i>Máxima</span><span><i class="l-min"></i>Mínima</span></div>
    </section>

    <section class="grid grid-side">
      <article class="card">
        <div class="card-head">
          <div><h2>Movimentos diários</h2><p>Variação de cada dia útil em relação ao anterior</p></div>
          <div class="seg" role="group" aria-label="Filtrar movimentos">
            <button type="button" data-f="all">Todos</button><button type="button" data-f="up">Altas</button><button type="button" data-f="down">Baixas</button>
          </div>
        </div>
        <div class="table-wrap scroll-y"><table>
          <thead><tr><th>Data</th><th class="right">Compra</th><th class="right">Venda</th><th class="right">Variação</th></tr></thead>
          <tbody id="moves"></tbody>
        </table></div>
      </article>
      <aside class="card">
        <div class="card-head"><div><h3>Leitura do período</h3></div></div>
        <div id="summary"></div>
      </aside>
    </section>`;

  const $ = (s) => root.querySelector(s);
  let chart = null;

  function setPressed() {
    root.querySelectorAll('[data-p]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.p === st.period)));
    root.querySelectorAll('[data-f]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === st.filter)));
    $('#customForm').hidden = st.period !== 'custom';
  }

  async function load(params) {
    $('#chart').innerHTML = '<div class="chart-empty skeleton">carregando</div>';
    $('#stats').innerHTML = Array.from({ length: 4 }, () => '<div class="stat card skeleton"><div class="value">—</div></div>').join('');
    try {
      const data = await api.history(params);
      if (!root.isConnected) return;
      st.data = data;
      render();
    } catch (err) {
      if (!root.isConnected) return;
      st.data = null;
      $('#chart').innerHTML = `<div class="chart-empty">${esc(err.message)}</div>`;
      $('#stats').innerHTML = '';
      $('#moves').innerHTML = '';
      $('#summary').innerHTML = note(esc(err.message), 'alert');
    }
  }

  function render() {
    const { stats: s, points } = st.data;
    if (!s) {
      $('#chart').innerHTML = '<div class="chart-empty">Não há cotações neste período (fins de semana e feriados não têm PTAX).</div>';
      $('#stats').innerHTML = ''; $('#moves').innerHTML = ''; $('#summary').innerHTML = '';
      return;
    }
    $('#chartSub').textContent = `${date(s.start.date)} a ${date(s.end.date)} · ${s.count} dias úteis${st.data.stale ? ' · dados salvos localmente' : ''}`;
    chart?.destroy();
    chart = lineChart($('#chart'), points.map((p) => ({ date: p.date, value: p.sell })), { average: s.average, label: `PTAX de venda de ${date(s.start.date)} a ${date(s.end.date)}` });

    const dir = trend(s.changePct);
    $('#stats').innerHTML = [
      { l: 'Variação no período', v: pct(s.changePct), c: dir, sub: `${rate(s.start.value)} → ${rate(s.end.value)}` },
      { l: 'Máxima', v: rate(s.max.value), c: '', sub: `${weekday(s.max.date)}, ${date(s.max.date)}` },
      { l: 'Mínima', v: rate(s.min.value), c: '', sub: `${weekday(s.min.date)}, ${date(s.min.date)}` },
      { l: 'Média', v: rate(s.average), c: '', sub: `amplitude de ${num(s.amplitudePct, 2)}%` },
    ].map((t) => `<div class="stat card"><div class="label">${t.l}</div><div class="value num ${t.c}">${t.v}</div><div class="sub">${t.sub}</div></div>`).join('');

    const total = s.ups + s.downs + s.flat || 1;
    $('#summary').innerHTML = `
      <div class="breakdown">
        <div class="line"><span>Dias de alta</span><strong class="up num">${s.ups} <span class="d">(${Math.round((s.ups / total) * 100)}%)</span></strong></div>
        <div class="line"><span>Dias de baixa</span><strong class="down num">${s.downs} <span class="d">(${Math.round((s.downs / total) * 100)}%)</span></strong></div>
        <div class="line"><span>Dias estáveis</span><strong class="num">${s.flat}</strong></div>
        <div class="line"><span>Maior alta diária</span><strong class="up num">${s.biggestUp ? `${pct(s.biggestUp.pct)} <span class="d">${date(s.biggestUp.date)}</span>` : '—'}</strong></div>
        <div class="line"><span>Maior queda diária</span><strong class="down num">${s.biggestDown ? `${pct(s.biggestDown.pct)} <span class="d">${date(s.biggestDown.date)}</span>` : '—'}</strong></div>
      </div>
      ${note(`No período, o dólar ${dir === 'up' ? 'subiu' : dir === 'down' ? 'caiu' : 'ficou estável'} ${pct(s.changePct).replace(/^[+−-]/, '')} frente ao real. Valores de referência (PTAX), sem spread nem IOF.`)}`;
    renderMoves();
  }

  function renderMoves() {
    if (!st.data?.stats) return;
    const byDate = new Map(st.data.points.map((p) => [p.date, p]));
    const rows = [...st.data.stats.days].reverse().filter((d) => st.filter === 'all' || d.direction === st.filter).slice(0, 300);
    $('#moves').innerHTML = rows.length ? rows.map((d) => {
      const p = byDate.get(d.date);
      const cls = d.direction === 'up' ? 'up' : d.direction === 'down' ? 'down' : 'muted';
      return `<tr><td>${weekday(d.date)}, ${date(d.date)}</td><td class="right num">${rate(p.buy)}</td><td class="right num">${rate(p.sell)}</td>
        <td class="right num ${cls}">${d.changePct === null ? '—' : pct(d.changePct)}</td></tr>`;
    }).join('') : '<tr><td colspan="4" class="muted">Nenhum dia neste filtro.</td></tr>';
  }

  function exportCsv() {
    if (!st.data?.points?.length) { toast('Carregue um período com dados primeiro.', 'error'); return; }
    const lines = ['data;ptax_compra;ptax_venda;variacao_pct'];
    const ch = new Map(st.data.stats.days.map((d) => [d.date, d.changePct]));
    for (const p of st.data.points) lines.push(`${p.date};${p.buy.replace('.', ',')};${p.sell.replace('.', ',')};${(ch.get(p.date) ?? '').replace('.', ',')}`);
    const blob = new Blob([`﻿${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ptax_${st.data.start}_${st.data.end}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  root.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => {
    st.period = b.dataset.p;
    storage.set('historyPeriod', st.period);
    setPressed();
    if (st.period !== 'custom') load({ period: st.period });
    else $('#start').focus();
  }));
  root.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => { st.filter = b.dataset.f; setPressed(); renderMoves(); }));
  $('#customForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const start = $('#start').value; const end = $('#end').value;
    if (!start || !end) { toast('Informe as duas datas.', 'error'); return; }
    load({ start, end });
  });
  $('#csv').addEventListener('click', exportCsv);

  if (!PERIODS.some(([k]) => k === st.period)) st.period = '90d';
  setPressed();
  if (st.period === 'custom') {
    $('#end').value = todayIso;
    $('#start').value = new Date(Date.now() - 60 * 86400_000).toISOString().slice(0, 10);
    load({ start: $('#start').value, end: $('#end').value });
  } else {
    load({ period: st.period });
  }
  return () => chart?.destroy();
}

