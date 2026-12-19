// The folder on screen follows Claude to another project, and goes away when the folder does. Run with: npm run test:app
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';
import { Linked } from '../src/core/linked.js';

const dir = mkdtempSync(path.join(os.homedir(), '.sadnji-follow-')); const home = path.join(dir, 'home'); const data = path.join(dir, 'data'); const bin = path.join(dir, 'bin'); const docs = path.join(home, 'Documents'); for (const d of [docs, data, bin]) mkdirSync(d, { recursive: true });
for (const n of ['claude', 'codex']) { writeFileSync(path.join(bin, n), `#!/bin/sh\ntrap '' HUP TERM\nif [ "$1" = --version ]; then echo "9.9.9 (fake)"; exit; fi\necho "TUI $*"; echo "at $(pwd)"; printf '❯ '; for i in $(seq 60); do sleep 1; done\n`); chmodSync(path.join(bin, n), 0o755); }
const make = (n) => { const r = path.join(docs, n); mkdirSync(r); execFileSync('sh', ['-c', 'git init -qb main && git config user.email t@t && git config user.name t && git commit -qm first --allow-empty'], { cwd: r }); return r; }; const rings = make('rings'); const seven = make('SeventySeven'); const mine = make('mine');
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ project: rings })); new Linked(path.join(data, 'linked')).add(rings, { id: 'a/rea', name: 'rea', repo: 'a/rea', text: 'Reverse engineering' }); const saved = () => JSON.parse(readFileSync(path.join(data, 'settings.json'), 'utf8')).project; const shots = process.env.SHOTS;
const app = await _electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), '.'], env: { ...process.env, HOME: home, SHELL: '/bin/sh', PATH: `${bin}:${process.env.PATH}`, APP_TEST: data } });
try {
  const w = await app.firstWindow(); const errors = []; w.on('pageerror', (e) => errors.push(e.message)); const top = (t) => w.waitForFunction((x) => document.querySelector('#pick').textContent === x, t, { timeout: 8000 });
  await top('rings'); await w.click('#enter'); await w.waitForTimeout(900);
  // nothing was said yet: choosing another folder opens the window again there, with the only one left in the new folder
  const choose = (d) => app.evaluate(({ dialog }, x) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [x] }); }, d); await w.click('#apart'); const at = (d) => w.waitForFunction((x) => { const t = [...document.querySelectorAll('.term:not(.pair) .xterm-rows')]; return t.length === 1 && t[0].textContent.replace(/\s+/g, '').includes(`at${x}❯`); }, d, { timeout: 8000 });
  await at(rings); await choose(mine); await w.click('#pick'); await top('mine'); await at(mine); await choose(rings); await w.click('#pick'); await at(rings); assert.equal(await w.textContent('.term:not(.pair) .at'), '');
  await w.waitForFunction(() => /session-id/.test(document.querySelector('.term:not(.pair) .xterm-rows')?.textContent));
  const id = (await w.evaluate(() => document.querySelector('.term:not(.pair) .xterm-rows').textContent.replace(/\s+/g, ''))).match(/--session-id([0-9a-f-]{36})/)[1]; const logs = path.join(home, '.claude/projects', rings.replace(/[^a-zA-Z0-9]/g, '-')); mkdirSync(logs, { recursive: true });
  const screen = () => w.evaluate(() => [...document.querySelectorAll('.term:not(.pair) .xterm-rows')].map((x) => x.textContent).join('|').replace(/\s+/g, '')); const does = (name, input) => appendFileSync(path.join(logs, `${id}.jsonl`), `${JSON.stringify({ type: 'assistant', cwd: rings, message: { content: [{ type: 'tool_use', name, input }] } })}\n`);
  does('Bash', { command: 'ls' }); does('Write', { file_path: path.join(seven, 'a.js') }); await w.waitForTimeout(1300); assert.equal(await w.textContent('#pick'), 'rings', 'one change is not enough');
  does('Bash', { command: `cd ${seven} && npm test` }); await top('SeventySeven'); assert.equal(saved(), seven); assert.match(await w.textContent('.toast'), /Now in SeventySeven, where Claude is working/); assert.equal(await w.locator('.term:not(.pair)').count(), 1, 'the same window'); await w.waitForFunction(() => /rea/.test(document.querySelector('.term:not(.pair) .links').textContent)); // what was linked comes along
  if (shots) await w.screenshot({ path: `${shots}/follow.png` });

  // what the user chooses stays, until Claude goes somewhere new
  await app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, mine); await w.focus('.term:not(.pair) textarea'); await w.keyboard.type('hola'); await w.keyboard.press('Enter'); await w.waitForTimeout(1200); await w.click('#pick'); await top('mine'); await w.waitForTimeout(2500); does('Write', { file_path: path.join(seven, 'b.js') }); await w.waitForTimeout(1500); assert.equal(await w.textContent('#pick'), 'mine'); assert.equal(await w.textContent('.term:not(.pair) .at'), 'in SeventySeven');
  assert.equal((await screen()).includes(`/cd${mine}`), true, 'and the conversation is asked to move too');
  // a folder that is gone does not stay on screen
  renameSync(mine, path.join(dir, 'trash')); await top('SeventySeven'); assert.equal(saved(), seven, 'Claude is there, so that is the next one');
  renameSync(seven, path.join(dir, 'trash2')); await top('Open a folder'); assert.match(await w.textContent('.toast'), /SeventySeven is not on this computer/); assert.equal(await w.textContent('.term:not(.pair) .at'), ''); assert.equal(await w.isVisible('.pair'), true); assert.match(await w.textContent('.talk'), /Choose the project/); assert.equal(saved(), null); if (shots) await w.screenshot({ path: `${shots}/gone.png` });
  assert.deepEqual(errors, []); // a program that does not leave when asked does not keep the app open
  const over = new Promise((r) => { app.process().on('exit', r); }); const t0 = Date.now(); app.evaluate(({ app: x }) => { setTimeout(() => x.quit(), 20); }).catch(() => {}); await Promise.race([over, new Promise((_, no) => { setTimeout(() => no(new Error('it did not close')), 9000); })]); assert.ok(Date.now() - t0 < 6000);
  console.log('ok: follows Claude to another project, respects your choice, notices a folder that is gone');
} finally { await app.close().catch(() => {}); rmSync(dir, { recursive: true, force: true }); }
