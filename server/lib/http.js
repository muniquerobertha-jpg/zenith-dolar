/**
 * Utilitários HTTP: respostas JSON, leitura de corpo, arquivos estáticos,
 * cabeçalhos de segurança e limitação simples de requisições.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { ValidationError } from '../../shared/validation.js';

export class HttpError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.status = status;
    this.code = code || 'ERROR';
    this.details = details;
  }
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};

export function applySecurityHeaders(res) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
}

export function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

/** Converte qualquer erro em resposta JSON padronizada. */
export function sendError(res, err, logger = console) {
  if (err instanceof ValidationError) {
    return sendJson(res, 400, { error: { code: 'VALIDATION_ERROR', message: err.message, field: err.field } });
  }
  if (err instanceof HttpError) {
    return sendJson(res, err.status, { error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } });
  }
  logger.error?.('[erro interno]', err);
  return sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: 'Erro interno. Tente novamente em instantes.' } });
}

/** Lê corpo JSON com limite de tamanho. */
export async function readJson(req, limitBytes = 32 * 1024) {
  const type = req.headers['content-type'] || '';
  if (!type.includes('application/json')) {
    throw new HttpError(415, 'Envie o corpo em JSON (Content-Type: application/json).', 'UNSUPPORTED_MEDIA_TYPE');
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limitBytes) throw new HttpError(413, 'Requisição muito grande.', 'PAYLOAD_TOO_LARGE');
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error('not object');
    return data;
  } catch {
    throw new HttpError(400, 'JSON inválido.', 'INVALID_JSON');
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * Serve um arquivo de `rootDir` com proteção contra path traversal.
 * Retorna false se não encontrado.
 */
export async function serveStatic(req, res, rootDir, urlPath, { cacheSeconds = 0 } = {}) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath); } catch { return false; }
  if (decoded.includes('\0')) return false;
  const filePath = path.resolve(rootDir, `.${path.posix.normalize(`/${decoded}`)}`);
  if (!filePath.startsWith(path.resolve(rootDir) + path.sep)) return false;
  let info;
  try { info = await stat(filePath); } catch { return false; }
  if (!info.isFile()) return false;
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': cacheSeconds ? `public, max-age=${cacheSeconds}` : 'no-cache',
  });
  if (req.method === 'HEAD') { res.end(); return true; }
  await new Promise((resolve, reject) => {
    createReadStream(filePath).on('error', reject).on('end', resolve).pipe(res);
  });
  return true;
}

/** Limitador de taxa em memória (janela fixa por IP). */
export function createRateLimiter({ windowMs = 60_000, max = 120 } = {}) {
  const hits = new Map();
  return function check(key) {
    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || now - entry.start >= windowMs) {
      entry = { start: now, count: 0 };
      hits.set(key, entry);
      if (hits.size > 10_000) {
        for (const [k, v] of hits) if (now - v.start >= windowMs) hits.delete(k);
      }
    }
    entry.count += 1;
    return entry.count <= max;
  };
}
