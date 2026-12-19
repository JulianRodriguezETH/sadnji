import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beside, decide, learn, lessons, names, touched, votes, without } from '../src/core/court.js';
import { Run } from '../src/core/runner.js';
import { git } from '../src/core/git.js';

test('reads the votes, and only clear ones', () => {
  const v = votes('thinking\nPOINT 1: KEEP | TASK | porque lo pide\n**POINT 2: DROP | SENSE | nobody asked**\nPOINT 9: KEEP | TASK | no such point\nPOINT 3: maybe', 3); assert.deepEqual(v[0], { keep: true, on: 'task', why: 'porque lo pide' }); assert.deepEqual([v[1].keep, v[1].on, v[1].why], [false, 'sense', 'nobody asked']); assert.equal(v[2], undefined); assert.equal(v.length, 2);
});
test('the task weighs more than taste, a tie is left open, and the user wins', () => {
  const p = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id })); const y = (on) => ({ keep: true, on, why: 'y' }); const n = (on) => ({ keep: false, on, why: 'n' });
  assert.deepEqual(decide(p, [[y('task'), y('sense'), y('sense'), y('task')], [n('sense'), n('sense'), y('project'), y('task')]], { d: false }).map((x) => [x.keep, x.by]), [[true, 'one'], [null, 'mix'], [true, 'both'], [false, 'you']]);
});
test('the reasons and the memory make sense on their own', () => {
  const p = [{ id: 'a', name: 'empty text', code: "test('empty text', () => assert.equal(price(''), NaN));" }, { id: 'b', name: 'empty text', code: "test('empty text', () => {\n  assert.equal(price(''), null);\n});" }, { id: 'c', name: 'words' }];
  const v = (keep, why) => ({ keep, on: 'task', why }); const r = decide(p, [[v(false, 'It clashes with points 2 and 3, and point 9.'), v(true, 'null, as in the project'), undefined]]);
  assert.equal(r[0].why, 'It clashes with "empty text" and "words", and 9.'); const l = lessons(r); assert.deepEqual(l, ["Yes: empty text. null, as in the project [assert.equal(price(''), null);]"]);
  assert.deepEqual(learn(['No: empty text. old', 'Yes: other. x'], l), ['Yes: other. x', ...l]);
});
test('takes one test out, or says it cannot', () => {
  const js = "import x;\n\ntest('a', () => {\n  if (1) {\n    one();\n  }\n});\n\ntest('b \\'q\\'', () => {\n  two();\n});\ntest('c', () => three());\n"; assert.deepEqual(names(js), ['a', "b 'q'", 'c']); assert.deepEqual(names(without(js, 'a')), ["b 'q'", 'c']); assert.doesNotMatch(without(js, 'a'), /one|if/); assert.deepEqual(names(without(js, 'c')), ['a', "b 'q'"]); assert.deepEqual(names(without(js, "x > b 'q'")), ['a', 'c']); assert.equal(without(js, 'zz'), null); assert.equal(without(`${js}${js}`, 'a'), null);
  const py = '@mark\ndef test_a():\n    one()\n\n    two()\n\ndef test_b():\n    pass\n'; assert.equal(without(py, 'test_a').trim(), 'def test_b():\n    pass'); assert.deepEqual([beside('test/n.test.js'), beside('a/test_x.py'), beside('x_test.go'), beside('test/a.js')], ['test/n.2.test.js', 'a/test_x_2.py', null, 'test/a.2.js']);
});
test('notices a test that had to stay', () => {
  const was = ["test('a', () => {\n  one();\n});\ntest('b', () => {});"]; const p = [{ name: 'a', keep: true, code: "test('a', () => {\n  one();\n});" }, { name: 'b', keep: false }]; assert.deepEqual(touched(was, ["test('a', () => {\n    one();\n});"], p), []); assert.deepEqual(touched(was, ["test('a', () => {\n  zero();\n});"], p), ['a']); assert.deepEqual(touched(was, [''], p), ['a']);
});

