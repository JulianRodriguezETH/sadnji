// Opens a packaged app and checks it works: node test/smoke.js <path to the program>
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';
const dir = mkdtempSync(path.join(os.tmpdir(), 'sadnji-smoke-')); const repo = path.join(dir, 'shop-api'); const data = path.join(dir, 'data'); mkdirSync(repo); mkdirSync(data);
const git = (...a) => execFileSync('git', a, { cwd: repo }); git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); writeFileSync(path.join(repo, 'a.txt'), 'a\n'); git('add', '.'); git('commit', '-qm', 'first');
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ project: repo }));
const env = { ...process.env, APP_TEST: data }; delete env.NODE_OPTIONS;
const app = await _electron.launch({ executablePath: path.resolve(process.argv[2]), args: process.platform === 'linux' ? ['--no-sandbox'] : [], env, timeout: 60000 }); const shots = process.env.SHOTS;
try {
  assert.equal(await app.evaluate(({ app: a }) => a.isPackaged), true); const w = await app.firstWindow(); const errors = []; w.on('pageerror', (e) => errors.push(e.message));
  await w.waitForSelector('#app nav', { state: 'attached' }); await w.waitForTimeout(2500); if (shots) await w.screenshot({ path: path.join(shots, 'start.png') });
  await w.click('#enter', { timeout: 5000 }).catch(() => {}); await w.waitForSelector('#v-terms:not([hidden])', { timeout: 10000 }); await w.waitForTimeout(1500); // whoever is at the computer may have pressed it first assert.match(await w.textContent('#pick'), /shop-api/);
  await w.click('button:text-is("Shell")'); await w.waitForSelector('.xterm-rows', { timeout: 20000 }); await w.waitForTimeout(4000); await w.keyboard.type('echo work-$(1+1)-$((1+1))ing'); await w.keyboard.press('Enter');
  await w.waitForFunction(() => /work-\S*2\S*ing/.test([...document.querySelectorAll('.xterm-rows > div')].map((d) => d.textContent).filter((t) => !t.includes('echo')).join('\n')), null, { timeout: 20000 }); if (shots) await w.screenshot({ path: path.join(shots, 'shell.png') });
  for (const v of ['machines', 'rack', 'dash', 'usage']) { await w.click(`nav [data-view=${v}]`); await w.waitForTimeout(900); assert.equal(await w.isVisible(`#v-${v}`), true, v); if (shots) await w.screenshot({ path: path.join(shots, `${v}.png`) }); }
  assert.deepEqual(errors, []); console.log(`ok: the packaged app opens, runs a terminal and shows every view on ${process.platform} ${process.arch}`);
} catch (e) { const w = app.windows()[0]; if (shots && w) await w.screenshot({ path: path.join(shots, 'failed.png') }).catch(() => {}); console.error(await w?.evaluate(() => document.querySelector('.xterm-rows')?.textContent).catch(() => '')); throw e; } finally { await app.close(); }
