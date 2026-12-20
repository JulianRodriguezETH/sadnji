import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resumes } from '../src/core/limits.js';
import { Queue } from '../src/core/queue.js';
import { split } from '../src/core/split.js';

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

test('a pasted list becomes one task for each point', () => {
  assert.deepEqual(split('Fix the login'), ['Fix the login']); assert.deepEqual(split('- one\n- two\n  with more\n\n- [ ] three'), ['one', 'two\n  with more', 'three']); assert.deepEqual(split('1. a\n2) b'), ['a', 'b']);
  assert.deepEqual(split('Do this:\n- keep x\n- keep y'), ['Do this:\n- keep x\n- keep y']); assert.deepEqual(split('- only one'), ['- only one']); assert.deepEqual(split(' \n '), []);
});

function lab(extra = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'queue-')); const bin = path.join(dir, 'bin'); const root = path.join(dir, 'repo'); mkdirSync(bin); mkdirSync(root); const g = (...a) => execFileSync('git', a, { cwd: root }).toString().trim();
  for (const n of ['claude', 'codex']) { copyFileSync(new URL('./fake/agent.mjs', import.meta.url), path.join(bin, `${n}.mjs`)); writeFileSync(path.join(bin, n), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, `${n}.mjs`)}" "$@"\n`); chmodSync(path.join(bin, n), 0o755); }
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't'); writeFileSync(path.join(root, 'a.txt'), 'a\n'); g('add', '.'); g('commit', '-qm', 'first'); const log = path.join(dir, 'log'); writeFileSync(log, '');
  const { NODE_TEST_CONTEXT, ...mine } = process.env; const env = { ...mine, PATH: `${bin}:${process.env.PATH}`, FAKE_LOG: log, ...extra }; const file = path.join(dir, 'data', 'queue.json');
  const q = new Queue({ file, treeRoot: path.join(dir, 'trees'), env: () => env, patience: { margin: 200 } }); return { q, root, g, file, env, calls: () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
}