// Two versions that cannot be mixed: one refuses cents without zeros, the other takes them.
function shop(how) {
  const d = mkdtempSync(path.join(os.tmpdir(), 'court-')); const root = path.join(d, 'repo'); const bin = path.join(d, 'bin'); mkdirSync(root); mkdirSync(bin); const g = (...a) => execFileSync('git', a, { cwd: root }).toString().trim();
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 'a@a'); g('config', 'user.name', 'a'); writeFileSync(path.join(root, 'package.json'), '{"type":"module"}'); g('add', '.'); g('commit', '-qm', 'x');
  const t = (name, body) => `test('${name}', () => {\n  ${body}\n});\n`; const head = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { read } from '../read.js';\n\n";
  const side = { claude: ['export const read = (s) => Number(s.slice(1));\n', t('reads $15', "assert.equal(read('$15'), 15);") + t('reads $1.50', "assert.equal(read('$1.50'), 1.5);")], codex: ["export const read = (s) => { if (!/^\\\\$\\\\d+\\\\.\\\\d\\\\d$/.test(s)) throw new Error('bad'); return Number(s.slice(1)); };\n", t('refuses $15', "assert.throws(() => read('$15'));") + t('refuses words', "assert.throws(() => read('$abc'));")] };
  const log = path.join(d, 'log'); writeFileSync(log, '');
  for (const me of ['claude', 'codex']) {
    writeFileSync(path.join(bin, `${me}.mjs`), `import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'; let p = ''; for await (const c of process.stdin) p += c; let text = 'done'; const how = ${JSON.stringify(how)};
const job = p.includes('Rule on each one') ? 'court' : p.includes('Make the ruling true') ? 'settle' : p.includes('had to stay') ? 'restore' : p.includes('test command failed') ? 'again' : 'build'; appendFileSync(${JSON.stringify(log)}, JSON.stringify({ me: '${me}', job, p }) + '\\n');
if (job === 'court') { if (how.silent?.includes('${me}')) process.exit(1); text = [...p.matchAll(/^POINT (\\d+): "(.+)"$/gm)].map(([, n, name]) => 'POINT ' + n + ': ' + (how.${me}(name) ?? 'KEEP | SENSE | fine')).join('\\n'); }
else if (job === 'build') { mkdirSync('test', { recursive: true }); writeFileSync('read.js', ${JSON.stringify(side[me][0]).replace(/\\\\\\\\/g, '\\\\')}); writeFileSync('test/read.test.js', ${JSON.stringify(head + side[me][1])}); }
else if (job === 'settle' && how.cheat) writeFileSync('test/read.2.test.js', ''); else if (job === 'restore') { writeFileSync('test/read.2.test.js', how.was); writeFileSync('read.js', how.code); } else writeFileSync('read.js', how.code);
console.log(JSON.stringify(${me === 'claude' ? "{ type: 'result', subtype: 'success', result: text, session_id: 'claude-session-1' }" : "{ type: 'item.completed', item: { type: 'agent_message', text } }"})); ${me === 'codex' ? "console.log(JSON.stringify({ type: 'turn.completed', usage: {} }));" : ''}\n`.replace(JSON.stringify(how), `{ ${Object.entries(how).map(([k, v]) => `${k}: ${typeof v === 'function' ? v.toString() : JSON.stringify(v)}`).join(', ')} }`));
    writeFileSync(path.join(bin, me), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, `${me}.mjs`)}" "$@"\n`); chmodSync(path.join(bin, me), 0o755);
  }
  const { NODE_TEST_CONTEXT, ...env } = process.env; const run = new Run({ project: root, prompt: 'Lee precios como $15', cables: [['in', 'claude'], ['in', 'codex'], ['claude', 'out'], ['codex', 'out']], rounds: 1, testCmd: '', treeRoot: path.join(d, 'trees'), env: { ...env, PATH: `${bin}:${env.PATH}` }, rules: how.rules }); const seen = []; run.on('event', (e) => seen.push(e));
  return { run, root, g, seen, log: () => readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) };
}
const CODE = "export const read = (s) => { const n = Number(s.slice(1)); if (Number.isNaN(n)) throw new Error('bad'); return n; };\n"; const skip = process.platform === 'win32'; const cmd = 'node --test';
const start = async (s) => { await s.run.start(); assert.equal(s.seen.at(-1).type, 'done', JSON.stringify(s.seen.at(-1))); const b = await s.run.mixer.best(cmd); assert.equal(b.pass, false, 'no mix passes'); return b; };
const drops = (name) => (name === 'refuses $15' ? 'DROP | TASK | la tarea pide leer $15' : 'KEEP | TASK | la tarea lo pide');

