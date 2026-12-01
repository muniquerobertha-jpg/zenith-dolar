/**
 * ZENITH DÓLAR — aplicação de página única (SPA) com rotas por hash.
 */
import { icons } from './icons.js';
import { loadQuote, subscribe, getState } from './store.js';
import { rate, pct, trend, date, esc } from './format.js';
import { storage } from './ui.js';
import dashboard from './views/dashboard.js';
import converter from './views/converter.js';
import historyView from './views/history.js';
import purchase from './views/purchase.js';
import travel from './views/travel.js';
import records from './views/records.js';

const ROUTES = [
  { path: 'painel', label: 'Painel', short: 'Painel', icon: 'dashboard', view: dashboard, subtitle: 'Cotação de referência, valores praticados e tendência recente' },
  { path: 'conversor', label: 'Conversor', short: 'Converter', icon: 'convert', view: converter, subtitle: 'Converta entre dólar e real com a PTAX ou uma cotação sua' },
  { path: 'historico', label: 'Histórico e gráficos', short: 'Histórico', icon: 'chart', view: historyView, subtitle: 'Evolução da PTAX, variações, altas e baixas' },
  { path: 'compras', label: 'Compras internacionais', short: 'Compras', icon: 'cart', view: purchase, subtitle: 'Custo total em reais com spread, IOF e taxas' },
  { path: 'viagem', label: 'Calculadora de viagem', short: 'Viagem', icon: 'plane', view: travel, subtitle: 'Orçamento em dólar, formas de pagamento e casas de câmbio' },
  { path: 'registros', label: 'Histórico de conversões', short: 'Registros', icon: 'list', view: records, subtitle: 'Cálculos que você salvou' },
];

const main = document.getElementById('main');
let current = null;

function navLinks(compact) {
  return ROUTES.map((r) => `<a href="#/${r.path}" data-path="${r.path}">${icons[r.icon]}<span>${compact ? r.short : r.label}</span></a>`).join('');
}

function routeFromHash() {
  const p = location.hash.replace(/^#\/?/, '').split('?')[0];
  return ROUTES.find((r) => r.path === p) || ROUTES[0];
}

async function render() {
  const route = routeFromHash();
  if (current?.cleanup) { try { current.cleanup(); } catch { /* ignora */ } }
  document.querySelectorAll('[data-path]').forEach((a) => {
    if (a.dataset.path === route.path) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  document.getElementById('pageTitle').textContent = route.label;
  document.getElementById('pageSubtitle').textContent = route.subtitle;
  document.title = `${route.label} · ZENITH DÓLAR`;
  main.innerHTML = '';
  main.classList.remove('fade-in');
  void main.offsetWidth;
  main.classList.add('fade-in');
  const cleanup = await route.view(main, { navigate: (p) => { location.hash = `#/${p}`; } });
  current = { route, cleanup };
  if (document.activeElement && document.activeElement !== document.body && !main.contains(document.activeElement)) {
    main.focus({ preventScroll: true });
  }
  window.scrollTo({ top: 0 });
}

function renderTicker(state) {
  const box = document.getElementById('ticker');
  const banner = document.getElementById('banner');
  const q = state.quote?.ptax;
  if (state.loading && !q) {
    box.innerHTML = '<span class="dot"></span><span class="muted">Consultando o Banco Central…</span>';
    return;
  }
  if (!q) {
    box.innerHTML = '<span class="dot err"></span><span>PTAX indisponível</span>';
    banner.className = 'banner warn';
    banner.innerHTML = `${icons.alert}<span>${esc(state.error?.message || 'Não foi possível obter a cotação.')} Você ainda pode usar todas as ferramentas com uma cotação manual.</span>`;
    banner.hidden = false;
    return;
  }
  const dir = trend(q.changePct);
  box.innerHTML = `<span class="dot ${q.stale ? 'stale' : ''}"></span><span class="muted">PTAX ${date(q.date)}</span><strong class="num">${rate(q.sell)}</strong>${q.changePct ? `<span class="num ${dir}">${pct(q.changePct)}</span>` : ''}`;
  const messages = [];
  if (state.quote.demo) messages.push(['info', 'MODO DEMONSTRAÇÃO: as cotações exibidas são simuladas e não correspondem à PTAX real.']);
  if (q.stale) messages.push(['warn', esc(q.warning || 'Exibindo a última cotação salva.')]);
  if (messages.length) {
    banner.className = `banner ${messages[0][0]}`;
    banner.innerHTML = `${icons[messages[0][0] === 'warn' ? 'alert' : 'info']}<span>${messages.map((m) => m[1]).join(' ')}</span>`;
    banner.hidden = false;
  } else {
    banner.hidden = true;
  }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const icon = theme === 'dark' ? icons.sun : icons.moon;
  document.querySelector('#themeToggle .theme-icon').innerHTML = icon;
  document.querySelector('#themeToggle .theme-label').textContent = theme === 'dark' ? 'Tema claro' : 'Tema escuro';
  document.getElementById('themeToggleMobile').innerHTML = icon;
  document.querySelector('meta[name="theme-color"]').setAttribute('content', theme === 'dark' ? '#070B16' : '#F4F6FB');
}

function initTheme() {
  const saved = storage.get('theme');
  const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)').matches;
  applyTheme(saved || (prefersLight ? 'light' : 'dark'));
  const toggle = () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    storage.set('theme', next);
    applyTheme(next);
    window.dispatchEvent(new Event('resize'));
  };
  document.getElementById('themeToggle').addEventListener('click', toggle);
  document.getElementById('themeToggleMobile').addEventListener('click', toggle);
}

document.getElementById('nav').innerHTML = navLinks(false);
document.getElementById('bottomNav').innerHTML = navLinks(true);
initTheme();
subscribe(renderTicker);
renderTicker(getState());
loadQuote();
// Atualiza a cotação a cada 5 minutos enquanto a aba estiver aberta
setInterval(() => { if (!document.hidden) loadQuote({ force: true }); }, 5 * 60_000);
window.addEventListener('hashchange', render);
if (!location.hash) window.history.replaceState(null, '', '#/painel');
render();
