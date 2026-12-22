// A folder with nothing but its CLAUDE.md: it gets a starting point, they offer to build it, and it ends in the folder. Run with: npm run test:app
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';

const dir = mkdtempSync(path.join(os.homedir(), '.sadnji-whole-')); const home = path.join(dir, 'home'); const data = path.join(dir, 'data'); const bin = path.join(dir, 'bin'); const shop = path.join(home, 'Documents/shop'); for (const d of [shop, data, bin, path.join(home, '.claude')]) mkdirSync(d, { recursive: true });
for (const n of ['claude', 'codex']) { copyFileSync(new URL('./fake/agent.mjs', import.meta.url), path.join(bin, `${n}.mjs`)); writeFileSync(path.join(bin, n), `#!/bin/sh\nif [ "$1" = --version ]; then echo 9.9.9; exit; fi\nexec "${process.execPath}" "${path.join(bin, `${n}.mjs`)}" "$@"\n`); chmodSync(path.join(bin, n), 0o755); }
writeFileSync(path.join(shop, 'CLAUDE.md'), 'A small shop'); writeFileSync(path.join(home, '.gitconfig'), '[user]\nname=t\nemail=t@t\n[init]\ndefaultBranch=main\n'); const git = (...a) => execFileSync('git', a, { cwd: shop }).toString().trim();
const app = await _electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), '.'], env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}`, APP_TEST: data, FAKE_LOG: path.join(dir, 'log') } });
try {
  const w = await app.firstWindow(); const errors = []; w.on('pageerror', (e) => errors.push(e.message)); await app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, shop);
  await w.waitForTimeout(700); await w.click('#enter'); await w.waitForTimeout(900); await w.click('#pick'); await w.click('.talk button:text-is("Start it here")'); await w.waitForFunction(() => document.querySelector('#pick').textContent === 'shop');
  await w.waitForSelector('.ln.begin'); assert.match(await w.textContent('.ln.begin'), /has a plan and nothing built yet/); assert.equal(await w.isVisible('.work'), false); await w.click('.begin button:text-is("Build CLAUDE.md")');
  await w.waitForFunction(() => /^Finished\. Save it/.test(document.querySelector('.work .now').textContent), null, { timeout: 90000 }).catch(async (e) => { console.error(await w.textContent('.work')); throw e; });
  await w.click('#apart'); await w.waitForTimeout(400); assert.equal(await w.isVisible('.pair'), false, 'it can be put away when nobody is working'); await w.click('#both'); assert.equal(await w.textContent('.work .pct'), '100%');
  await w.click('#qsave'); await w.waitForFunction(() => /in your folder/.test(document.querySelector('.work .now').textContent)); assert.ok(git('ls-files').split('\n').length > 1); await w.click('#qclear'); await w.waitForSelector('.work', { state: 'hidden' }); assert.equal(await w.locator('.ln.begin').count(), 0, 'it is not empty any more');
  assert.deepEqual(errors, []); console.log('ok: a folder with only its plan is built from nothing and saved');
} finally { await app.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); }
