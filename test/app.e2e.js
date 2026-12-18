// Drives the real desktop app with fake CLIs: npm run test:app
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';

const dir = mkdtempSync(path.join(os.homedir(), '.sadnjiqnd-e2e-')); const bin = path.join(dir, 'bin'); const repo = path.join(dir, 'shop-api'); const home = path.join(dir, 'home'); const data = path.join(dir, 'data');
for (const d of [bin, repo, home, data]) mkdirSync(d);
for (const n of ['claude', 'codex']) { copyFileSync(new URL('./fake/agent.mjs', import.meta.url), path.join(bin, `${n}.mjs`)); writeFileSync(path.join(bin, n), `#!/bin/sh\nif [ "$1" = --version ]; then echo "9.9.9 (fake)"; exit; fi\nif [ -t 0 ]; then echo "FAKE ${n} TUI $*"; sleep 30; exit; fi\nexec "${process.execPath}" "${path.join(bin, `${n}.mjs`)}" "$@"\n`); chmodSync(path.join(bin, n), 0o755); }
for (const [n, t] of [['gitleaks', 'if [ "$1" = version ]; then echo 8.30.1; exit; fi\nd="$2"; while [ "$1" != --report-path ]; do shift; done; if [ -f "$d/key.txt" ]; then echo "[{\\"RuleID\\":\\"k\\",\\"Description\\":\\"A <b>key</b>\\",\\"StartLine\\":1,\\"File\\":\\"$d/key.txt\\",\\"Secret\\":\\"HUNTER2\\"}]" > "$2"; else echo "[]" > "$2"; fi'], ['npx', 'if [ "$2" = skills@1.11.0 ]; then for d in .claude .agents; do mkdir -p $d/skills/x; echo hi > $d/skills/x/SKILL.md; done; echo "{\\"skills\\":{\\"x\\":{\\"source\\":\\"$4\\"}}}" > skills-lock.json; exit; fi\necho "NPX $*"; sleep 30'], ['pipx', `printf '#!/bin/sh\\necho "FAKE strix $*"\\n' > "${bin}/strix"; chmod +x "${bin}/strix"`.replace('$*', '$*')]]) { writeFileSync(path.join(bin, n), `#!/bin/sh\n${t}\n`); chmodSync(path.join(bin, n), 0o755); }
const git = (...a) => execFileSync('git', a, { cwd: repo }).toString();
git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); writeFileSync(path.join(repo, 'a.txt'), 'a\n'); writeFileSync(path.join(repo, 'key.txt'), 'k=HUNTER2\n'); git('add', '.'); git('commit', '-qm', 'first');
const logs = path.join(home, '.claude/projects/x'); mkdirSync(logs, { recursive: true });
writeFileSync(path.join(logs, 's.jsonl'), [{ type: 'user', sessionId: 'abcdef12-real', cwd: repo, message: { content: 'Old <b>task</b>' } }, { type: 'assistant', requestId: 'r', message: { id: 'm', model: 'claude-x', usage: { input_tokens: 1000, output_tokens: 500 } } }].map((o) => JSON.stringify({ timestamp: new Date().toISOString(), ...o })).join('\n'));
mkdirSync(path.join(home, '.claude-b')); writeFileSync(path.join(home, '.claude-b/.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'b@x.co' } }));
writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ project: repo })); const log = path.join(dir, 'log'); writeFileSync(log, '');
const shots = process.env.SHOTS;