test('does one after another, each on its own branch, and settles what clashes', { skip }, async () => {
  const l = lab(); await l.q.add(l.root, '- Add a thing\n- Read prices such as $15 and $1.50\n- Add another'); l.q.start(l.root, { cmd: 'node --test', max: 2 }); assert.throws(() => l.q.start(l.root, { cmd: 'x' }), /already going/); await l.q.going;
  const [a, b, c] = l.q.list(l.root); assert.equal(a.state, 'done', JSON.stringify(a)); assert.match(a.note, /Claude's version\. Your tests pass, but neither/); assert.match(await l.q.diff(a.id), /claude\.js/); assert.equal(b.state, 'done', JSON.stringify(b)); assert.match(b.note, /disagreed on 3 points\. Settled/); assert.equal(b.rulings.filter((r) => !r.keep).length, 1); assert.ok(b.learned.length); assert.equal(c.state, 'waiting', 'no more than two');
  assert.notEqual(a.branch, b.branch); assert.match(await l.q.diff(b.id), /isNaN/); assert.equal(l.g('status', '--porcelain'), ''); assert.equal(l.g('rev-parse', 'HEAD'), a.base, 'nothing moved in the folder'); assert.equal(l.g('worktree', 'list').split('\n').length, 1); assert.ok(a.tokens > 0);
  const again = await new Queue({ file: l.file }).load(); assert.deepEqual(again.items.map((x) => x.state), ['done', 'done', 'waiting']); await l.q.remove(a.id); assert.ok(!l.g('branch').includes(a.branch));
});
test('says so when a test of yours is gone', { skip }, async () => {
  const l = lab(); mkdirSync(path.join(l.root, 'test')); writeFileSync(path.join(l.root, 'test/price.test.mjs'), "import test from 'node:test';\ntest('mine', () => {});\n"); l.g('add', '.'); l.g('commit', '-qm', 'tests');
  await l.q.add(l.root, 'Read prices such as $15 and $1.50'); l.q.start(l.root, { cmd: 'node --test' }); await l.q.going; const [x] = l.q.items; assert.equal(x.state, 'check', JSON.stringify(x)); assert.match(x.note, /It took out a test you had: mine\./);
});
test('waits when the usage runs out, then finishes the same task', { skip }, async () => {
  const l = lab({ FAKE_LIMIT: 'claude:once' }); const seen = new Set(); l.q.on('change', () => l.q.items.forEach((x) => seen.add(`${x.now}${x.until ? ' until' : ''}`))); await l.q.add(l.root, 'Add a thing'); l.q.start(l.root, { cmd: 'true' }); await l.q.going;
  const [x] = l.q.items; assert.equal(x.state, 'done', JSON.stringify(x)); assert.ok(seen.has('Claude is out of usage until'), [...seen].join()); const mine = l.calls().filter((c) => c.me === 'claude'); assert.equal(mine.length, 2); assert.match(mine[1].prompt, /cut off by a usage limit/); assert.match(l.g('ls-tree', '--name-only', x.branch), /half\.txt/); assert.equal(l.calls().filter((c) => c.me === 'codex').length, 1, 'the other one does not start over');
});
test('stopping puts the task back, and a wait can be cut short', { skip }, async () => {
  const l = lab({ FAKE_LIMIT: 'claude:once' }); l.q.patience = { margin: 600_000 }; await l.q.add(l.root, 'Add a thing'); l.q.start(l.root, { cmd: 'true' }); await new Promise((ok) => l.q.on('change', () => l.q.items[0].until && ok())); const at = Date.now(); await l.q.stop(); assert.ok(Date.now() - at < 5000); assert.equal(l.q.items[0].state, 'waiting'); assert.equal(l.q.items[0].until, null); assert.equal(l.g('worktree', 'list').split('\n').length, 1);
});
test('what fails is marked, and the same problem twice stops the night', { skip }, async () => {
  const l = lab({ FAKE_BROKEN: 'claude' }); await l.q.add(l.root, 'Add a thing'); l.q.start(l.root, { cmd: 'false' }); await l.q.going; const [x] = l.q.items; assert.equal(x.state, 'check'); assert.match(x.note, /Only Codex's version\. Its tests do not pass\..*not signed in/); assert.ok(l.g('branch').includes(x.branch)); assert.equal(l.q.why, null);
  l.env.PATH = path.dirname(process.execPath) + ':/usr/bin:/bin'; await l.q.add(l.root, '- one\n- two\n- three'); l.q.start(l.root, { cmd: 'true' }); await l.q.going; assert.deepEqual(l.q.items.map((y) => y.state), ['check', 'failed', 'failed', 'waiting']); assert.match(l.q.why, /two tasks in a row/); assert.match(l.q.items[1].note, /not installed/);
  await l.q.again(l.q.items[1].id); assert.deepEqual(l.q.items.map((y) => y.title), ['Add a thing', 'two', 'three', 'one']); assert.equal(l.q.items[3].state, 'waiting');
});
test('one of them alone, a time limit, and who is doing what', { skip }, async () => {
  const l = lab(); const steps = new Set(); l.q.on('change', () => l.q.items.forEach((x) => x.team && steps.add(`${x.step} ${Object.keys(x.team)}`))); await l.q.add(l.root, '- Add a thing\n- Add another'); l.q.start(l.root, { cmd: 'true', who: 'codex', max: 1 }); await l.q.going;
  const [a, b] = l.q.items; assert.equal(a.state, 'done', JSON.stringify(a)); assert.match(a.note, /^Codex's version\. Every test passes\./); assert.equal(a.team, null); assert.equal(b.state, 'waiting'); assert.deepEqual([...new Set(l.calls().map((c) => c.me))], ['codex']); assert.ok(steps.has('0 codex') && steps.has('2 codex'), [...steps].join());
  await l.q.add(l.root, 'A third'); l.q.start(l.root, { cmd: 'true', who: 'claude', hours: 0.0001 }); await l.q.going; assert.deepEqual(l.q.items.map((x) => x.state), ['done', 'done', 'waiting']); assert.equal(l.q.late, true); assert.throws(() => l.q.start(l.root, { cmd: 'true', who: 'nobody' }), /who builds/);
});
