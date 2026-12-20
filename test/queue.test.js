import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resumes } from '../src/core/limits.js';
import { asks, parts, percent, Queue } from '../src/core/queue.js';

const skip = process.platform === 'win32';

test('knows when the usage is back', () => {
  const now = new Date(2026, 11, 18, 22, 30).getTime(); const at = (...a) => new Date(...a).getTime() + 120_000; const h = 3_600_000;
  assert.equal(resumes('Claude AI usage limit reached|1797660000', now), 1797660000_000 + 120_000);
  assert.equal(resumes("You've hit your limit · resets 3am (America/Bogota)", now), at(2026, 11, 19, 3));
  assert.equal(resumes("You've hit your limit · resets 11:15pm", now), at(2026, 11, 18, 23, 15));
  assert.equal(resumes("You've hit your weekly limit · resets Dec 20, 3pm", now), at(2026, 11, 20, 15));
  assert.equal(resumes("You've hit your usage limit. Try again in 3 hours 12 minutes.", now), now + 3.2 * h + 120_000);
  assert.equal(resumes("You've hit your usage limit. Upgrade to Pro or try again in 2 days 5 hours.", now), now + 53 * h + 120_000);
  assert.equal(resumes("You've hit your usage limit. Try again at Jan 2nd, 2027 9:05 AM.", now), at(2027, 0, 2, 9, 5));
  assert.equal(resumes('usage limit reached', now), now + h / 2); assert.equal(resumes('API Error: 529 overloaded', now), now + 300_000);
  for (const x of ['not signed in', 'exit code 1', 'the file exceeds a line limit of the linter', 'Not logged in. Please run /login', '']) assert.equal(resumes(x, now), null, x);
});

function lab(extra = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'queue-')); const bin = path.join(dir, 'bin'); const root = path.join(dir, 'repo'); mkdirSync(bin); mkdirSync(root); const g = (...a) => execFileSync('git', a, { cwd: root }).toString().trim();
  for (const n of ['claude', 'codex']) { copyFileSync(new URL('./fake/agent.mjs', import.meta.url), path.join(bin, `${n}.mjs`)); writeFileSync(path.join(bin, n), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, `${n}.mjs`)}" "$@"\n`); chmodSync(path.join(bin, n), 0o755); }
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't'); writeFileSync(path.join(root, 'a.txt'), 'a\n'); g('add', '.'); g('commit', '-qm', 'first'); const log = path.join(dir, 'log'); writeFileSync(log, '');
  const { NODE_TEST_CONTEXT, ...mine } = process.env; const env = { ...mine, PATH: `${bin}:${process.env.PATH}`, FAKE_LOG: log, ...extra }; const file = path.join(dir, 'data', 'queue.json');
  const q = new Queue({ file, treeRoot: path.join(dir, 'trees'), env: () => env, patience: { margin: 200 } }); return { q, root, g, file, env, calls: () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
}

const MD = '# Shop\n\nA small shop that adds a thing and reads prices.'; const open1 = async (l, text = MD) => l.q.open(l.root, { name: 'CLAUDE.md', text }); const go = async (l, o) => { l.q.start(l.root, o); await l.q.going; return l.q.of(l.root); };

