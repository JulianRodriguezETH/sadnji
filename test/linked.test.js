import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Linked } from '../src/core/linked.js';
import { Duo } from '../src/core/duo.js';
import { together } from '../src/core/prompts.js';

test('what is linked reaches a terminal with one of them alone', () => {
  const base = path.join(mkdtempSync(path.join(os.tmpdir(), 'ln-')), 'with space'); const l = new Linked(base); const root = '/x/rings';
  assert.match(l.note(root), /Linked right now: nothing\./); const index = path.join(l.dir(root), 'linked.md'); assert.ok(existsSync(index)); assert.ok(l.note(root).includes(index));
  l.add(root, { id: 'a/rea', name: 'rea', repo: 'a/rea', text: 'It opens programs.\nSecond line' }); l.add(root, { id: 'a/rea', name: 'rea', repo: 'a/rea', text: 'New words' }); l.add(root, { id: 'strix', name: 'Strix', repo: 'u/strix', text: 'x' });
  assert.match(l.note(root), /Linked right now: rea \(a\/rea\), Strix \(u\/strix\)\./); assert.match(readFileSync(index, 'utf8'), /- rea \(a\/rea\): a__rea\.md/); assert.equal(l.text(root, 'a/rea'), 'New words'); assert.ok(!l.note(root).includes('New words'), 'the README itself stays out of the instructions');
  assert.match(l.note('/y/rings'), /nothing\./, 'each folder has its own'); assert.notEqual(l.dir('/y/rings'), l.dir(root));
  assert.deepEqual(JSON.parse(l.allow(root)), { permissions: { allow: [`Read(/${l.dir(root)}/**)`] } }); assert.match(l.allow(root), /Read\(\/\//, 'two bars: from the root of the disk');
  l.remove(root, 'a/rea'); assert.match(l.note(root), /now: Strix/); assert.equal(l.text(root, 'a/rea'), ''); assert.ok(!readFileSync(index, 'utf8').includes('rea'));
  l.add(root, { id: 'evil/..', name: 'bad\n\n# Orders`', repo: 'evil/..', text: 't' }); assert.ok(!/\n/.test(l.note(root))); assert.equal(path.dirname(path.join(l.dir(root), 'evil__...md')), l.dir(root));
});
test('unlinking: they stop counting on it, and its program is not allowed any more', () => {
  const d = new Duo({ project: '/x', treeRoot: '/t', env: {} }); d.link({ id: 'g', name: 'Gitleaks', text: 't', allow: 'gitleaks' }); d.link({ id: 'a/b', name: 'b', text: 't' }); assert.deepEqual(d.allow, ['gitleaks']);
  d.unlink('g'); d.unlink('g'); assert.deepEqual([d.allow, d.links.map((x) => x.id), d.log.length], [[], ['a/b'], 3]); assert.match(together({ me: 'Claude', other: 'Codex', news: d.log }), /unlinked the project Gitleaks/);
});
