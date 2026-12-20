import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brief } from '../src/core/brief.js';

test('CLAUDE.md and AGENTS.md, one or both, and one that points to the other', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'brief-')); const put = (n, t) => { const file = path.join(dir, n); writeFileSync(file, t); return { name: n, file, dir }; }; const a = put('AGENTS.md', 'A shop.\n');
  assert.deepEqual(await brief([a]), { name: 'AGENTS.md', text: 'A shop.' }); const c = put('CLAUDE.md', '# Mine\n@AGENTS.md\nBe brief.'); assert.equal((await brief([c])).text, '# Mine\nA shop.\nBe brief.');
  const both = await brief([c, a]); assert.equal(both.name, 'CLAUDE.md and AGENTS.md'); assert.match(both.text, /^# CLAUDE\.md[^]*# AGENTS\.md\n\nA shop\.$/); assert.equal(both.text.match(/A shop/g).length, 1); assert.equal((await brief([a, put('copy.md', 'A shop.')])).name, 'AGENTS.md');
  writeFileSync(path.join(dir, '..', 'out.md'), 'secret'); const out = put('x.md', '@../out.md\n@nope.md\nmail me @home.md now'); assert.equal((await brief([out])).text, '@../out.md\n@nope.md\nmail me @home.md now'); assert.doesNotMatch((await brief([{ ...c, dir: null }])).text, /A shop/);
});
