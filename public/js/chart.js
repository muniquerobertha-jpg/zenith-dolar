/**
 * Gráfico de linha em SVG, responsivo, com área em gradiente, máxima/mínima,
 * média e tooltip interativo (mouse, toque e teclado). Sem bibliotecas.
 */
import { num, dateShort, monthYear, date as fmtDate, weekday } from './format.js';

const NS = 'http://www.w3.org/2000/svg';
let uid = 0;

function niceTicks(min, max, count = 5) {
  if (min === max) { min -= 0.05; max += 0.05; }
  const span = max - min;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toFixed(6)));
  return { ticks, lo, hi, step };
}

function el(name, attrs = {}, parent) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

/**
 * @param {HTMLElement} container
 * @param {Array<{date:string,value:string}>} points
 * @param {{compact?:boolean, showMarkers?:boolean, average?:string, label?:string}} opts
 */
export function lineChart(container, points, opts = {}) {
  const { compact = false, showMarkers = !compact, average, label = 'Evolução da cotação' } = opts;
  container.innerHTML = '';
  if (!points || points.length < 2) {
    container.innerHTML = '<div class="chart-empty">Dados insuficientes para o gráfico neste período.</div>';
    return { destroy() {} };
  }
  const id = `cg${++uid}`;
  const values = points.map((p) => Number(p.value));
  const minV = Math.min(...values);
  const maxV = Math.max(...values);
  const iMax = values.indexOf(maxV);
  const iMin = values.indexOf(minV);
  const spanDays = (Date.parse(points.at(-1).date) - Date.parse(points[0].date)) / 86400000;

  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;

  let svg;
  let geometry;

  function draw() {
    const width = Math.max(container.clientWidth, 260);
    const height = container.clientHeight || (compact ? 180 : 340);
    const pad = compact ? { t: 10, r: 8, b: 22, l: 8 } : { t: 22, r: 16, b: 30, l: 56 };
    const { ticks, lo, hi } = niceTicks(minV, maxV, compact ? 3 : 5);
    const yMin = compact ? minV - (maxV - minV) * 0.15 : lo;
    const yMax = compact ? maxV + (maxV - minV) * 0.15 : hi;
    const iw = width - pad.l - pad.r;
    const ih = height - pad.t - pad.b;
    const x = (i) => pad.l + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
    const y = (v) => pad.t + ih - ((v - yMin) / (yMax - yMin || 1)) * ih;
    geometry = { x, y, pad, iw, ih, width, height };

    svg?.remove();
    svg = el('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': label, tabindex: '0' });
    const defs = el('defs', {}, svg);
    const grad = el('linearGradient', { id: `${id}-fill`, x1: '0', y1: '0', x2: '0', y2: '1' }, defs);
    el('stop', { offset: '0%', 'stop-color': 'var(--chart-line)', 'stop-opacity': '0.28' }, grad);
    el('stop', { offset: '100%', 'stop-color': 'var(--chart-line)', 'stop-opacity': '0' }, grad);

    if (!compact) {
      const g = el('g', { class: 'grid' }, svg);
      const ax = el('g', { class: 'axis' }, svg);
      for (const t of ticks) {
        const yy = y(t);
        el('line', { x1: pad.l, x2: width - pad.r, y1: yy, y2: yy }, g);
        const tx = el('text', { x: pad.l - 10, y: yy + 4, 'text-anchor': 'end' }, ax);
        tx.textContent = num(String(t), maxV - minV < 0.5 ? 2 : 2);
      }
      const nLabels = Math.min(6, Math.max(2, Math.floor(iw / 110)));
      for (let k = 0; k < nLabels; k++) {
        const i = Math.round((k / (nLabels - 1)) * (points.length - 1));
        const tx = el('text', { x: x(i), y: height - 8, 'text-anchor': k === 0 ? 'start' : k === nLabels - 1 ? 'end' : 'middle' }, ax);
        tx.textContent = spanDays > 400 ? monthYear(points[i].date) : dateShort(points[i].date, spanDays > 200);
      }
    }

    const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(values[i]).toFixed(1)}`).join(' ');
    el('path', { d: `${path} L${x(points.length - 1).toFixed(1)},${pad.t + ih} L${x(0).toFixed(1)},${pad.t + ih} Z`, fill: `url(#${id}-fill)` }, svg);
    if (average && !compact) {
      const ay = y(Number(average));
      el('line', { class: 'avg', x1: pad.l, x2: width - pad.r, y1: ay, y2: ay }, svg);
    }
    el('path', { class: 'line', d: path }, svg);

    if (showMarkers) {
      for (const [i, cls, txt] of [[iMax, 'marker-max', 'máx'], [iMin, 'marker-min', 'mín']]) {
        el('circle', { class: `marker-ring`, cx: x(i), cy: y(values[i]), r: 6, stroke: cls === 'marker-max' ? 'var(--up)' : 'var(--down)' }, svg);
        el('circle', { class: cls, cx: x(i), cy: y(values[i]), r: 2.5 }, svg);
        const above = cls === 'marker-max';
        const lx = Math.min(Math.max(x(i), pad.l + 30), width - pad.r - 30);
        const t = el('text', { class: `marker-label ${above ? 'up' : 'down'}`, x: lx, y: y(values[i]) + (above ? -12 : 20), 'text-anchor': 'middle', fill: above ? 'var(--up)' : 'var(--down)' }, svg);
        t.textContent = `${txt} ${num(points[i].value, 4)}`;
      }
    }

    const cross = el('line', { class: 'cross', y1: pad.t, y2: pad.t + ih, visibility: 'hidden' }, svg);
    const dot = el('circle', { class: 'hover-dot', r: 5, visibility: 'hidden' }, svg);
    const hit = el('rect', { x: pad.l, y: 0, width: iw, height, fill: 'transparent' }, svg);
    geometry.cross = cross;
    geometry.dot = dot;

    hit.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * width;
      show(Math.round(((px - pad.l) / iw) * (points.length - 1)));
    });
    hit.addEventListener('pointerleave', hide);
    svg.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const cur = geometry.active ?? points.length - 1;
      show(cur + (e.key === 'ArrowRight' ? 1 : -1));
    });
    svg.addEventListener('blur', hide);
    container.prepend(svg);
  }

  function show(i) {
    i = Math.max(0, Math.min(points.length - 1, i));
    geometry.active = i;
    const { x, y, cross, dot, width } = geometry;
    const cx = x(i); const cy = y(values[i]);
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', cx); dot.setAttribute('cy', cy); dot.setAttribute('visibility', 'visible');
    const prev = i > 0 ? values[i - 1] : null;
    const ch = prev ? ((values[i] - prev) / prev) * 100 : null;
    const chTxt = ch === null ? '' : `<span class="${ch > 0 ? 'up' : ch < 0 ? 'down' : 'muted'}">${ch > 0 ? '+' : ''}${ch.toFixed(2).replace('.', ',')}% no dia</span>`;
    tip.innerHTML = `<span class="muted">${weekday(points[i].date)}, ${fmtDate(points[i].date)}</span><strong>R$ ${num(points[i].value, 4)}</strong>${chTxt}`;
    const scale = container.clientWidth / width;
    tip.style.left = `${Math.min(Math.max(cx * scale, 70), container.clientWidth - 70)}px`;
    tip.style.top = `${cy * (container.clientHeight / geometry.height)}px`;
    tip.hidden = false;
  }
  function hide() {
    if (!geometry) return;
    geometry.cross.setAttribute('visibility', 'hidden');
    geometry.dot.setAttribute('visibility', 'hidden');
    tip.hidden = true;
    geometry.active = null;
  }

  container.appendChild(tip);
  draw();
  let raf;
  const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); });
  ro.observe(container);
  return { destroy() { ro.disconnect(); container.innerHTML = ''; } };
}
