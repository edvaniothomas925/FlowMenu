import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tsxCli = require.resolve('tsx/cli');
const testFiles = process.argv.slice(2);

if (testFiles.length === 0) {
  console.error('Indique pelo menos um ficheiro de teste.');
  process.exit(2);
}

const result = spawnSync(
  process.execPath,
  [tsxCli, '--test', ...testFiles],
  {
    cwd: process.cwd(),
    env: { ...process.env, NODE_ENV: 'test' },
    stdio: 'inherit',
  },
);

if (result.error) {
  console.error('Não foi possível iniciar o executor de testes:', result.error.message);
  process.exitCode = 1;
} else {
  process.exitCode = result.status ?? 1;
}
