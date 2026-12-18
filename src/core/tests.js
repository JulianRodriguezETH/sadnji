// Guesses the command that runs a project's tests, so nobody has to look it up.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export async function testCommand(root) {
  const read = (f) => readFile(path.join(root, f), 'utf8').catch(() => ''); const has = (f) => existsSync(path.join(root, f));
  let s; try { s = JSON.parse(await read('package.json')).scripts?.test; } catch { /* not a JavaScript project */ }
  if (s && !/no test specified/.test(s)) return has('pnpm-lock.yaml') ? 'pnpm test' : has('yarn.lock') ? 'yarn test' : has('bun.lock') || has('bun.lockb') ? 'bun run test' : 'npm test';
  if (has('Cargo.toml')) return 'cargo test'; if (has('go.mod')) return 'go test ./...';
  if (has('pytest.ini') || has('conftest.py') || /\bpytest\b/.test(await read('pyproject.toml') + await read('requirements.txt') + await read('requirements-dev.txt'))) return 'pytest';
  if (/^test\s*:/m.test(await read('Makefile'))) return 'make test'; return '';
}
