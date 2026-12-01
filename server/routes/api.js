/**
 * Rotas da API REST (/api/*).
 */
import {
  convert, effectiveRate, compareScenarios, simulatePurchase, planTravel, compareQuotes, analyzeSeries,
  DEFAULTS, PURCHASE_PRESETS, DIRECTIONS,
} from '../../shared/calculators.js';
import { parseDateRange, parseRate, ValidationError } from '../../shared/validation.js';
import { HttpError, readJson, sendJson } from '../lib/http.js';
import { periodRange, todayISO, PERIODS } from '../lib/dates.js';

const RATE_SOURCES = ['ptax', 'manual', 'market', 'estimate'];

export function createApiRoutes({ ptax, market, conversions, config, now = () => new Date(), version = '1.0.0' }) {
  const today = () => todayISO(config.timezone, now());

  async function quote() {
    const [p, m] = await Promise.allSettled([ptax.getLatest(), market.getQuote()]);
    if (p.status === 'rejected') throw p.reason;
    const ref = p.value;
    const estimates = PURCHASE_PRESETS.map((preset) => ({
      id: preset.id,
      label: preset.label,
      spreadPct: preset.spreadPct,
      iofPct: preset.iofPct,
      ...effectiveRate({ referenceRate: ref.sell, spreadPct: preset.spreadPct, iofPct: preset.iofPct }),
    }));
    return {
      demo: Boolean(config.demoMode),
      ptax: config.demoMode ? { ...ref, source: 'SIMULADO — modo demonstração (não é a PTAX real)' } : ref,
      market: m.status === 'fulfilled' ? m.value : { available: false, reason: 'Cotação comercial indisponível no momento.' },
      estimates,
      defaults: DEFAULTS,
      notes: {
        reference: 'A PTAX é a taxa de referência do Banco Central, calculada a partir de operações entre instituições financeiras. Ela é divulgada em dias úteis.',
        effective: 'A cotação praticada com você inclui o spread da instituição e o IOF. Os valores estimados usam percentuais médios e podem ser ajustados.',
      },
    };
  }

  async function history(url) {
    const t = today();
    const period = url.searchParams.get('period');
    let range;
    if (period) {
      range = periodRange(period, t);
      if (!range) throw new ValidationError(`Período inválido. Use: ${Object.keys(PERIODS).join(', ')}.`, 'period');
    } else {
      range = parseDateRange(url.searchParams.get('start'), url.searchParams.get('end'), t);
      if (range.end > t) range.end = t;
    }
    const data = await ptax.getHistory(range.start, range.end);
    return { ...data, demo: Boolean(config.demoMode), stats: analyzeSeries(data.points) };
  }

  async function saveConversion(body) {
    const direction = body.direction;
    const rateSource = RATE_SOURCES.includes(body.rateSource) ? body.rateSource : null;
    if (!rateSource) throw new ValidationError('Origem da cotação inválida.', 'rateSource');
    let rate = body.rate;
    let rateDate = body.rateDate ?? null;
    if (rateSource === 'ptax') {
      // O servidor usa a PTAX oficial — não confia na cotação enviada pelo navegador
      const latest = await ptax.getLatest();
      rate = latest.sell;
      rateDate = latest.date;
    } else {
      parseRate(rate);
      if (rateDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(rateDate))) rateDate = null;
    }
    const result = convert({ amount: body.amount, rate, direction });
    const note = body.note ? String(body.note).slice(0, 120) : null;
    return conversions.create({
      createdAt: now().toISOString(), direction, amount: result.amount, result: result.result,
      rate: result.rate, rateSource, rateDate, note,
    });
  }

  /** Despacha a requisição. Retorna true se tratou. */
  return async function handle(req, res, url) {
    const { pathname } = url;
    const method = req.method;
    const route = `${method} ${pathname}`;

    if (route === 'GET /api/health') {
      return sendJson(res, 200, { status: 'ok', app: 'ZENITH DÓLAR', version, time: now().toISOString() });
    }
    if (route === 'GET /api/quote') return sendJson(res, 200, await quote());
    if (route === 'GET /api/history') return sendJson(res, 200, await history(url));
    if (route === 'GET /api/config') {
      return sendJson(res, 200, { demo: Boolean(config.demoMode), defaults: DEFAULTS, presets: PURCHASE_PRESETS, periods: Object.keys(PERIODS), directions: Object.values(DIRECTIONS), today: today() });
    }

    if (route === 'POST /api/convert') return sendJson(res, 200, convert(await readJson(req)));
    if (route === 'POST /api/effective-rate') return sendJson(res, 200, effectiveRate(await readJson(req)));
    if (route === 'POST /api/simulate/purchase') {
      const body = await readJson(req);
      if (Array.isArray(body.scenarios)) return sendJson(res, 200, { scenarios: compareScenarios(body) });
      return sendJson(res, 200, simulatePurchase(body));
    }
    if (route === 'POST /api/simulate/travel') return sendJson(res, 200, planTravel(await readJson(req)));
    if (route === 'POST /api/simulate/quotes') return sendJson(res, 200, compareQuotes(await readJson(req)));

    if (route === 'GET /api/conversions') {
      const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '50', 10) || 50, 1), 200);
      const offset = Math.max(parseInt(url.searchParams.get('offset') || '0', 10) || 0, 0);
      return sendJson(res, 200, { items: conversions.list(limit, offset), total: conversions.count(), limit, offset });
    }
    if (route === 'POST /api/conversions') return sendJson(res, 201, await saveConversion(await readJson(req)));
    if (route === 'DELETE /api/conversions') return sendJson(res, 200, { deleted: conversions.deleteAll() });
    const m = /^\/api\/conversions\/(\d+)$/.exec(pathname);
    if (m && method === 'DELETE') {
      if (!conversions.delete(Number(m[1]))) throw new HttpError(404, 'Registro não encontrado.', 'NOT_FOUND');
      res.writeHead(204).end();
      return true;
    }

    throw new HttpError(404, 'Rota não encontrada.', 'NOT_FOUND');
  };
}
