/**
 * Simulador da API PTAX do Banco Central — usado APENAS em testes e no
 * modo demonstração (`npm run dev:demo`). Gera uma série determinística em
 * dias úteis, no mesmo formato JSON da API real (Olinda/OData).
 */
import http from 'node:http';

function hash(str) {
  let h = 2166136261;
  for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967295;
}

function parseBcbDate(s) {
  const [m, d, y] = s.split('-');
  return `${y}-${m}-${d}`;
}

/** Série sintética: passeio aleatório determinístico em torno de 5,40. */
export function syntheticSeries(startISO, endISO) {
  const out = [];
  const origin = Date.UTC(2015, 0, 1);
  const startMs = Date.parse(`${startISO}T00:00:00Z`);
  const endMs = Date.parse(`${endISO}T00:00:00Z`);
  for (let t = startMs; t <= endMs; t += 86400000) {
    const d = new Date(t);
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const iso = d.toISOString().slice(0, 10);
    const n = (t - origin) / 86400000;
    const base = 5.4 + 0.35 * Math.sin(n / 90) + 0.12 * Math.sin(n / 17);
    const noise = (hash(iso) - 0.5) * 0.06;
    const sell = Math.round((base + noise) * 10000) / 10000;
    const buy = Math.round((sell - 0.0006) * 10000) / 10000;
    out.push({ cotacaoCompra: buy, cotacaoVenda: sell, dataHoraCotacao: `${iso} 13:09:28.512` });
  }
  return out;
}

/** Interpreta a URL OData e devolve o corpo JSON correspondente. */
export function respondTo(urlString) {
  const url = new URL(urlString, 'http://fake');
  const ini = /@dataInicial='(\d{2}-\d{2}-\d{4})'/.exec(decodeURIComponent(url.search));
  const fim = /@dataFinalCotacao='(\d{2}-\d{2}-\d{4})'/.exec(decodeURIComponent(url.search));
  if (!ini || !fim) return { status: 400, body: { error: 'parâmetros ausentes' } };
  return {
    status: 200,
    body: { '@odata.context': 'https://was-p.bcnet.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata$metadata#_CotacaoDolarPeriodo', value: syntheticSeries(parseBcbDate(ini[1]), parseBcbDate(fim[1])) },
  };
}

/**
 * `fetch` falso para testes.
 * @param {{fail?:boolean|(()=>boolean), status?:number, calls?:string[]}} opts
 */
export function createFakeFetch(opts = {}) {
  const calls = opts.calls || [];
  const fn = async (url) => {
    calls.push(String(url));
    const failing = typeof opts.fail === 'function' ? opts.fail() : opts.fail;
    if (failing) throw new TypeError('fetch failed');
    if (String(url).includes('awesomeapi')) {
      return jsonResponse(200, { USDBRL: { bid: '5.4012', ask: '5.4031', high: '5.43', low: '5.38', pctChange: '-0.21', timestamp: '1796000000' } });
    }
    if (opts.status && opts.status !== 200) return jsonResponse(opts.status, { error: 'x' });
    const { status, body } = respondTo(String(url));
    return jsonResponse(status, body);
  };
  fn.calls = calls;
  return fn;
}

function jsonResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/** Servidor HTTP que imita o BCB (modo demonstração). */
export function startFakeBcbServer(port = 0) {
  const server = http.createServer((req, res) => {
    const { status, body } = respondTo(req.url);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}
