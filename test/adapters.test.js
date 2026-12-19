import test from 'node:test';
import assert from 'node:assert/strict';
import { command, parse, verdict } from '../src/core/adapters.js';

test('reviewers never get write access, and nothing bypasses the CLIs’ own safety', () => {
  assert.ok(command('codex', { role: 'read' }).args.includes('read-only'));
  assert.deepEqual(command('claude', { role: 'read' }).args.slice(-3), ['--tools', 'Read,Grep,Glob', '--strict-mcp-config']);
  for (const a of ['claude', 'codex']) for (const role of ['read', 'write'])
    assert.doesNotMatch(command(a, { role }).args.join(' '), /dangerous|bypass|full-access/i);
});
test('session ids cannot smuggle flags', () => assert.throws(() => command('claude', { role: 'write', session: '--dangerously-skip' })));
test('reads Claude Code stream-json', () => {
  assert.deepEqual(parse('claude', '{"type":"assistant","message":{"content":[{"type":"text","text":"ok"},{"type":"tool_use","name":"Edit","input":{"file_path":"/a/b.js"}}]}}'),
    [{ kind: 'text', text: 'ok' }, { kind: 'tool', tool: 'edit', target: 'b.js' }]);
  const [e] = parse('claude', '{"type":"result","subtype":"success","is_error":false,"result":"done","session_id":"s","usage":{"input_tokens":1,"cache_creation_input_tokens":2,"cache_read_input_tokens":3,"output_tokens":4}}');
  assert.deepEqual([e.ok, e.tokens], [true, { input: 3, cached: 3, output: 4 }]);
  assert.equal(parse('claude', '{"type":"result","subtype":"error_max_turns","is_error":true}')[0].ok, false);
});
test('reads Codex JSONL', () => {
  assert.equal(parse('codex', '{"type":"thread.started","thread_id":"0199a213-81c0"}')[0].session, '0199a213-81c0');
  assert.deepEqual(parse('codex', '{"type":"turn.completed","usage":{"input_tokens":100,"cached_input_tokens":80,"output_tokens":5}}')[0].tokens, { input: 20, cached: 80, output: 5 });
  assert.equal(parse('codex', '{"type":"turn.failed","error":{"message":"no"}}')[0].error, 'no');
  assert.deepEqual(parse('codex', 'not json'), []);
});
test('an unclear verdict is not an approval', () => {
  assert.equal(verdict('fine\nVERDICT: APPROVED'), 'APPROVED');
  assert.equal(verdict('**VERDICT: CHANGES**'), 'CHANGES');
  assert.equal(verdict('looks approved to me'), 'CHANGES');
  assert.equal(verdict('VERDICT: APPROVED\nwait\nVERDICT: CHANGES'), 'CHANGES');
});

test('the chosen model goes to each CLI, and nothing else can slip in with it', async () => {
  const { models, named, read } = await import('../src/core/models.js'); const c = command('claude', { role: 'write', model: 'opus[1m]', session: 'abcdef12-real' }).args; assert.equal(c[c.indexOf('--model') + 1], 'opus[1m]'); const x = command('codex', { role: 'read', model: 'gpt-6.2-sol', session: 'abcdef12-real' }).args; assert.ok(x.indexOf('--model') < x.indexOf('resume')); assert.ok(!command('codex', { role: 'read' }).args.includes('--model'));
  for (const bad of ['--yolo', 'a b', "x'; rm -rf /", '$(id)', 'x'.repeat(90), 4]) { assert.throws(() => named(bad), /not the name/); assert.throws(() => command('claude', { model: bad }), /not the name/); } assert.equal(named(''), null);
  assert.deepEqual((await models('claude')).map((m) => m.id), ['fable', 'opus', 'sonnet', 'haiku']); assert.deepEqual(read('WARNING: x\n{"models":[{"slug":"b","visibility":"list","priority":2,"description":"d"},{"slug":"hid","visibility":"hide"},{"slug":"a","display_name":"A","priority":1},{"slug":"--x"}]}'), [{ id: 'a', name: 'A', about: '' }, { id: 'b', name: 'b', about: 'd' }]); assert.equal(read('nope'), null);
});
