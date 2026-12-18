import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AGENTS, install, plan, present } from '../src/core/install.js';
import { SHELF } from '../src/core/tools.js';
const unix = { skip: process.platform === 'win32' }; const of = (id) => SHELF.find((t) => t.id === id);
function box(bins) { const dir = mkdtempSync(path.join(os.tmpdir(), 'in-')); for (const [n, body] of Object.entries(bins)) { writeFileSync(path.join(dir, n), `#!/bin/sh\n${body}\n`); chmodSync(path.join(dir, n), 0o755); } return { dir, env: { PATH: `${dir}:/usr/bin:/bin` } }; }

test('what each install runs', unix, async () => {
  const b = box({ brew: '', npx: '' }); b.env.PATH = b.dir; const n = box({ npm: '' }); assert.deepEqual(await plan(AGENTS.codex, { PATH: n.dir }), [['npm', 'install', '-g', '@openai/codex']]); assert.deepEqual(await plan(of('trivy'), b.env), [['brew', 'install', 'trivy']]); assert.deepEqual(await plan(of('strix'), b.env), [['brew', 'install', 'pipx'], ['pipx', 'install', 'strix-agent']]);
  const [[bin, ...a]] = await plan(of('mattpocock'), b.env); assert.equal(bin, 'npx'); for (const x of ['mattpocock/skills', '-p', '-y', '--audit', 'claude-code', 'codex']) assert.ok(a.includes(x), x);
  const none = box({}); none.env.PATH = none.dir; await assert.rejects(plan(of('trivy'), none.env), /brew\.sh/); await assert.rejects(plan(of('shannon'), none.env), /no automatic install/);
});
test('it installs, shows progress, finds it after, and explains a failure', unix, async () => {
  const b = box({ brew: 'printf "\\033[32mDownloading\\033[0m $3\\n"; printf "#!/bin/sh\\n" > "$(dirname "$0")/trivy"; chmod +x "$(dirname "$0")/trivy"' }); const lines = [];
  assert.equal((await present(SHELF, b.env)).trivy, existsSync('/usr/bin/trivy')); await install(of('trivy'), { env: b.env, cwd: b.dir, say: (l) => lines.push(l) }).done; assert.ok(lines.some((l) => /^Downloading/.test(l)), lines.join()); assert.equal((await present(SHELF, b.env)).trivy, true);
  const bad = box({ brew: 'echo working; echo "Error: no space left" >&2; echo bye; exit 1' }); await assert.rejects(install(of('trivy'), { env: bad.env, cwd: bad.dir }).done, /no space left/);
  const slow = box({ brew: 'exec sleep 20' }); const i = install(of('trivy'), { env: slow.env, cwd: slow.dir }); setTimeout(() => i.stop(), 300); await assert.rejects(i.done, /Stopped/);
});
test('skills count as installed once the lock file names them', async () => { const d = mkdtempSync(path.join(os.tmpdir(), 'sk-')); writeFileSync(path.join(d, 'skills-lock.json'), JSON.stringify({ skills: { tdd: { source: 'mattpocock/skills' } } })); const p = await present(SHELF, { PATH: '' }, d); assert.equal(p.mattpocock, true); assert.equal(p['agent-skills'], false); assert.equal(readFileSync(path.join(d, 'skills-lock.json'), 'utf8').length > 5, true); });
