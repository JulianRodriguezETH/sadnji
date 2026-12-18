import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { around, failed } from '../src/core/clash.js';
import { Mixer } from '../src/core/mixer.js';

test('reads the failed tests of each runner', () => {
  assert.deepEqual(failed('not ok 1 - miles\n    not ok 2 - cero # time=1\nok 3 - bien\nnot ok 4 - /x/a.test.js'), ['miles', 'cero']); assert.deepEqual(failed('\x1b[31m✖ rechaza "$1234" (0.4ms)\x1b[39m\n✖ failing tests:\n✖ rechaza "$1234" (0.4ms)'), ['rechaza "$1234"']);
  assert.deepEqual(failed('  ✕ adds (3 ms)\n   × src > sub 2ms'), ['adds', 'src > sub']); assert.deepEqual(failed('FAILED tests/test_a.py::test_zero - assert 1\n--- FAIL: TestSum (0.00s)\ntest math::adds ... FAILED'), ['test_zero', 'TestSum', 'math::adds']); assert.deepEqual(failed('boom'), []);
});
test('shows only that test', () => {
  const t = "import x;\n\ntest('a', () => {\n  one();\n});\n\ntest('b', () => {\n  two();\n});\n"; assert.equal(around(t, 'a'), "test('a', () => {\n  one();\n});"); assert.equal(around('def test_z():\n    assert 1\n\ndef test_y():\n    pass', 'test_z'), 'def test_z():\n    assert 1'); assert.equal(around(t, 'zz'), '');
});
test('each version meets the other’s tests', { skip: process.platform === 'win32' }, async () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'clash-')); const g = (...a) => execFileSync('git', a, { cwd: d }).toString().trim(); g('init', '-q'); g('config', 'user.email', 'a@a'); g('config', 'user.name', 'a'); writeFileSync(path.join(d, 'package.json'), '{"type":"module"}'); g('add', '.'); g('commit', '-qm', 'x'); const head = g('rev-parse', 'HEAD'); mkdirSync(path.join(d, 'test'));
  const side = (code, name, body) => { writeFileSync(path.join(d, 'n.js'), code); writeFileSync(path.join(d, 'test/n.test.js'), `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { n } from '../n.js';\n\ntest('${name}', () => {\n  ${body}\n});\n`); g('add', '-A'); return g('write-tree'); };
  const claude = side('export const n = (x) => Math.abs(x);\n', 'never negative', 'assert.equal(n(-2), 2);'); const codex = side('export const n = (x) => Number(x);\n', 'reads text', "assert.equal(n('-2'), -2);"); g('reset', '-q', '--hard');
  const { NODE_TEST_CONTEXT, ...env } = process.env; const m = new Mixer({ root: d, head, trees: { claude, codex }, dir: `${d}-mix`, env }); await m.open(); const r = await m.clash('node --test'); assert.deepEqual(r.map((x) => [x.who, x.judge, x.fails.map((f) => f.name)]), [['claude', 'codex', ['reads text']], ['codex', 'claude', ['never negative']]]); assert.match(r[0].fails[0].code, /^test\('reads text'[\s\S]*-2\);\n\}\);$/); await m.close();
});
