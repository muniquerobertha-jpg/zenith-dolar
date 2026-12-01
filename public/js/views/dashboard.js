/** Painel principal. */
import { api } from '../api.js';
import { loadQuote, subscribe } from '../store.js';
import { icons } from '../icons.js';
import { lineChart } from '../chart.js';
import { brl, rate, pct, trend, date, dateTime, num, esc } from '../format.js';
import { chipTrend, note, field, debounce } from '../ui.js';
import { convert, effectiveRate } from '/shared/calculators.js';
import { D } from '/shared/decimal.js';

export default async function dashboard(root) {
  root.innerHTML = `
    <section class="grid grid-hero">
      <article class="card hero" id="heroCard" aria-busy="true">
        <div class="card-head">
          <div><span class="eyebrow">Dólar PTAX · venda</span></div>
          <span class="chip ref">Referência oficial BCB</span>
        </div>
        <div id="hero"><div class="skeleton">carregando</div></div>
      </article>
      <article class="card">
        <div class="card-head">
          <div><h2>Referência × praticado</h2><p>Quanto você realmente paga por US$ 1</p></div>
        </div>
        <div class="compare-list" id="compare"></div>
      </article>
    </section>

    <section class="grid grid-4" id="tiles"></section>

    <section class="grid grid-side">
      <article class="card chart-card">
        <div class="card-head">
          <div><h2>Últimos 30 dias</h2><p id="chartSub">PTAX de venda, dias úteis</p></div>
          <a class="btn btn-secondary btn-sm" href="#/historico">${icons.chart}Ver histórico</a>
        </div>
        <div class="chart" id="miniChart"></div>
        <div class="legend"><span><i class="l-line"></i>PTAX venda</span><span><i class="l-max"></i>Máxima</span><span><i class="l-min"></i>Mínima</span></div>
      </article>
      <article class="card">
        <div class="card-head"><div><h2>Conversão rápida</h2><p>Dólar → real</p></div></div>
        <div class="form">
          ${field({ id: 'qcAmount', label: 'Valor em dólar', prefix: 'US$', value: '100', lg: true })}
          <div class="breakdown" id="qcResult"></div>
          <a class="btn btn-primary" href="#/conversor">${icons.convert}Abrir conversor completo</a>
        </div>
      </article>
    </section>
  `;

  const $ = (s) => root.querySelector(s);
  let chart = null;
  let quote = null;

  function renderQuote(state) {
    quote = state.quote;
    const hero = $('#hero');
    $('#heroCard').setAttribute('aria-busy', state.loading && !quote ? 'true' : 'false');
    if (!quote) {
      if (state.loading) return;
      hero.innerHTML = `<p class="hero-value"><span class="big">—</span></p>${note(`${esc(state.error?.message || 'Cotação indisponível.')} Use o conversor com uma cotação manual.`, 'alert')}
        <div class="actions"><button class="btn btn-secondary btn-sm" id="retry">${icons.refresh}Tentar novamente</button></div>`;
      $('#retry').addEventListener('click', () => loadQuote({ force: true }));
      $('#compare').innerHTML = '';
      $('#tiles').innerHTML = '';
      return;
    }
    const q = quote.ptax;
    const dir = trend(q.changePct);
    hero.innerHTML = `
      <div class="hero-value"><span class="cur">R$</span><span class="big num">${num(q.sell, 4)}</span>
        ${q.changePct ? chipTrend(q.changePct, dir, `${pct(q.changePct)} vs ${date(q.previous.date).slice(0, 5)}`) : ''}</div>
      <div class="hero-meta">
        <span>Cotação de <strong>${date(q.date)}</strong>${q.isToday ? '' : ' <span class="chip neutral">último dia útil</span>'}</span>
        <span>Divulgada em ${dateTime(q.quotedAt)}</span>
        <span>Atualizado ${dateTime(q.fetchedAt)}</span>
        ${q.stale ? '<span class="chip warn">dado salvo — BCB indisponível</span>' : ''}
      </div>
      <div class="hero-pair">
        <div class="stat"><div class="label">PTAX compra</div><div class="value num">${rate(q.buy)}</div><div class="sub">o que o mercado paga por US$ 1</div></div>
        <div class="stat"><div class="label">R$ 1,00 vale</div><div class="value num">US$ ${num(D(1).div(q.sell).toFixed(4), 4)}</div><div class="sub">pela PTAX de venda</div></div>
      </div>`;

    const rows = [
      { name: 'PTAX (referência)', desc: 'Taxa oficial do Banco Central — base de contratos', val: q.sell, ref: true },
    ];
    if (quote.market?.available) {
      rows.push({ name: 'Comercial (mercado)', desc: `Cotação de venda ao vivo · ${dateTime(quote.market.updatedAt)}`, val: quote.market.ask });
    }
    for (const e of quote.estimates) {
      rows.push({ name: e.label, desc: `Estimativa: spread ${num(e.spreadPct, 1)}% + IOF ${num(e.iofPct, 1)}%`, val: e.effective, mk: e.markupPct });
    }
    const max = Math.max(...rows.map((r) => Number(r.val)));
    const min = Number(q.sell) * 0.97;
    $('#compare').innerHTML = rows.map((r) => `
      <div class="compare-row ${r.ref ? 'is-ref' : ''}">
        <span class="name">${esc(r.name)}</span>
        <span class="val num">${rate(r.val)}${r.mk ? `<small>+${num(r.mk, 2)}% sobre a PTAX</small>` : ''}</span>
        <span class="desc">${esc(r.desc)}</span>
        <div class="bar-track"><div class="bar-fill" data-w="${((Number(r.val) - min) / (max - min || 1)).toFixed(4)}"></div></div>
      </div>`).join('') + note('A PTAX é uma referência. Bancos, cartões e casas de câmbio aplicam spread e IOF; ajuste os percentuais nos simuladores.');
    root.querySelectorAll('.bar-fill').forEach((b) => { b.style.width = `${Math.max(6, Number(b.dataset.w) * 100)}%`; });

    updateQuick();
  }

  function renderTiles(stats) {
    if (!quote) return;
    const q = quote.ptax;
    const tiles = [
      { label: 'Variação no dia', value: q.changePct ? pct(q.changePct) : '—', cls: trend(q.changePct), sub: q.change ? `${D(q.change).gt(0) ? '+' : ''}${num(q.change, 4)} em R$` : 'sem dia anterior' },
      { label: 'Variação em 30 dias', value: stats ? pct(stats.changePct) : '—', cls: stats ? trend(stats.changePct) : '', sub: stats ? `de ${rate(stats.start.value)} para ${rate(stats.end.value)}` : '' },
      { label: 'Máxima (30 dias)', value: stats ? rate(stats.max.value) : '—', cls: '', sub: stats ? `em ${date(stats.max.date)}` : '' },
      { label: 'Mínima (30 dias)', value: stats ? rate(stats.min.value) : '—', cls: '', sub: stats ? `em ${date(stats.min.date)}` : '' },
    ];
    $('#tiles').innerHTML = tiles.map((t) => `
      <div class="stat card"><div class="label">${t.label}</div><div class="value num ${t.cls}">${t.value}</div><div class="sub">${t.sub}</div></div>`).join('');
  }

  const updateQuick = () => {
    const out = $('#qcResult');
    if (!quote) { out.innerHTML = ''; return; }
    try {
      const amount = $('#qcAmount').value;
      const ref = convert({ amount, rate: quote.ptax.sell, direction: 'USD_BRL' });
      const card = quote.estimates.find((e) => e.id === 'card');
      const eff = convert({ amount, rate: effectiveRate({ referenceRate: quote.ptax.sell, spreadPct: card.spreadPct, iofPct: card.iofPct }).effective, direction: 'USD_BRL' });
      $('#qcAmount').setAttribute('aria-invalid', 'false');
      $('#qcAmount-err').textContent = '';
      out.innerHTML = `
        <div class="line"><span>Pela PTAX <span class="d">(${rate(quote.ptax.sell)})</span></span><strong class="num">${brl(ref.result)}</strong></div>
        <div class="line"><span>No cartão <span class="d">(estimado ${rate(eff.rate)})</span></span><strong class="num">${brl(eff.result)}</strong></div>`;
    } catch (err) {
      $('#qcAmount').setAttribute('aria-invalid', 'true');
      $('#qcAmount-err').textContent = err.message;
      out.innerHTML = '';
    }
  };
  $('#qcAmount').addEventListener('input', debounce(updateQuick, 120));

  const unsub = subscribe(renderQuote);
  renderQuote({ quote: null, loading: true });
  await loadQuote();

  // Gráfico de 30 dias (não bloqueia o painel)
  api.history({ period: '30d' }).then((h) => {
    if (!root.isConnected) return;
    renderTiles(h.stats);
    if (h.stale) $('#chartSub').textContent = 'Dados salvos localmente (BCB indisponível)';
    chart = lineChart($('#miniChart'), h.points.map((p) => ({ date: p.date, value: p.sell })), { label: 'PTAX de venda nos últimos 30 dias' });
  }).catch((err) => {
    if (!root.isConnected) return;
    renderTiles(null);
    $('#miniChart').innerHTML = `<div class="chart-empty">${esc(err.message)}</div>`;
  });

  return () => { unsub(); chart?.destroy(); };
}

