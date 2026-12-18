import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, PATCHES, canPlug } from '../src/core/plan.js';
const ops = (p) => p.groups.map((g) => g.map((s) => `${s.agent}:${s.op}`).join('+')).join(' > ');

test('every shipped patch resolves to its own mode', () => {
  for (const p of PATCHES) assert.equal(plan(p.cables).mode, p.id, p.id);
});
test('relay loops between builder and reviewer', () => {
  const p = plan(PATCHES.find((p) => p.id === 'relay').cables, { rounds: 2 });
  assert.equal(ops(p), 'claude:build > codex:loop');
  assert.equal(p.groups[1][0].max, 2);
});
test('swapping the cables swaps the roles', () => {
  const p = plan([['in', 'codex'], ['codex', 'claude'], ['claude', 'codex'], ['codex', 'out']]);
  assert.equal(ops(p), 'codex:build > claude:loop');
});
test('crossed cables make both learn from each other', () => {
  const p = plan([['in', 'claude'], ['in', 'codex'], ['claude', 'codex'], ['codex', 'claude'], ['claude', 'out'], ['codex', 'out']]);
  assert.equal(ops(p), 'claude:build+codex:build > claude:learn+codex:learn');
});
test('test module runs last and can send failures back', () => {
  const p = plan([['in', 'claude'], ['claude', 'test'], ['test', 'claude'], ['test', 'out']]);
  assert.deepEqual(p.groups.at(-1), [{ op: 'test', lane: 'claude', agent: 'claude', back: true, max: 2 }]);
});
test('incomplete patches say what to plug', () => {
  assert.match(plan([]).error, /Plug Prompt/);
  assert.match(plan([['in', 'claude']]).error, /into Out/);
  assert.match(plan([['in', 'claude'], ['claude', 'test']]).error, /into Out/);
  assert.equal(plan([['out', 'claude']]).ok, false);
  assert.equal(canPlug('in', 'out'), false);
});
test('any set of cables gives a plan or a reason, never a crash', () => {
  const all = [];
  for (const a of ['in', 'claude', 'codex', 'test']) for (const b of ['claude', 'codex', 'test', 'out']) if (canPlug(a, b)) all.push([a, b]);
  for (let m = 0; m < 1 << all.length; m++) {
    const p = plan(all.filter((_, i) => m & (1 << i)));
    assert.ok(p.ok ? p.finals.length && p.say : p.error);
  }
});
