import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Duo } from '../src/core/duo.js';
import { orders, words } from '../src/core/lead.js';
import { command } from '../src/core/adapters.js';

const unix = { skip: process.platform === 'win32' };
function lab(extra = {}, opt = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'duo-')); const bin = path.join(dir, 'bin'); const project = path.join(dir, 'repo'); mkdirSync(bin); mkdirSync(project); const log = path.join(dir, 'log'); writeFileSync(log, '');
  for (const n of ['claude', 'codex']) { copyFileSync(new URL('./fake/agent.mjs', import.meta.url), path.join(bin, `${n}.mjs`)); writeFileSync(path.join(bin, n), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, `${n}.mjs`)}" "$@"\n`); chmodSync(path.join(bin, n), 0o755); }
  const git = (...a) => execFileSync('git', a, { cwd: project }).toString(); git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't'); writeFileSync(path.join(project, 'a.txt'), 'a\n'); git('add', '.'); git('commit', '-qm', 'first');
  const duo = new Duo({ project, treeRoot: path.join(dir, 'trees'), env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_LOG: log, ...extra }, ...opt }); const events = []; duo.on('event', (e) => events.push(e)); return { duo, events, git, project, calls: () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
}

test('one message, both work in the same copy, each turn is saved, your folder waits', unix, async () => {
  const { duo, events, git, project, calls } = lab(); assert.equal(git('worktree', 'list').trim().split('\n').length, 1); await duo.send('Add a thing');
  let [a, b] = calls(); assert.deepEqual([a.me, b.me], ['claude', 'codex']); assert.equal(a.cwd, b.cwd); assert.notEqual(a.cwd, project);
  assert.match(a.prompt, /side by side with Codex[\s\S]*The user says:\nAdd a thing/); assert.match(b.prompt, /Add a thing[\s\S]*Claude answered:[\s\S]*\+\/\/ by claude[\s\S]*your turn/); assert.doesNotMatch(a.prompt, /your turn on/);
  assert.deepEqual(events.filter((e) => e.type === 'turn').map((e) => [e.agent, e.files[0].file]), [['claude', 'claude.js'], ['codex', 'codex.js']]); assert.equal(events.at(-1).type, 'idle'); assert.match(events.at(-1).branch, /^sadnji\/together-/);
  assert.equal(existsSync(path.join(project, 'claude.js')), false); assert.deepEqual(git('log', '--format=%s', duo.branch).trim().split('\n'), ['Codex: Add a thing', 'Claude: Add a thing', 'first']);

  await duo.send('@codex: and now this'); const c = calls()[2]; assert.equal(calls().length, 3); assert.deepEqual(c.args.slice(-3), ['resume', 'codex-session-1', '-']); assert.match(c.prompt, /and now this/); assert.doesNotMatch(c.prompt, /Add a thing|side by side/, 'nothing is sent twice');
  await duo.send('What do you think?'); a = calls()[3]; assert.match(a.prompt, /Codex answered[\s\S]*and now this[\s\S]*Codex answered[\s\S]*What do you think/, 'Claude catches up on what it missed');
  await duo.merge(); assert.ok(existsSync(path.join(project, 'claude.js')) && existsSync(path.join(project, 'codex.js'))); await assert.rejects(duo.merge(), /nothing new/); await duo.close(); assert.equal(git('worktree', 'list').trim().split('\n').length, 1); assert.equal(git('branch').trim(), '* main');
});
test('a linked project reaches both, once, and a scanner may be run', unix, async () => {
  const { duo, calls } = lab(); duo.link({ id: 'gitleaks', name: 'Gitleaks', text: 'It is here.', allow: 'gitleaks' }); duo.link({ id: 'gitleaks', name: 'Gitleaks', text: 'again' }); await duo.send('Check it'); await duo.send('More');
  const c = calls(); assert.equal(c[0].args[c[0].args.indexOf('--allowedTools') + 1], 'Bash(gitleaks:*)'); for (const i of [0, 1]) assert.equal(c[i].prompt.match(/linked the project Gitleaks/g).length, 1); for (const i of [2, 3]) assert.doesNotMatch(c[i].prompt, /linked the project/); assert.throws(() => command('claude', { role: 'write', allow: ['rm -rf'] }), /Bad tool/); await duo.close();
});
test('one of them failing does not silence the other; nothing done leaves no branch', unix, async () => {
  let l = lab({ FAKE_BROKEN: 'claude' }); await l.duo.send('Go'); assert.match(l.events.find((e) => e.type === 'trouble').text, /Claude stopped early.*not signed in/); assert.equal(l.events.find((e) => e.type === 'turn').agent, 'codex'); await l.duo.close(); assert.match(l.git('branch'), /together-/);
  l = lab(); await l.duo.ready(); await l.duo.close(); assert.equal(l.git('branch').trim(), '* main'); l = lab({}, { here: { claude: true, codex: false } }); await l.duo.send('Solo'); assert.equal(l.calls().length, 1); assert.doesNotMatch(l.calls()[0].prompt, /Codex/); await assert.rejects(l.duo.send('@codex hi'), /not installed/); await l.duo.close();
});
test('stop, conflicts and refused commits lose nothing', unix, async () => {
  let l = lab({ FAKE_HANG: '1' }); const p = l.duo.send('Slow'); setTimeout(() => l.duo.stop(), 900); await p; assert.equal(l.events.at(-1).stopped, true); await l.duo.close();
  l = lab(); await l.duo.send('Go'); writeFileSync(path.join(l.project, 'claude.js'), 'mine\n'); await assert.rejects(l.duo.merge(), /safe on sadnji\/together/); assert.equal(readFileSync(path.join(l.project, 'claude.js'), 'utf8'), 'mine\n'); await l.duo.close(); assert.match(l.git('branch'), /together-/);
  l = lab(); writeFileSync(path.join(l.project, '.git/hooks/pre-commit'), '#!/bin/sh\necho no; exit 1\n'); chmodSync(path.join(l.project, '.git/hooks/pre-commit'), 0o755); await l.duo.send('Go').catch(() => {}); await l.duo.close(); assert.match(l.git('show', '--stat', l.duo.branch), /Unsaved work[\s\S]*claude\.js/);
});
test('a picture reaches both, also the one who was not asked at first', unix, async () => {
  const { duo, calls, git } = lab(); const f = { path: '/tmp/drops/1/a.png', dir: '/tmp/drops', name: 'a.png', image: true, inside: null }; await duo.send('@claude what is this', [f]); await duo.send('', [{ ...f, path: '/tmp/drops/2/b.txt', name: 'b.txt', image: false }]);
  const [a, b, c] = calls(); assert.equal(a.args[a.args.indexOf('--add-dir') + 1], '/tmp/drops'); assert.match(a.prompt, /drops\/1\/a\.png/); assert.doesNotMatch(b.prompt, /a\.png/); assert.equal(b.args.filter((x) => x === '--add-dir').length, 1); assert.ok(c.args.includes('--image=/tmp/drops/1/a.png')); assert.ok(!c.args.some((x) => /b\.txt/.test(x))); assert.match(c.prompt, /a\.png[\s\S]*without words[\s\S]*b\.txt/); assert.match(git('log', '--format=%s', duo.branch), /Codex: b\.txt/); await assert.rejects(duo.send('  '), /Write something/); await duo.close();
});
test('signed out: it says so, and the same message can go again', unix, async () => {
  const { duo, events, calls } = lab({ FAKE_BROKEN: 'claude' }); await duo.send('Look'); const t = events.find((e) => e.type === 'trouble'); assert.equal(t.out, true); const b = calls().at(-1); assert.equal(b.me, 'codex'); assert.doesNotMatch(b.prompt, /went first/, 'nobody went before it');
  delete duo.env.FAKE_BROKEN; await assert.rejects(duo.again('codex'), /nothing left/); await duo.again('claude'); const c = calls().at(-1); assert.equal(c.me, 'claude'); assert.equal(c.prompt.match(/The user says/g).length, 1); assert.match(c.prompt, /Look[\s\S]*Codex answered[\s\S]*Codex went first/); await assert.rejects(duo.again('claude'), /nothing left/); await duo.close();
});

