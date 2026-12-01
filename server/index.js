/**
 * Ponto de entrada: `npm start`
 */
import { getConfig, loadDotEnv } from './config.js';
import { createServer } from './app.js';

loadDotEnv();
const config = getConfig();
const { server } = createServer(config);

server.listen(config.port, config.host, () => {
  const shown = config.host === '0.0.0.0' ? 'localhost' : config.host;
  console.log(`\n  ZENITH DÓLAR rodando em http://${shown}:${config.port}\n`);
});

function shutdown(signal) {
  console.log(`\n  Recebido ${signal}, encerrando...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
