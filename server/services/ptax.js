/**
 * Serviço de cotação PTAX do Banco Central do Brasil (API pública Olinda/OData).
 *
 * A PTAX é a taxa de REFERÊNCIA calculada pelo BCB a partir das operações do
 * mercado interbancário. Não é o valor que bancos, cartões e casas de câmbio
 * cobram do cliente — esse inclui spread e IOF.
 *
 * Estratégia de resiliência:
 *  1. cache em memória (TTL curto) para não sobrecarregar o BCB;
 *  2. toda cotação obtida é gravada no SQLite;
 *  3. se o BCB falhar, devolvemos o último dado gravado marcado como `stale`;
 *  4. sem dado algum, erro 503 com mensagem clara (o usuário pode usar cotação manual).
 */
import { D } from '../../shared/decimal.js';
import { HttpError } from '../lib/http.js';
import { addDays, toBcbDate, todayISO } from '../lib/dates.js';

const SOURCE = 'Banco Central do Brasil — PTAX';

export function createPtaxService({ baseUrl, ratesRepo, fetchImpl = globalThis.fetch, timeoutMs = 8000, cacheSeconds = 300, timezone = 'America/Sao_Paulo', now = () => new Date(), logger = console }) {
  const memory = new Map();

  async function fetchRange(start, end) {
    const url = `${baseUrl}/CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)`
      + `?@dataInicial='${toBcbDate(start)}'&@dataFinalCotacao='${toBcbDate(end)}'`
      + '&$format=json&$top=10000&$select=cotacaoCompra,cotacaoVenda,dataHoraCotacao';
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    } catch (err) {
      throw new Error(err.name === 'AbortError' ? 'Tempo de resposta do Banco Central esgotado.' : 'Não foi possível conectar ao Banco Central.');
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new Error(`Banco Central respondeu com status ${res.status}.`);
    let body;
    try { body = await res.json(); } catch { throw new Error('Resposta inválida do Banco Central.'); }
    if (!body || !Array.isArray(body.value)) throw new Error('Formato inesperado na resposta do Banco Central.');
    const fetchedAt = now().toISOString();
    const byDate = new Map();
    for (const item of body.value) {
      const quotedAt = String(item.dataHoraCotacao || '');
      const date = quotedAt.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const buy = Number(item.cotacaoCompra);
      const sell = Number(item.cotacaoVenda);
      if (!(buy > 0) || !(sell > 0)) continue;
      // Caso venham vários boletins no mesmo dia, mantém o mais recente (fechamento)
      const prev = byDate.get(date);
      if (!prev || quotedAt > prev.quotedAt) {
        byDate.set(date, { date, buy: D(buy).round(4).toFixed(4), sell: D(sell).round(4).toFixed(4), quotedAt, fetchedAt });
      }
    }
    const rows = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    if (rows.length) ratesRepo.upsertMany(rows);
    return rows;
  }

  function cached(key) {
    const hit = memory.get(key);
    if (hit && now().getTime() - hit.at < cacheSeconds * 1000) return hit.value;
    return null;
  }
  function remember(key, value) {
    memory.set(key, { at: now().getTime(), value });
    if (memory.size > 200) memory.delete(memory.keys().next().value);
  }

  /** Cotação PTAX mais recente disponível. */
  async function getLatest() {
    const hit = cached('latest');
    if (hit) return hit;
    const today = todayISO(timezone, now());
    try {
      // 10 dias cobre fins de semana e feriados prolongados
      const rows = await fetchRange(addDays(today, -10), today);
      if (!rows.length) throw new Error('O Banco Central não retornou cotações para os últimos dias.');
      const latest = rows[rows.length - 1];
      const previous = rows.length > 1 ? rows[rows.length - 2] : null;
      const value = decorate(latest, previous, { stale: false, today });
      remember('latest', value);
      return value;
    } catch (err) {
      logger.warn?.(`[ptax] falha ao consultar o BCB: ${err.message}`);
      const latest = ratesRepo.latest();
      if (!latest) {
        throw new HttpError(503, `${err.message} Não há cotação salva localmente. Use uma cotação manual.`, 'PTAX_UNAVAILABLE');
      }
      const prevRows = ratesRepo.range(addDays(latest.date, -10), addDays(latest.date, -1));
      return decorate(latest, prevRows[prevRows.length - 1] || null, {
        stale: true, today, warning: `${err.message} Exibindo a última cotação salva (${latest.date}).`,
      });
    }
  }

  /** Série histórica entre duas datas (inclusive). */
  async function getHistory(start, end) {
    const key = `h:${start}:${end}`;
    const hit = cached(key);
    if (hit) return hit;
    try {
      const points = await fetchRange(start, end);
      const value = { start, end, points, source: SOURCE, stale: false };
      remember(key, value);
      return value;
    } catch (err) {
      logger.warn?.(`[ptax] falha no histórico: ${err.message}`);
      const points = ratesRepo.range(start, end);
      if (!points.length) {
        throw new HttpError(503, `${err.message} Não há histórico salvo para este período.`, 'PTAX_UNAVAILABLE');
      }
      return { start, end, points, source: SOURCE, stale: true, warning: `${err.message} Exibindo dados salvos localmente, que podem estar incompletos.` };
    }
  }

  function decorate(row, previous, { stale, today, warning }) {
    const change = previous ? D(row.sell).sub(previous.sell) : null;
    return {
      source: SOURCE,
      type: 'reference',
      date: row.date,
      buy: row.buy,
      sell: row.sell,
      quotedAt: row.quotedAt,
      fetchedAt: row.fetchedAt,
      isToday: row.date === today,
      previous: previous ? { date: previous.date, sell: previous.sell } : null,
      change: change ? change.round(4).toFixed(4) : null,
      changePct: change ? change.div(previous.sell).mul(100).round(2).toFixed(2) : null,
      stale,
      ...(warning ? { warning } : {}),
    };
  }

  return { getLatest, getHistory, fetchRange };
}