const app = await _electron.launch({ executablePath: createRequire(import.meta.url)('electron'), args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), '.'], env: { ...process.env, HOME: home, SHELL: '/bin/sh', PATH: `${bin}:${process.env.PATH}`, APP_TEST: data, FAKE_LOG: log, FAKE_APPROVE_AT: '2' } });
try {
  const w = await app.firstWindow(); const errors = []; w.on('pageerror', (e) => errors.push(e.message)); w.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await w.waitForFunction(() => document.querySelector('.mod[data-mod=claude]')?.title === '9.9.9');
  assert.equal(await w.evaluate(() => typeof require + typeof process), 'undefinedundefined', 'the page has no Node');
  assert.match(await w.textContent('#pick'), /shop-api/); await w.click('#enter'); await w.waitForTimeout(900);

  // one terminal for both, open from the start
  assert.equal(await w.isVisible('.pair'), true); assert.match(await w.textContent('.talk'), /Both are here, in shop-api/); await w.keyboard.type('Make it <b>bold</b>'); await w.keyboard.press('Enter'); await w.waitForSelector('#merge:not([hidden])'); assert.match(await w.textContent('.talk'), /Make it <b>bold<\/b>[\s\S]*Claude[\s\S]*claude\.js[\s\S]*Codex[\s\S]*codex\.js/); if (shots) await w.screenshot({ path: `${shots}/e0.png` });
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l).me), ['claude', 'codex']); assert.equal(git('status', '--porcelain'), ''); assert.match(git('branch', '--list', 'sadnjiqnd/together-*'), /together/);

  // any account of this computer: pick one, and both the shared terminal and the plain one use it
  assert.equal(await w.locator('.accs').count(), 0); await w.click('[data-acc=claude]'); assert.deepEqual(await w.locator('.accs b').allTextContents(), ['main', 'b']); assert.match(await w.textContent('.accs'), /b@x\.co/); await w.click('.accs [data-id=".claude-b"]'); await w.waitForFunction(() => document.querySelector('[data-acc=claude] small').textContent === 'b'); await w.fill('#ask textarea', '@claude who are you'); await w.keyboard.press('Enter'); await w.waitForFunction(() => document.querySelector('#go').hidden && document.querySelectorAll('.ln.claude').length === 2); const asB = JSON.parse(readFileSync(log, 'utf8').trim().split('\n').at(-1)); assert.equal(asB.account, path.join(home, '.claude-b')); assert.doesNotMatch(asB.args.join(' '), /--resume/); assert.match(asB.prompt, /Make it <b>bold[\s\S]*who are you/, 'the new account gets the whole conversation');
  assert.equal(await w.evaluate(() => window.bridge.accAdd('codex', '../../x').catch(() => 'no')), 'no');

  // a dropped picture is shown, and both can open it
  const pic = path.join(repo, 'img'); mkdirSync(pic); execFileSync('cp', [new URL('../src/ui/wall.jpg', import.meta.url).pathname, path.join(pic, 'my wall.jpg')]); await w.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'tmp'; document.body.append(i); }); await w.setInputFiles('#tmp', path.join(pic, 'my wall.jpg'));
  const dropOn = (sel, made) => w.evaluate(([q, mk]) => { const d = new DataTransfer(); d.items.add(mk ? new File([mk[1]], mk[0]) : document.querySelector('#tmp').files[0]); const t = document.querySelector(q); t.dispatchEvent(new DragEvent('dragover', { dataTransfer: d, bubbles: true, cancelable: true })); const lit = !!document.querySelector('.drop'); t.dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); return lit; }, [sel, made]);
  assert.equal(await dropOn('.talk'), true); await w.waitForSelector('.pair .tray .chip img'); assert.equal(await w.locator('.drop').count(), 0); await dropOn('.talk', ['notes.md', '# hi']); await w.waitForSelector('.pair .tray .plain'); if (shots) await w.screenshot({ path: `${shots}/drop1.png` });
  const pasteIn = (text) => w.evaluate((t) => { const d = new DataTransfer(); d.items.add(new File(['x'], 'copied.txt')); if (t) d.setData('text/plain', t); document.querySelector('#ask textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }, text); await pasteIn('a paragraph'); await w.waitForTimeout(300); assert.equal(await w.locator('.pair .tray .chip').count(), 2); await pasteIn('copied.txt'); await w.waitForFunction(() => document.querySelectorAll('.pair .tray .chip').length === 3); await w.click('.pair .tray .chip:last-child .off', { force: true }); assert.equal(await w.locator('.pair .tray .chip').count(), 2);
  const shape = await w.evaluate(async () => { const x = await window.bridge.fileTake(document.querySelector('#tmp').files[0], null, true); const i = new Image(); i.src = x.pic; await i.decode(); const o = await createImageBitmap(document.querySelector('#tmp').files[0]); return [i.naturalWidth / i.naturalHeight, o.width / o.height]; }); assert.ok(Math.abs(shape[0] - shape[1]) < 0.01, 'a preview keeps the shape of the picture');
  await w.fill('#ask textarea', '@claude look'); await w.keyboard.press('Enter'); await w.waitForFunction(() => document.querySelector('#go').hidden && document.querySelectorAll('.ln.claude').length === 3); assert.equal(await w.isVisible('.pair .tray'), false); assert.equal(await w.locator('.ln.you .chip').count(), 2);
  const eyes = JSON.parse(readFileSync(log, 'utf8').trim().split('\n').at(-1)); assert.ok(eyes.args.includes(path.join(data, 'drops'))); assert.match(eyes.prompt, /drops\/\w+\/my wall\.jpg \(a copy of img\/my wall\.jpg[\s\S]*notes\.md/);
  await w.click('.ln.you .chip .see'); await w.waitForSelector('.big img'); await w.waitForTimeout(500); if (shots) await w.screenshot({ path: `${shots}/drop2.png` }); await w.keyboard.press('Escape'); await w.waitForFunction(() => !document.querySelector('.big'));
  assert.match(await w.evaluate(() => window.bridge.duoSend('x', [999]).catch((e) => e.message)), /gone/); execFileSync('rm', ['-r', pic]);

  // the dashboard: linking installs what is missing and tells both
  // Security is shut until a pentest or defence tool is linked, even with a scanner on the computer
  assert.equal(await w.locator('nav [data-view=sec].shut').count(), 1); await w.click('nav [data-view=sec]'); await w.waitForTimeout(700); assert.equal(await w.isVisible('#v-dash'), true); assert.equal(await w.locator('.hub li').count(), 8); assert.match(await w.getAttribute('#v-dash .say', 'aria-label'), /to open Security/);
  await w.click('nav [data-view=dash]'); await w.waitForTimeout(700); assert.equal(await w.locator('.hub li').count(), 28); assert.equal(await w.textContent('.hub b'), 'Skills for engineers', 'the biggest comes first');
  await w.click('.hub button'); await w.click('[data-act=link]'); await w.waitForFunction(() => /Skills for engineers is linked/.test(document.querySelector('.talk').textContent)); await w.click('nav [data-view=dash]'); await w.waitForTimeout(700); await w.click('.hub button:has-text("Strix")'); await w.click('[data-act=link]'); await w.waitForFunction(() => /Strix is linked/.test(document.querySelector('.talk').textContent)); assert.equal(await w.locator('.shut').count(), 0, 'now it is open'); assert.equal(await w.locator('.links i').count(), 2);
  await w.fill('#ask textarea', '@codex look at them'); await w.keyboard.press('Enter'); await w.waitForFunction(() => document.querySelector('#go').hidden && document.querySelectorAll('.ln.codex').length === 2); const told = JSON.parse(readFileSync(log, 'utf8').trim().split('\n').at(-1)); assert.match(told.prompt, /linked the project Skills for engineers[\s\S]*linked the project Strix[\s\S]*Do not start it yourself[\s\S]*look at them/); assert.equal(told.cwd.includes('duo'), true);
  assert.equal(git('status', '--porcelain'), ''); await w.click('#merge'); await w.waitForFunction(() => /Saved to your folder, on main/.test(document.querySelector('.talk').textContent)); assert.match(git('ls-files'), /\.claude\/skills\/x\/SKILL\.md[\s\S]*claude\.js[\s\S]*codex\.js/); assert.equal(git('status', '--porcelain'), ''); writeFileSync(log, '');
  git('rm', '-rq', '.'); git('checkout', '-q', 'HEAD~0', '--', 'a.txt', 'key.txt'); git('commit', '-qm', 'clean again');
  const tool = (o) => w.evaluate(async (x) => { try { return await window.bridge.termOpen({ kind: 'tool', cols: 80, rows: 24, ...x }); } catch (e) { return e.message; } }, o); assert.match(await tool({ tool: 'nope' }), /no command/); assert.match(await tool({ tool: 'gitleaks; id' }), /no command/);
  await w.click('nav [data-view=dash]'); await w.waitForTimeout(700); await w.click('.hub button:has-text("Strix")'); await w.click('[data-act=run]'); await w.waitForFunction(() => /strix --target \./.test(document.querySelector('.term .xterm-rows')?.textContent)); await w.waitForTimeout(800); assert.doesNotMatch(await w.textContent('.term .xterm-rows'), /FAKE strix/, 'the command waits for Enter'); await w.keyboard.press('Enter'); await w.waitForFunction(() => /FAKE strix --target \./.test(document.querySelector('.term .xterm-rows').textContent));
  await w.click('nav [data-view=rack]'); await w.waitForTimeout(700);

  assert.deepEqual(await w.locator('nav button').allTextContents(), ['Terminal', 'Mixer', 'Dashboard', 'Security', 'Usage']); assert.equal(await w.isVisible('#ways'), false); assert.equal(await w.isVisible('#tests'), true, 'asked only because this project does not say'); await w.fill('#tests', 'npm test'); await w.focus('#prompt'); assert.equal(await w.isVisible('#tests'), false); await w.evaluate(() => { const t = document.querySelector('#tests'); t.value = ''; t.dispatchEvent(new Event('input')); }); await w.click('#more'); await w.click('[data-patch=relay]'); await w.fill('#prompt', 'Add a "thing"; $(touch /tmp/sadnjiqnd-pwned) `x`'); await w.click('#run');
  await w.waitForSelector('.mod[data-mod=out] .btn', { timeout: 30000 }); if (shots) await w.screenshot({ path: `${shots}/e1.png` });
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l).me), ['claude', 'codex', 'claude', 'codex']);
  await w.click('.mod[data-mod=out] .btn'); assert.match(await w.textContent('.sheet'), /claude\.js/);
  await w.click('[data-keep]'); await w.waitForSelector('.toast code'); const branch = (await w.textContent('.toast code')).split(' ').pop();
  assert.match(git('show', '--stat', branch), /claude\.js/); assert.equal(git('status', '--porcelain'), ''); assert.equal(git('rev-parse', '--abbrev-ref', 'HEAD').trim(), 'main');

  // the mixer, with real git and real test runs: each version passes its own tests only
  await w.click('[data-patch=mix]'); await w.fill('#prompt', 'Mix me'); await w.click('#run'); 
  await w.waitForSelector('.stem', { timeout: 30000 }); await w.waitForTimeout(400); await w.click('nav [data-view=dash]'); await w.waitForTimeout(500); await w.click('nav [data-view=rack]'); await w.waitForTimeout(500); assert.equal(await w.isVisible('#v-mix'), true, 'a waiting mix comes first'); assert.equal(await w.locator('.stem').count(), 2); await w.fill('#mixcmd', 'test -f claude.js && test -f codex.js'); await w.keyboard.press('Enter');
  const says = (t) => w.waitForFunction((x) => document.querySelector('#v-mix .say').textContent.includes(x), t, { timeout: 15000 }).catch(async (e) => { throw new Error(`Waiting for "${t}" but it says "${await w.textContent('#v-mix .say')}". ${errors}`, { cause: e }); }); await says('fails your tests');
  await w.focus('.track'); for (let i = 0; i < 4; i++) await w.keyboard.press('ArrowRight'); await says('passes your tests. No new security findings'); if (shots) await w.screenshot({ path: `${shots}/e3.png` });
  for (let i = 0; i < 4; i++) await w.keyboard.press('ArrowRight'); await says('fails your tests'); await w.click('#best'); await says('1 of 4 mixes passes');
  await w.click('#clash'); await says('No clash').catch(() => says('They clash')); await w.click('#clash'); await says('passes your tests'); await w.click('#blind'); await w.waitForSelector('[data-a]'); assert.doesNotMatch(await w.textContent('.pairs'), /Claude|Codex/, 'no names while choosing'); assert.equal(await w.isVisible('.fader'), false); await w.click('[data-a="0"]'); await w.waitForFunction(() => /It was (Claude|Codex)\. So far/.test(document.querySelector('.toast').textContent)); await says('fails your tests'); await w.click('#best'); await says('1 of 4 mixes passes');
  const before = git('rev-parse', 'HEAD'); await w.click('#mixsave'); await w.waitForFunction(() => /Saved to your folder, on main/.test(document.querySelector('.toast')?.textContent)); assert.notEqual(git('rev-parse', 'HEAD'), before);
  assert.deepEqual(git('ls-files').trim().split('\n'), ['a.txt', 'claude.js', 'codex.js', 'key.txt']); assert.equal(git('worktree', 'list').trim().split('\n').length, 2); assert.equal(git('status', '--porcelain'), ''); assert.equal(git('branch', '--list', '*mix-me*').trim(), '');

  // security: scan the last commit, send a finding to the patch, and keep the pentester on this computer
  await w.click('nav [data-view=sec]'); await w.waitForTimeout(600); await w.click('#scan'); await w.waitForSelector('[data-fix]'); if (shots) await w.screenshot({ path: `${shots}/e4.png` });
  assert.match(await w.textContent('.finds'), /A <b>key<\/b>.*key\.txt:1, Gitleaks/); assert.doesNotMatch(await w.content(), /HUNTER2/); assert.equal(git('worktree', 'list').trim().split('\n').length, 2);
  await w.click('[data-fix]'); await w.waitForTimeout(700); assert.match(await w.inputValue('#prompt'), /key\.txt:1[\s\S]*revoked/);
  const pen = (o) => w.evaluate(async (x) => { try { return await window.bridge.termOpen({ kind: 'shannon', cols: 80, rows: 24, ...x }); } catch (e) { return e.message; } }, o);
  assert.match(await pen({ target: 'http://localhost:3000' }), /Confirm/); assert.match(await pen({ target: 'https://example.com', mine: true }), /Only apps running on this computer/); assert.match(await pen({ target: "http://x.test/';id;'", mine: true }), /^t\d/);

  await w.click('nav [data-view=terms]'); await w.waitForTimeout(700); await w.click('[data-term=shell]'); await w.waitForTimeout(700); await w.keyboard.type('echo sum=$((40+2)); pwd\n');
  await w.waitForFunction(() => /sum=42[\s\S]*shop-api/.test([...document.querySelectorAll('.term .xterm-rows')].at(-1)?.textContent));
  await w.click('[data-term=codex]'); await w.waitForFunction(() => /FAKE codex TUI/.test([...document.querySelectorAll('.term')].at(-1)?.textContent)); await w.click('#tidy'); await w.waitForTimeout(400); if (shots) await w.screenshot({ path: `${shots}/e2.png` });

  await w.click('nav [data-view=sec]'); await w.waitForTimeout(600); await w.click('#pent'); await w.fill('#target', 'http://localhost:3000/a b'); await w.click('#attack'); await w.waitForSelector('.toast'); await w.check('#own'); await w.click('#attack'); await w.waitForFunction(() => /NPX --yes @keygraph\/shannon@latest start -u http:\/\/host\.docker\.internal:3000\/a%20b -r/.test([...document.querySelectorAll('.term')].at(-1)?.textContent.replace(/\s+/g, ' ')));
  await w.click('nav [data-view=usage]'); await w.waitForSelector('.past b'); assert.equal(await w.textContent('.past b'), 'Old <b>task</b>', 'log text is shown as text');
  await w.click('.past .btn'); await w.waitForFunction(() => /FAKE claude TUI --resume abcdef12-real/.test([...document.querySelectorAll('.term')].at(-1)?.textContent));
  await w.click('nav [data-view=usage]'); await w.waitForSelector('.big'); assert.equal(await w.textContent('.big'), '2k');

  const rejects = await w.evaluate(async () => { const no = async (f) => { try { await f(); return 'allowed'; } catch { return 'blocked'; } }; return [await no(() => window.bridge.termOpen({ kind: 'shell; id' })), await no(() => window.bridge.termOpen({ kind: 'claude', resume: 'x; touch /tmp/x' })), await no(() => window.bridge.run({ prompt: 5 }))]; });
  assert.deepEqual(rejects, ['blocked', 'blocked', 'blocked']);
  assert.throws(() => readFileSync('/tmp/sadnjiqnd-pwned')); assert.deepEqual(errors, []);
  console.log('ok: shared terminal, linking, dashboard, run, keep, mixer, security, pentest guard, terminals, resume, usage, bridge');
} finally { await app.close(); }
execFileSync('rm', ['-rf', dir]);
