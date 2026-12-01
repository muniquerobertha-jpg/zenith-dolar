/** Verifica a sintaxe de todos os arquivos JavaScript do projeto (usado no CI). */
import { readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const dirs = ['server', 'shared', 'public/js', 'scripts', 'tests'];
const files = [];
const walk = (d) => readdirSync(d).forEach((f) => {
  const p = path.join(d, f);
  if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p);
});
dirs.forEach(walk);
for (const f of files) execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
console.log(`Sintaxe OK em ${files.length} arquivos.`);