test('a contradiction is ruled on and the result passes every test that counts', { skip }, async () => {
  const s = shop({ claude: drops, codex: drops, code: CODE, rules: ['Yes: old rule'] }); await start(s); s.seen.length = 0; const r = await s.run.settle(cmd); assert.equal(r.pass, true); assert.deepEqual(Object.fromEntries(r.points.map((p) => [p.name, p.keep])), { 'refuses $15': false, 'reads $15': true, 'refuses words': true }); assert.equal(r.points.find((p) => !p.keep).why, 'la tarea pide leer $15');
  const calls = s.log(); assert.equal(calls.filter((c) => c.job === 'court').length, 2); for (const c of calls.filter((x) => x.job === 'court')) { assert.doesNotMatch(c.p, /Claude|Codex/, 'nobody learns who wrote what'); assert.match(c.p, /old rule/); } assert.match(calls[0].p, /old rule/); assert.deepEqual(s.seen.map((e) => e.type).filter((t) => t !== 'court'), [], 'the rest of the screen stays still');
  const m = s.run.mixer; assert.equal((await m.check(r.pick, cmd)).settled, true); assert.match((await m.look(r.pick)).text, /isNaN/); assert.deepEqual(s.run.lessons().filter((l) => l.startsWith('No')), ["No: refuses $15. la tarea pide leer $15 [assert.throws(() => read('$15'));]"]); const n = s.log().length;
  await m.keep(r.pick, 'kept'); s.g('checkout', '-q', 'kept'); assert.deepEqual(s.g('ls-files').split('\n').sort(), ['package.json', 'read.js', 'test/read.2.test.js', 'test/read.test.js']); assert.doesNotMatch(readFileSync(path.join(s.root, 'test/read.2.test.js'), 'utf8'), /refuses \$15/); const { NODE_TEST_CONTEXT, ...env } = process.env; execFileSync('node', ['--test'], { cwd: s.root, env }); assert.equal(s.log().length, n); s.run.mixer = null; await s.run.cleanup(); assert.equal((await git(s.root, 'worktree', 'list')).trim().split('\n').length, 1);
});
test('it runs without a model when the ruling alone is enough, and a flip does not ask again', { skip }, async () => {
  const keep = (name) => (name === 'reads $15' ? 'DROP | TASK | sin centavos no vale' : 'KEEP | TASK | lo pide'); const s = shop({ claude: keep, codex: keep, code: CODE }); await start(s); const r = await s.run.settle(cmd); assert.equal(r.pass, true); assert.equal(r.by, null); assert.deepEqual(s.log().map((c) => c.job).filter((j) => j !== 'build'), ['court', 'court']);
  const flip = await s.run.settle(cmd, Object.fromEntries(r.points.filter((p) => /\$15/.test(p.name)).map((p) => [p.id, !p.keep]))); assert.equal(flip.pass, true); assert.equal(flip.points.find((p) => p.name === 'reads $15').by, 'you'); assert.equal(s.log().filter((c) => c.job === 'court').length, 2); await s.run.cleanup();
});
test('a test that had to stay cannot be deleted to win', { skip }, async () => {
  const was = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { read } from '../read.js';\n\ntest('refuses words', () => {\n  assert.throws(() => read('$abc'));\n});\n"; const s = shop({ claude: drops, codex: drops, code: CODE, cheat: true, was }); await start(s); const r = await s.run.settle(cmd); assert.ok(s.log().some((c) => c.job === 'restore' && /refuses words/.test(c.p))); assert.equal(r.pass, true); await s.run.cleanup();
});
test('one of them can be missing; with neither, nothing is lost', { skip }, async () => {
  const s = shop({ claude: drops, codex: drops, code: CODE, silent: ['codex'] }); await start(s); const r = await s.run.settle(cmd); assert.equal(r.pass, true); assert.equal(r.points[0].by, 'one'); await s.run.cleanup();
  const z = shop({ claude: drops, codex: drops, code: CODE, silent: ['claude', 'codex'] }); const b = await start(z); await assert.rejects(z.run.settle(cmd), /stopped early/); assert.equal((await z.run.mixer.check(b.pick, cmd)).pass, false); const p = z.run.settle(cmd); setTimeout(() => z.run.hold(), 30); await assert.rejects(p, /Stopped/); assert.ok((await z.run.mixer.look(b.pick)).text); await z.run.cleanup();
});
