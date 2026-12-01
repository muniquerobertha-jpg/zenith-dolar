/**
 * Modo demonstração: sobe um simulador da API do Banco Central e a aplicação
 * apontando para ele. Útil para desenvolver sem internet.
 * Os dados são SIMULADOS e a interface exibe um aviso claro disso.
 */
import path from 'node:path';
import { startFakeBcbServer } from '../tests/helpers/fake-bcb.js';
import { getConfig, ROOT_DIR } from '../server/config.js';
import { createServer } from '../server/app.js';

const fake = await startFakeBcbServer();
const { port: fakePort } = fake.address();
const config = {
  ...getConfig(),
  ptaxBaseUrl: `http://127.0.0.1:${fakePort}/odata`,
  marketQuoteEnabled: false,
  databasePath: path.join(ROOT_DIR, 'data', 'demo.db'),
  demoMode: true,
};
const { server } = createServer(config);
server.listen(config.port, config.host, () => {
  console.log(`\n  ZENITH DÓLAR (MODO DEMONSTRAÇÃO — dados simulados) em http://localhost:${config.port}\n`);
});
process.on('SIGINT', () => { server.close(); fake.close(); process.exit(0); });