test('reads what the planner answers, however it dresses it up', () => {
  const r = parts('Here is the plan.\n**SAY:** Una tienda.\nSETUP: `npm install`\nTESTS: npm test\n\n### PART 1 | DONE | 1 | La base\nLo que hay.\n\n**PART 2 | todo | 3 | El carrito**\nCon total.\nY pruebas.\n'); assert.deepEqual([r.say, r.setup, r.tests], ['Una tienda.', 'npm install', 'npm test']); assert.deepEqual(r.parts.map((x) => [x.title, x.what, x.size, x.state, !!x.was]), [['La base', 'Lo que hay.', 1, 'done', true], ['El carrito', 'Con total.\nY pruebas.', 3, 'waiting', false]]);
  assert.equal(parts('SETUP: NONE').setup, ''); assert.deepEqual(parts('nothing').parts, []); assert.equal(asks('PART 1 | TODO | 1 | x'), null); assert.deepEqual(asks('**NOT ENOUGH:** falta todo\n\n**ASK 1 | ¿Quién?**\n- **Yo**\n- Todos\nASK 2 | ¿Qué guarda?'), { why: 'falta todo', list: [{ q: '¿Quién?', options: ['Yo', 'Todos'] }, { q: '¿Qué guarda?', options: [] }] });
});
test('the percentage counts what is done, moves inside a part, and keeps 100 for the end', () => {
  const p = (state, ...l) => ({ state, parts: l.map(([s, size, more]) => ({ state: s, size, ...more })) }); assert.equal(percent(null), 0); assert.equal(percent(p('going', ['done', 1], ['waiting', 3])), 25); const at = [0, 20, 200].map((acts) => percent(p('going', ['going', 1, { step: 0, acts }]))); assert.ok(at[0] === 0 && at[1] > 10 && at[2] > at[1] && at[2] < 60, at.join());
  assert.equal(percent(p('going', ['going', 1, { step: 2 }])), 85); assert.equal(percent(p('going', ['done', 1])), 99); assert.equal(percent(p('done', ['done', 1])), 100);
});
test('builds the project of a file, part on top of part, up to 100', { skip }, async () => {
  const l = lab(); const seen = []; l.q.on('change', () => { const p = l.q.of(l.root); if (p) seen.push(percent(p)); }); await open1(l); assert.throws(() => l.q.start('/nope', {}), /Drop your CLAUDE/); l.q.start(l.root, {}); assert.throws(() => l.q.start(l.root, {}), /already building/); await assert.rejects(open1(l), /Stop it/); await l.q.going;
  const p = l.q.of(l.root); assert.equal(p.state, 'done', JSON.stringify(p)); assert.equal(percent(p), 100); assert.deepEqual(p.parts.map((x) => x.state), ['done', 'done', 'done']); assert.ok(seen.includes(25) && seen.every((v, i) => !i || v >= seen[i - 1]), seen.join()); assert.equal(p.cmd, 'node --test'); assert.equal(p.say, 'A small shop.');
  assert.equal(p.parts[1].note, 'Built by Codex, checked by Claude. Every test passes.'); assert.equal(p.parts[2].note, 'Built by Codex. Every test passes.', 'a small one is left to its tests'); assert.equal(p.parts[2].base, p.parts[1].tip, 'each part starts where the one before ended'); const files = l.g('ls-tree', '-r', '--name-only', p.branch); assert.match(files, /codex\.js/); assert.match(files, /price\.mjs/);
  assert.equal(l.g('status', '--porcelain'), ''); assert.equal(l.g('log', '--oneline', 'main').split('\n').length, 1, 'nothing moved in the folder'); assert.equal(l.g('worktree', 'list').split('\n').length, 1); assert.equal(l.g('branch', '--list', 'sadnji/*').split('\n').length, 1); assert.match(await l.q.diff(l.root, p.parts[2].id), /Number/); assert.ok(p.tokens > 0);
  const calls = l.calls(); assert.equal(calls.filter((c) => /^Plan the work/.test(c.prompt)).length, 1); assert.equal(calls.filter((c) => /^A project was just built/.test(c.prompt)).length, 1); const one = calls.find((c) => /^Add a thing/.test(c.prompt)).prompt; assert.match(one, /part 2 of 3/); assert.match(one, /A small shop that adds a thing/); assert.match(one, /leave them for later: Read prices/); assert.match(one, /with tests for what it has to do/); assert.deepEqual(calls.map((c) => [c.me, c.prompt.split(/[\s,]/)[0]]), [['claude', 'Plan'], ['codex', 'Add'], ['claude', 'You'], ['codex', 'Read'], ['claude', 'A']], 'Claude is in charge and Codex builds'); assert.match(calls[2].prompt, /What Codex changed:\n<diff>[^]*codex\.js/); assert.ok(calls[2].args.includes('sonnet')); const args = (re) => calls.find((c) => re.test(c.prompt)).args.join(' '); assert.match(args(/^Add a thing/), /model_reasoning_effort="medium"/); assert.match(args(/^Read prices/), /model_reasoning_effort="low"/); assert.doesNotMatch(args(/^Plan the work/), /sonnet/);
  const again = await new Queue({ file: l.file }).load(); assert.equal(percent(again.of(l.root)), 100); await l.q.clear(l.root); assert.equal(l.g('branch', '--list', 'sadnji/*'), ''); assert.equal(l.q.of(l.root), null);
});
test('a file that says too little is not built: it asks first, and the answers go with it', { skip }, async () => {
  const l = lab(); await open1(l, 'Something vague'); let p = await go(l); assert.equal(p.state, 'waiting'); assert.equal(percent(p), 0); assert.equal(p.parts.length, 0); assert.deepEqual(p.ask.list.map((x) => x.q), ['Who uses it?', 'What does it keep?']); assert.equal(l.calls().length, 1, 'nobody built anything'); assert.throws(() => l.q.start(l.root, {}), /Answer the questions/);
  await l.q.answer(l.root, ['Everyone']); await assert.rejects(l.q.answer(l.root, []), /nothing to answer/); p = await go(l); assert.equal(p.state, 'done'); const plan = l.calls().filter((c) => /^Plan the work/.test(c.prompt))[1].prompt; assert.match(plan, /Who uses it\?\n {2}Everyone/); assert.match(plan, /What does it keep\?\n {2}Notes/); assert.doesNotMatch(plan, /NOT ENOUGH/); assert.match(l.calls().find((c) => /^Add a thing/.test(c.prompt)).prompt, /Who uses it/);
});
test('what is missing at the end becomes another part', { skip }, async () => { const l = lab({ FAKE_MISSING: '1' }); await open1(l); const p = await go(l, { who: 'codex' }); assert.equal(p.state, 'done'); assert.deepEqual(p.parts.map((x) => x.title).slice(-1), ['What was forgotten']); assert.deepEqual([...new Set(l.calls().map((c) => c.me))], ['codex']); });
test('when one runs out of usage, the other finishes what it began', { skip }, async () => {
  const l = lab({ FAKE_LIMIT: 'codex:once' }); await open1(l); const p = await go(l); assert.equal(p.state, 'done', JSON.stringify(p)); assert.equal(p.parts[1].note, 'Built by Codex and Claude. Every test passes.'); const files = l.g('ls-tree', '-r', '--name-only', p.parts[1].tip); assert.match(files, /half\.txt/); assert.match(files, /claude\.js/); assert.match(l.calls().filter((c) => /^Add a thing/.test(c.prompt))[1].prompt, /Someone else began this part/); assert.match(await l.q.diff(l.root, p.parts[1].id), /half\.txt/);
});
test('with nobody else free it waits, then finishes the same part', { skip }, async () => {
  const l = lab({ FAKE_LIMIT: 'codex:once' }); const seen = new Set(); l.q.on('change', () => l.q.of(l.root)?.parts.forEach((x) => seen.add(`${x.now}${x.until ? ' until' : ''}`))); const p0 = await open1(l); Object.assign(p0, { read: true, checked: true, cmd: 'true', parts: [{ id: 'a', title: 'Add a thing', what: '', size: 1, state: 'waiting' }] }); const p = await go(l, { who: 'codex' }); assert.equal(p.state, 'done', JSON.stringify(p)); assert.ok(seen.has('Codex is out of usage until'), [...seen].join()); assert.equal(l.calls().length, 2);
});
test('what the one in charge sees goes back once, to whoever built it', { skip }, async () => {
  const l = lab({ FAKE_SEES: '1' }); const seen = new Set(); l.q.on('change', () => l.q.of(l.root)?.parts.forEach((x) => seen.add(x.now))); await open1(l); const p = await go(l); assert.equal(p.state, 'done', JSON.stringify(p)); assert.ok(seen.has('Claude is checking it') && seen.has('Codex is fixing what Claude saw'), [...seen].join()); const c = l.calls().filter((x) => /^Add a thing/.test(x.prompt)); assert.deepEqual(c.map((x) => x.me), ['codex', 'codex']); assert.match(c[1].prompt, /Claude, who is in charge[^]*it forgets the empty case/); assert.doesNotMatch(c[1].prompt, /VERDICT/); assert.equal(l.calls().filter((x) => /^You are in charge/.test(x.prompt)).length, 1);
  const m = lab(); await open1(m); await go(m, { lead: 'codex' }); assert.deepEqual(m.calls().map((x) => x.me), ['codex', 'claude', 'codex', 'claude', 'codex']); const w = m.calls()[1].args; assert.ok(w.includes('sonnet') && w.includes('--strict-mcp-config'));
});
test('a model the user chose is respected', { skip }, async () => { const l = lab(); l.q.models = () => ({ claude: 'opus', codex: 'gpt-x' }); await open1(l); await go(l); const c = l.calls().filter((x) => !/^(Plan|A project)/.test(x.prompt)); assert.ok(c.every((x) => x.args.includes(x.me === 'claude' ? 'opus' : 'gpt-x') && !x.args.join().includes('effort'))); });
test('stopping keeps what was finished, and it carries on from there', { skip }, async () => {
  const l = lab(); await open1(l); l.q.start(l.root, {}); await new Promise((ok) => l.q.on('change', () => l.q.of(l.root)?.parts[2]?.state === 'going' && ok())); await l.q.stop(); let p = l.q.of(l.root); assert.deepEqual(p.parts.map((x) => x.state), ['done', 'done', 'waiting']); assert.equal(p.state, 'waiting'); assert.equal(percent(p), 75); const { tip } = p; l.g('merge', '-q', p.branch); p = await go(l); assert.equal(p.state, 'done'); assert.equal(p.parts[2].base, tip, 'on the folder, which has the part before'); assert.equal(l.calls().filter((c) => /^Plan the work/.test(c.prompt)).length, 1);
});
test('a part whose tests do not pass gets a second go, then it waits for you', { skip }, async () => {
  const l = lab({ FAKE_TESTS: 'false' }); await open1(l); let p = await go(l); assert.equal(p.parts[1].state, 'check', JSON.stringify(p.parts[1])); assert.equal(p.parts[2].state, 'waiting'); assert.match(p.why, /could not fix it/); assert.equal(p.branch, null); const two = l.calls().filter((c) => /^Add a thing/.test(c.prompt)); assert.deepEqual(two.map((c) => c.me), ['codex', 'codex', 'claude'], 'the one in charge comes in at the end'); assert.doesNotMatch(two[2].args.join(), /sonnet/); assert.match(two[1].prompt, /that command does not pass\. Find out why/); assert.match(await l.q.diff(l.root, p.parts[1].id), /codex\.js/);
  await l.q.accept(l.root); assert.equal(p.parts[1].state, 'done'); assert.ok(p.branch); p = await go(l, { cmd: 'true' }); assert.equal(p.state, 'done');
});
test('says why when nobody can read it, and when there is nothing to build', { skip }, async () => {
  const l = lab({ FAKE_BROKEN: 'claude' }); await open1(l); let p = await go(l, { who: 'claude' }); assert.match(p.why, /not signed in/); assert.equal(p.state, 'waiting'); p = await go(l); assert.equal(p.state, 'done', p.why); // the other one can
  const m = lab({ FAKE_NOPLAN: '1' }); await open1(m); p = await go(m); assert.match(p.why, /did not find what to build/); await assert.rejects(m.q.open(m.root, { name: 'x', text: ' ' }), /empty/); assert.throws(() => m.q.start(m.root, { who: 'nobody' }), /who builds/);
});
test('the list of the versions before is kept as parts', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'queue-')); const file = path.join(dir, 'queue.json'); writeFileSync(file, JSON.stringify([{ id: 'a', root: '/w', text: 'Add a thing', state: 'waiting' }, { id: 'b', root: '/w', text: 'Old', state: 'done' }])); const q = await new Queue({ file }).load(); assert.deepEqual(q.of('/w').parts.map((x) => x.title), ['Add a thing']); assert.equal(q.of('/w').read, true);
});
