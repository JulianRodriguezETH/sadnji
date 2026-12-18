import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Mixer, isTest } from '../src/core/mixer.js';
import { defaults } from '../src/core/fader.js';

// A real repo with two versions of "add a limit". Each passes its own tests and
// fails the other's. One mix passes both.
function lab() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'mixer-')); const root = path.join(dir, 'repo'); mkdirSync(root);
  const git = (...a) => execFileSync('git', a, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString(); const put = (f, t) => { mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); writeFileSync(path.join(root, f), t); };
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  put('package.json', '{"type":"module"}'); put('.gitignore', 'node_modules/\n'); put('login.js', 'export const key = () => "ip";\n'); put('server.js', 'export const proxy = false;\n'); put('routes.js', 'export const cap = 0;\n'); put('old.js', 'x\n'); put('shared.txt', 'one\ntwo\nthree\nfour\nfive\nsix\nseven\n'); git('add', '.'); git('commit', '-qm', 'first');
  const version = (fn) => { fn(); git('add', '-A'); const t = git('write-tree').trim(); git('reset', '-q', '--hard'); git('clean', '-fdq'); return t; };
  const T = (body) => `import test from 'node:test';import assert from 'node:assert';\n${body}`;
  const claude = version(() => { put('login.js', 'export const key = () => "ip+email";\n'); put('shared.txt', 'ONE\ntwo\nthree\nfour\nfive\nsix\nseven\n'); put('test/claude.test.js', T(`import {key} from '../login.js';import {cap} from '../routes.js';test('office',()=>assert.ok(key()==='ip+email'&&!cap));`)); });
  const codex = version(() => { put('server.js', 'export const proxy = true;\n'); put('routes.js', 'export const cap = 5; // per ip\nexport const more = 1;\n'); put('shared.txt', 'one\ntwo\nthree\nfour\nfive\nsix\nSEVEN\n'); rmSync(path.join(root, 'old.js')); put('test/codex.test.js', T(`import {proxy} from '../server.js';import {cap} from '../routes.js';import {key} from '../login.js';test('proxy',()=>assert.ok(proxy&&(cap||key()==='ip+email')));`)); });
  return { dir, root, git, put, m: new Mixer({ root, head: git('rev-parse', 'HEAD').trim(), trees: { claude, codex }, dir: path.join(dir, 'wt'), env, message: 'Add a limit' }) };
}
const CMD = 'node --test';
const { NODE_TEST_CONTEXT, ...env } = process.env; // or the inner test run skips itself and always passes

test('finds the one mix that passes both agents’ tests', async () => {
  const l = lab(); const stems = await l.m.open();
  assert.deepEqual(stems.map((s) => [s.file, s.by]), [['login.js', 'claude'], ['old.js', 'codex'], ['routes.js', 'codex'], ['server.js', 'codex'], ['shared.txt', 'both'], ['test/claude.test.js', 'claude'], ['test/codex.test.js', 'codex']]);
  assert.deepEqual((await l.m.check(defaults(stems, 0), CMD)).suites, { claude: true, codex: false }, 'Claude alone fails Codex’s tests');
  assert.deepEqual((await l.m.check(defaults(stems, 1), CMD)).suites, { claude: false, codex: true }, 'Codex alone fails Claude’s tests');
  const steps = []; const b = await l.m.best(CMD, (s) => steps.push(s)); assert.equal(b.pass, true); assert.ok(steps.length === b.tried && b.passed < b.tried);
  assert.equal(b.pick['login.js'], 'claude'); assert.equal(b.pick['server.js'], 'codex'); assert.equal(b.pick['routes.js'], 'claude');
  const br = await l.m.keep(b.pick, 'mix/1'); const files = l.git('ls-tree', '-r', '--name-only', br).trim().split('\n');
  assert.ok(files.includes('test/claude.test.js') && files.includes('test/codex.test.js'), 'both sets of tests are kept'); assert.equal(l.git('show', `${br}:server.js`).trim(), 'export const proxy = true;');
  assert.equal(l.git('status', '--porcelain'), ''); assert.equal(l.git('worktree', 'list').trim().split('\n').length, 1); assert.equal(existsSync(path.join(l.dir, 'wt')), false);
});
test('edits to different parts of one file can both stay', async () => {
  const l = lab(); const stems = await l.m.open(); assert.equal(stems.find((s) => s.file === 'shared.txt').both, true);
  const t = await l.m.tree({ ...defaults(stems, 0), 'shared.txt': 'both' }); assert.match(l.git('show', `${t}:shared.txt`), /^ONE[\s\S]*SEVEN\n$/);
  const gone = await l.m.tree(defaults(stems, 1)); assert.doesNotMatch(l.git('ls-tree', '-r', '--name-only', gone), /old\.js/, 'a deletion is a choice too'); await l.m.close();
});
test('the fader ends are the two versions, exactly', async () => {
  const l = lab(); const stems = await l.m.open(); assert.equal(await l.m.tree(defaults(stems, 0), 'claude'), l.m.trees.claude); assert.equal(await l.m.tree(defaults(stems, 1), 'codex'), l.m.trees.codex); await l.m.close();
});
test('each mix is tested once, with the project’s packages, and can be stopped', { skip: process.platform === 'win32' }, async () => {
  const l = lab(); l.put('node_modules/dep/index.js', 'ok'); const stems = await l.m.open(); const cmd = `test -f node_modules/dep/index.js && echo x >> ${l.dir}/count`;
  const a = await l.m.check(defaults(stems, 0), cmd); assert.equal(a.pass, true); await l.m.check(defaults(stems, 0), cmd); assert.equal(execFileSync('wc', ['-l', `${l.dir}/count`]).toString().trim().split(' ')[0], '2');
  const p = l.m.best('sleep 30'); setTimeout(() => l.m.stop(), 300); await assert.rejects(p, /Stopped/); await l.m.close(); assert.deepEqual(readdirSync(l.dir).sort(), ['count', 'repo']);
});
test('odd file names and bad picks', async () => {
  const l = lab(); await l.m.open(); await assert.rejects(l.m.tree({ 'login.js': '../../etc' }), /Bad mix/); await l.m.close();
  assert.ok(isTest('src/a.test.ts') && isTest('tests/x.py') && isTest('a/b_test.go') && !isTest('src/latest.js') && !isTest('src/contest/a.js'));
});
test('the audit only reports what the mix adds', async () => {
  const l = lab(); const stems = await l.m.open(); const look = async (d) => ({ ran: ['x'], findings: readdirSync(d).filter((f) => f.endsWith('.js') && (f === 'old.js' || readFileSync(path.join(d, f), 'utf8').includes('per ip'))).map((f) => ({ key: f })) });
  assert.deepEqual((await l.m.audit(defaults(stems, 0), look)).added, [], 'old.js was already there'); assert.deepEqual((await l.m.audit(defaults(stems, 1), look)).added, [{ key: 'routes.js' }]); await l.m.close();
});