test('reads the tasks however they are dressed, and the words for the user', () => {
  const o = orders('Vamos simple.\n\n### **TASK 1: Crear la base**\nWHAT: a\nDONE: b\n- TASK 2 - Pintar\nWHAT: c'); assert.equal(o.say, 'Vamos simple.'); assert.deepEqual(o.tasks, [{ title: 'Crear la base', body: 'WHAT: a\nDONE: b' }, { title: 'Pintar', body: 'WHAT: c' }]); assert.deepEqual(orders('Just an answer about a task'), { say: 'Just an answer about a task', tasks: [] });
  assert.deepEqual(words('Bien.\n**FOR THE USER:** Ya funciona.\nMira X.\nVERDICT: APPROVED'), { notes: 'Bien.', user: 'Ya funciona.\nMira X.' }); assert.deepEqual(words('a.js: falta\nVERDICT: CHANGES'), { notes: 'a.js: falta', user: '' }); assert.equal(words('Ok\nTASK 2: x\nVERDICT: APPROVED').notes, 'Ok');
});
test('Claude leads: it decides, Codex works, Claude checks and sends it back once', unix, async () => {
  const { duo, events, git, calls } = lab(); await duo.send('Make a shop', [], { lead: 'claude', cmd: 'test -f part1.txt' }); const c = calls(); assert.deepEqual(c.map((x) => x.me), ['claude', 'codex', 'claude', 'codex', 'claude', 'codex', 'claude']);
  for (const x of c.filter((y) => y.me === 'claude')) assert.ok(x.args.includes('--tools'), 'the one in charge cannot write'); assert.match(c[0].prompt, /Make a shop[\s\S]*You are in charge here, and Codex works for you[\s\S]*test -f part1\.txt/); assert.match(c[1].prompt, /Make a shop[\s\S]*Claude is in charge[\s\S]*TASK 1 of 2: Make the base\nWHAT: write base\.js/); assert.doesNotMatch(c[3].prompt, /Make a shop/, 'nothing is sent twice'); assert.match(c[2].prompt, /part1\.txt[\s\S]*The tests pass/); assert.match(c[5].prompt, /misses the empty case/); assert.match(c[6].prompt, /This was the last task/); assert.ok(c[6].prompt.includes('part2.txt') && !c[6].prompt.includes('+++ b/part1.txt'), 'it only sees this task');
  assert.deepEqual(events.find((e) => e.type === 'plan').tasks, ['Make the base', 'Finish it']); assert.deepEqual(events.filter((e) => e.type === 'task').map((e) => `${e.i}${e.state}`), ['0going', '0done', '1going', '1again', '1done']); const end = events.filter((e) => e.type === 'turn'); assert.equal(end.length, 1); assert.equal(end[0].text, 'Both parts are ready.'); assert.deepEqual(end[0].files.map((f) => f.file).sort(), ['part1.txt', 'part2.txt', 'redone.txt']);
  assert.deepEqual(git('log', '--format=%s', duo.branch).trim().split('\n'), ['Codex: Finish it', 'Codex: Finish it', 'Codex: Make the base', 'first']); const n = calls().length; await duo.send('What is this?', [], { lead: 'claude' }); assert.equal(calls().length, n + 1, 'a question is only answered'); assert.equal(events.filter((e) => e.type === 'turn').at(-1).text, 'It is a shop.'); await duo.send('@codex hi', [], { lead: 'claude' }); assert.equal(calls().at(-1).me, 'codex'); await duo.close();
});
test('the one in charge takes over when the other cannot, and may change the plan', unix, async () => {
  let l = lab({ FAKE_PICKY: '1' }); await l.duo.send('Make a shop', [], { lead: 'claude' }); let e = l.events.filter((x) => x.type === 'task' && x.i === 0); assert.deepEqual(e.map((x) => x.state), ['going', 'again', 'again', 'taken', 'done']); assert.equal(e.at(-1).by, 'claude'); assert.match(l.git('log', '--format=%s', l.duo.branch), /Claude: Make the base/); await l.duo.close();
  l = lab({ FAKE_BROKEN: 'codex' }); await l.duo.send('Make a shop', [], { lead: 'claude' }); assert.equal(l.events.filter((x) => x.type === 'trouble').every((x) => x.agent === 'codex' && x.out !== undefined), true); assert.deepEqual(l.events.filter((x) => x.type === 'task' && x.state === 'done').map((x) => x.by), ['claude', 'claude']); assert.equal(l.calls().filter((c) => c.me === 'codex').length, 1, 'it is not asked again'); assert.equal(l.events.filter((x) => x.type === 'turn').at(-1).text, 'I finished it myself.'); await l.duo.close();
  l = lab({ FAKE_REPLAN: '1' }); await l.duo.send('Make a shop', [], { lead: 'claude' }); assert.deepEqual(l.events.filter((x) => x.type === 'plan').at(-1).tasks, ['Make the base', 'Another way']); assert.match(l.calls()[3].prompt, /TASK 2 of 2: Another way/); await l.duo.close();
  l = lab({ FAKE_BROKEN: 'claude' }); await assert.rejects(l.duo.send('Make a shop', [], { lead: 'claude' }), /Nobody/); assert.equal(l.events.at(-1).type, 'idle'); delete l.duo.env.FAKE_BROKEN; await l.duo.again('claude'); assert.ok(l.events.some((x) => x.type === 'plan')); await l.duo.close();
  l = lab({ FAKE_HANG: '1' }); const p = l.duo.send('Slow', [], { lead: 'codex' }); setTimeout(() => l.duo.stop(), 900); await p; assert.equal(l.events.at(-1).stopped, true); await l.duo.close();
});
