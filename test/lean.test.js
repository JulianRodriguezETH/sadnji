import test from 'node:test';
import assert from 'node:assert/strict';
import { slim, slimLog } from '../src/core/lean.js';
const file = (name, n) => `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -0,0 +1,${n} @@\n${Array.from({ length: n }, (_, i) => `+line ${i}`).join('\n')}\n`;
test('lockfiles are named, not sent', () => {
  const d = file('src/a.js', 3) + file('package-lock.json', 9000); const r = slim(d);
  assert.match(r.text, /\+line 2/); assert.match(r.text, /not shown: package-lock\.json/); assert.ok(r.text.length < 400 && r.saved > 90000);
});
test('a huge file keeps its start, its end and a pointer to the rest', () => {
  const r = slim(file('src/big.js', 5000)); assert.match(r.text, /line 0\n/); assert.match(r.text, /line 4999/); assert.match(r.text, /read src\/big\.js/); assert.ok(r.text.length < 7000);
});
test('small diffs and logs go through whole', () => { const d = file('a.js', 5); assert.deepEqual(slim(d), { text: d, saved: 0 }); assert.equal(slimLog('ok').text, 'ok'); });
test('a long log keeps the failure from the middle', () => {
  const r = slimLog(`${'ok fine\n'.repeat(4000)}not ok 7 login\n  expected 429\n${'ok fine\n'.repeat(4000)}# fail 1`); assert.match(r.text, /not ok 7 login\n {2}expected 429/); assert.match(r.text, /# fail 1$/); assert.ok(r.text.length < 5200);
});
