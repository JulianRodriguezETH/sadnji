import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, appendFileSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { usage } from '../src/core/usage.js';

test('counts both logs once, even when lines repeat', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'sadnji-u-'));
  const c = path.join(home, '.claude/projects/p'); const x = path.join(home, '.codex/sessions/2026/01/01');
  mkdirSync(c, { recursive: true }); mkdirSync(x, { recursive: true });
  const timestamp = new Date().toISOString();
  const j = (...l) => l.map((o) => (typeof o === 'string' ? o : JSON.stringify({ timestamp, ...o }))).join('\n');
  const reply = (n) => ({ type: 'assistant', requestId: 'r', message: { id: 'm', model: 'claude-x', usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: n } } });
  writeFileSync(path.join(c, 's.jsonl'), j({ type: 'user', sessionId: 'abc', cwd: '/w/app', message: { content: 'Fix login' } }, reply(1), reply(20), 'broken {'));
  const tok = (i, o) => ({ type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: i, cached_input_tokens: 0, output_tokens: o } } } });
  writeFileSync(path.join(x, 'r.jsonl'), j({ type: 'session_meta', payload: { id: 'def', cwd: '/w/app' } }, { type: 'turn_context', payload: { model: 'gpt-x' } }, tok(100, 10), tok(100, 10), tok(150, 30)));
  const u = await usage({ home, env: {} });
  const by = Object.fromEntries(u.sessions.map((s) => [s.agent, s]));
  assert.equal(by.claude.tokens, 35); assert.equal(by.claude.title, 'Fix login');
  assert.equal(by.codex.tokens, 180); assert.deepEqual(by.codex.models['gpt-x'], { input: 150, cached: 0, output: 30 });
});
test('no logs is not an error', async () => assert.deepEqual((await usage({ home: '/nope', env: {} })).sessions, []));

test('one folder per account: all count, a linked one counts once', { skip: process.platform === 'win32' }, async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'sadnji-u-')); for (const [d, id] of [['.claude', 'one'], ['.claude-b', 'two']]) { const c = path.join(home, d, 'projects/p'); mkdirSync(c, { recursive: true }); writeFileSync(path.join(c, 's.jsonl'), JSON.stringify({ timestamp: new Date().toISOString(), type: 'user', sessionId: id, cwd: '/w', message: { content: 'hi' } })); }
  mkdirSync(path.join(home, '.claude-c')); symlinkSync(path.join(home, '.claude/projects'), path.join(home, '.claude-c/projects')); const u = await usage({ home, env: {} }); assert.deepEqual(u.sessions.map((s) => [s.id, path.basename(s.config)]).sort(), [['one', '.claude'], ['two', '.claude-b']]);
});

test('a log that grows is read from where it was left', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'sadnji-u-')); const c = path.join(home, '.claude/projects/p'); mkdirSync(c, { recursive: true }); const f = path.join(c, 's.jsonl'); const timestamp = new Date().toISOString();
  const reply = (id, n) => JSON.stringify({ timestamp, type: 'assistant', requestId: id, message: { id, model: 'x', usage: { input_tokens: 0, output_tokens: n } } }); const tokens = async () => (await usage({ home, env: {} })).sessions[0].tokens;
  writeFileSync(f, `${JSON.stringify({ timestamp, type: 'user', sessionId: 's', cwd: '/w', message: { content: 'añade pruebas' } })}\n${reply('a', 1)}\n`); assert.equal(await tokens(), 1); assert.equal(await tokens(), 1);
  const b = reply('b', 10); appendFileSync(f, `${reply('a', 5)}\n${b.slice(0, 40)}`); assert.equal(await tokens(), 5); // the last line is still being written
  appendFileSync(f, `${b.slice(40)}\n`); assert.equal(await tokens(), 15); writeFileSync(f, `${JSON.stringify({ timestamp, type: 'user', sessionId: 's', cwd: '/w', message: { content: 'x' } })}\n`); assert.equal(await tokens(), 0); // and one that starts over, from the top
});
