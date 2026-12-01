/**
 * Configuração via variáveis de ambiente (com leitura opcional de `.env`).
 * Nenhuma chave secreta é necessária: as fontes de cotação são públicas.
 */
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Carrega `.env` simples (CHAVE=valor) sem sobrescrever variáveis já definidas. */
export function loadDotEnv(file = path.join(ROOT_DIR, '.env')) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
    if (process.env[m[1]] === undefined) process.env[m[1]] = value;
  }
}

const bool = (v, def) => (v === undefined ? def : !/^(0|false|no|off)$/i.test(v));
const int = (v, def) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? def : Number(v));

export function getConfig(env = process.env) {
  return {
    port: int(env.PORT, 3000),
    host: env.HOST || '0.0.0.0',
    databasePath: env.DATABASE_PATH || path.join(ROOT_DIR, 'data', 'zenith.db'),
    ptaxBaseUrl: (env.PTAX_BASE_URL || 'https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata').replace(/\/$/, ''),
    marketQuoteEnabled: bool(env.MARKET_QUOTE_ENABLED, true),
    marketQuoteUrl: env.MARKET_QUOTE_URL || 'https://economia.awesomeapi.com.br/json/last/USD-BRL',
    httpTimeoutMs: int(env.HTTP_TIMEOUT_MS, 8000),
    quoteCacheSeconds: int(env.QUOTE_CACHE_SECONDS, 300),
    rateLimitPerMinute: int(env.RATE_LIMIT_PER_MINUTE, 120),
    timezone: env.APP_TIMEZONE || 'America/Sao_Paulo',
    demoMode: false,
  };
}
