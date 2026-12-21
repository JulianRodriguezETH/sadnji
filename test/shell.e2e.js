// A plain shell window: the folder on screen follows its `cd`, and while Claude runs in it the window says so, with the account. Run with: npm run test:app
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';

const dir = mkdtempSync(path.join(os.homedir(), '.sadnji-shell-')); const home = path.join(dir, 'home'); const data = path.join(dir, 'data'); const bin = path.join(dir, 'bin'); const docs = path.join(home, 'Documents'); for (const d of [docs, data, bin, path.join(home, '.claude-b')]) mkdirSync(d, { recursive: true });
copyFileSync('/bin/sleep', path.join(bin, 'claude')); writeFileSync(path.join(home, '.claude-b/settings.json'), '{}'); // a program that is called claude and waits, and a second account
const make = (n) => { const r = path.join(docs, n); mkdirSync(r); execFileSync('sh', ['-c', 'git init -qb main && git config user.email t@t && git config user.name t && git commit -qm first --allow-empty'], { cwd: r }); return r; }; const rings = make('rings'); const beard = make('beardbot');
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ project: rings }));
const app = await _electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), '.'], env: { ...process.env, HOME: home, SHELL: '/bin/sh', PATH: `${bin}:${process.env.PATH}`, APP_TEST: data } });
try {
  const w = await app.firstWindow(); const errors = []; w.on('pageerror', (e) => errors.push(e.message)); const top = (t) => w.waitForFunction((x) => document.querySelector('#pick')?.textContent === x, t, { timeout: 12000 });
  await top('rings'); await w.click('#enter'); await w.waitForTimeout(900); await w.click('[data-term=shell]');
  const shell = '.term:not(.pair)'; await w.waitForSelector(shell); assert.equal(await w.textContent(`${shell} header > span`), 'Shell'); await w.waitForTimeout(800);
  const say = async (t) => { await w.focus(`${shell} textarea`); await w.keyboard.type(t); await w.keyboard.press('Enter'); };
  await say(`cd ${beard}`); await top('beardbot'); assert.match(await w.textContent('.toast'), /Now in beardbot, where your shell is/);
  await say(`CLAUDE_CONFIG_DIR=${path.join(home, '.claude-b')} claude 60`); await w.waitForFunction(() => /^Claude/.test(document.querySelector('.term:not(.pair) header > span')?.textContent), null, { timeout: 12000 });
  assert.equal(await w.textContent(`${shell} header > span small`), 'b'); assert.match(await w.textContent('.band span'), /claude 1/); assert.doesNotMatch(await w.textContent('.band span'), /shell/);
  await w.keyboard.press('Control+C'); await w.waitForFunction(() => document.querySelector('.term:not(.pair) header > span')?.textContent === 'Shell', null, { timeout: 12000 }); assert.match(await w.textContent('.band span'), /shell 1/);
  assert.deepEqual(errors, []); console.log('ok: the shell moves the folder on screen and is named after Claude and its account');
} finally { await app.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); }
