/**
 * Monta a aplicação HTTP (API + arquivos estáticos).
 * Recebe as dependências por injeção para facilitar os testes.
 */
import http from 'node:http';
import path from 'node:path';
import { ROOT_DIR } from './config.js';
import { applySecurityHeaders, createRateLimiter, sendError, sendJson, serveStatic } from './lib/http.js';
import { createApiRoutes } from './routes/api.js';
import { openDatabase, createRatesRepo, createConversionsRepo } from './db/database.js';
import { createPtaxService } from './services/ptax.js';
import { createMarketService } from './services/market.js';

const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const SHARED_DIR = path.join(ROOT_DIR, 'shared');

export function buildServices(config, { fetchImpl = globalThis.fetch, now, logger = console } = {}) {
  const db = openDatabase(config.databasePath);
  const ratesRepo = createRatesRepo(db);
  const conversions = createConversionsRepo(db);
  const ptax = createPtaxService({
    baseUrl: config.ptaxBaseUrl, ratesRepo, fetchImpl, timeoutMs: config.httpTimeoutMs,
    cacheSeconds: config.quoteCacheSeconds, timezone: config.timezone, now, logger,
  });
  const market = createMarketService({
    url: config.marketQuoteUrl, enabled: config.marketQuoteEnabled, fetchImpl, timeoutMs: config.httpTimeoutMs, now, logger,
  });
  return { db, ratesRepo, conversions, ptax, market };
}

export function createServer(config, deps = {}) {
  const logger = deps.logger || console;
  const services = deps.services || buildServices(config, deps);
  const api = createApiRoutes({ ...services, config, now: deps.now });
  const limiter = createRateLimiter({ max: config.rateLimitPerMinute });

  const server = http.createServer(async (req, res) => {
    applySecurityHeaders(res);
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      return sendJson(res, 400, { error: { code: 'BAD_REQUEST', message: 'URL inválida.' } });
    }
    try {
      if (url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET') {
          const ip = req.socket.remoteAddress || 'local';
          if (!limiter(ip)) {
            return sendJson(res, 429, { error: { code: 'RATE_LIMITED', message: 'Muitas requisições. Aguarde um minuto.' } });
          }
        }
        return await api(req, res, url);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Método não permitido.' } });
      }
      if (url.pathname.startsWith('/shared/')) {
        if (await serveStatic(req, res, SHARED_DIR, url.pathname.slice('/shared/'.length))) return;
      } else {
        const p = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
        if (await serveStatic(req, res, PUBLIC_DIR, p, { cacheSeconds: p.startsWith('assets/') ? 86400 : 0 })) return;
        // Rotas do app (SPA) sem extensão caem no index.html
        if (!path.extname(url.pathname) && await serveStatic(req, res, PUBLIC_DIR, 'index.html')) return;
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Não encontrado');
    } catch (err) {
      if (!res.headersSent) sendError(res, err, logger);
      else res.end();
    }
  });

  server.on('close', () => { try { services.db?.close(); } catch { /* já fechado */ } });
  return { server, services };
}
