import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { accounts, as, create } from '../src/core/accounts.js';
test('finds each account, its user, and nothing that only looks like one', async () => {
  const h = mkdtempSync(path.join(os.tmpdir(), 'acc-')); const put = (f, t = '{}') => { mkdirSync(path.dirname(path.join(h, f)), { recursive: true }); writeFileSync(path.join(h, f), t); };
  put('.claude.json', JSON.stringify({ oauthAccount: { emailAddress: 'me@a.co', accessToken: 'SECRET' } })); put('.claude-a/.claude.json', JSON.stringify({ oauthAccount: { emailAddress: 'work@a.co' } })); put('.claude-b/settings.json'); put('.claude-notes/readme.md', 'x'); put('.codex-b/auth.json', '{"tokens":"SECRET"}'); put('.claudette/settings.json');
  const c = await accounts('claude', {}, h); assert.deepEqual(c.map((a) => [a.name, a.user]), [['main', 'me@a.co'], ['a', 'work@a.co'], ['b', '']]); assert.deepEqual((await accounts('codex', {}, h)).map((a) => a.name), ['main', 'b']); assert.doesNotMatch(JSON.stringify([c, await accounts('codex', {}, h)]), /SECRET/);
  assert.deepEqual((await accounts('claude', { CLAUDE_CONFIG_DIR: path.join(h, '.claude-b') }, h)).map((a) => a.name), ['main', 'b', 'a']);
  assert.equal(as({ CLAUDE_CONFIG_DIR: '/x' }, 'claude', null).CLAUDE_CONFIG_DIR, undefined); assert.equal(as({}, 'codex', '/y').CODEX_HOME, '/y'); assert.equal(await create('codex', 'new', h), path.join(h, '.codex-new')); await assert.rejects(create('codex', '../x', h)); await assert.rejects(create('constructor', 'x', h));
});
