/** Datas no fuso do Brasil, em formato ISO (AAAA-MM-DD). */

export function todayISO(timezone = 'America/Sao_Paulo', now = new Date()) {
  // en-CA formata como AAAA-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** AAAA-MM-DD → MM-DD-AAAA (formato exigido pela API OData do BCB). */
export function toBcbDate(iso) {
  const [y, m, d] = iso.split('-');
  return `${m}-${d}-${y}`;
}

/** Períodos rápidos do gráfico. */
export const PERIODS = Object.freeze({ '7d': 7, '30d': 30, '90d': 90, '6m': 182, '1y': 365, '5y': 1826 });

export function periodRange(period, today) {
  const days = PERIODS[period];
  if (!days) return null;
  return { start: addDays(today, -days), end: today };
}
