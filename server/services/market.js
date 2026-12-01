/**
 * Cotação comercial de mercado (opcional), via AwesomeAPI — pública e gratuita.
 *
 * Serve para mostrar ao usuário que a cotação comercial "ao vivo" difere da
 * PTAX (referência diária). Se a fonte falhar, a aplicação continua
 * funcionando normalmente apenas com a PTAX.
 */
import { D } from '../../shared/decimal.js';

export function createMarketService({ url, enabled = true, fetchImpl = globalThis.fetch, timeoutMs = 6000, cacheSeconds = 60, now = () => new Date(), logger = console }) {
  let memo = null;

  async function getQuote() {
    if (!enabled) return { available: false, reason: 'Cotação comercial desativada na configuração.' };
    if (memo && now().getTime() - memo.at < cacheSeconds * 1000) return memo.value;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let value;
    try {
      const res = await fetchImpl(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const body = await res.json();
      const q = body && (body.USDBRL || body['USD-BRL']);
      const bid = Number(q?.bid);
      const ask = Number(q?.ask);
      if (!(bid > 0) || !(ask > 0)) throw new Error('formato inesperado');
      const ts = Number(q.timestamp);
      value = {
        available: true,
        source: 'AwesomeAPI — dólar comercial',
        type: 'commercial',
        bid: D(bid).round(4).toFixed(4),
        ask: D(ask).round(4).toFixed(4),
        high: q.high ? D(Number(q.high)).round(4).toFixed(4) : null,
        low: q.low ? D(Number(q.low)).round(4).toFixed(4) : null,
        pctChange: q.pctChange != null && q.pctChange !== '' ? D(Number(q.pctChange)).round(2).toFixed(2) : null,
        updatedAt: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : (q.create_date || null),
      };
    } catch (err) {
      logger.warn?.(`[mercado] cotação comercial indisponível: ${err.name === 'AbortError' ? 'tempo esgotado' : err.message}`);
      value = { available: false, reason: 'Cotação comercial indisponível no momento.' };
    } finally {
      clearTimeout(timer);
    }
    memo = { at: now().getTime(), value };
    return value;
  }

  return { getQuote };
}
