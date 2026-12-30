import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runs = [];
for (let i = 1; i <= 5; i += 1) {
  const result = await new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ['--import', './scripts/registerEsmJsOnly.mjs', 'scripts/verifyStoreroomEmulatorAdapters.mjs'],
      { cwd: ROOT, stdio: 'inherit', env: { ...process.env, EMU_FIVE_RUN: String(i) } },
    );
    child.on('exit', (code) => resolve(code || 0));
  });
  runs.push({ i, code: result });
  if (result !== 0) {
    console.error(`Five-run aborted at attempt ${i} with exit ${result}`);
    process.exit(result);
  }
}
console.log('Five consecutive adapter runs:', runs.map((r) => `run${r.i}=${r.code}`).join(' '));
process.exit(0);
