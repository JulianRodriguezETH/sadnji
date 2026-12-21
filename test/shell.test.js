import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Here, agentOf, below, label, scan, variable } from '../src/core/shell.js';

const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'sh-'))); const at = (...p) => path.join(home, ...p);
for (const d of ['Documents/rings/.git', 'Documents/beardbot/.git', 'Documents/plain']) mkdirSync(at(d), { recursive: true });
const rings = at('Documents/rings'); const bear = at('Documents/beardbot'); const bee = at('.claude-b');

test('which command lines are Claude or Codex', () => {
  for (const [c, a] of [['claude', 'claude'], ['/opt/homebrew/bin/claude --resume x', 'claude'], ['/Users/a/.local/bin/claude', 'claude'], ['codex resume', 'codex'], ['node /opt/lib/node_modules/@anthropic-ai/claude-code/cli.js', 'claude'], ['node /usr/lib/node_modules/@openai/codex/bin/codex.js', 'codex']]) assert.equal(agentOf(c), a, c);
  for (const c of ['vim claude.md', 'cat /Users/a/claude', 'npm run claude-test', '/bin/zsh -l', 'node server.js --name claude', 'grep codex notes.txt', '']) assert.equal(agentOf(c), null, c);
});
test('the processes under a shell, closest first', () => {
  const table = ' 1 0 launchd\n 10 1 app\n 20 10 -zsh\n 30 20 claude\n 31 30 node mcp.js\n 32 31 claude mcp serve\n 40 1 other\n 41 40 claude\n';
  assert.deepEqual(below(table, 20).map((r) => r.pid), [30, 31, 32]); assert.deepEqual(below(table, 99), []);
});
test('one variable is read from the end of a line and nothing else', () => {
  assert.equal(variable(`claude --x A=1 CLAUDE_CONFIG_DIR=${bee} HOME=/Users/a`, 'CLAUDE_CONFIG_DIR'), bee); assert.equal(variable('claude MY_CLAUDE_CONFIG_DIR=/x', 'CLAUDE_CONFIG_DIR'), null); assert.equal(variable('A=1\0CODEX_HOME=/c\0B=2', 'CODEX_HOME'), '/c'); assert.equal(variable('nothing here', 'CODEX_HOME'), null);
});
// A fake computer: ps prints the table and the environment, lsof prints the folder of a pid
const fake = (table, cwds, envs = {}) => async (cmd, args) => {
  if (cmd.endsWith('ps') && args[0] === '-A') return table;
  if (cmd.endsWith('ps') && args[0] === '-E') return `claude --verbose ${envs[args[3]] ?? ''}\n`;
  if (cmd.endsWith('lsof')) return `p${args.at(-1)}\nfcwd\nn${cwds[args.at(-1)] ?? ''}\n`;
  return '';
};
test('a shell with nothing running reports its own folder', async () => {
  const r = await scan([20], { run: fake(' 20 10 -zsh\n', { 20: bear }), platform: 'darwin', home }); assert.deepEqual(r.get(20), { cwd: bear, agent: null, config: null });
});
test('Claude running in the shell, with the other account, is found by its own folder and variable', async () => {
  const table = ' 20 10 -zsh\n 30 20 /opt/homebrew/bin/claude\n 31 30 node mcp.js\n';
  const r = await scan([20], { run: fake(table, { 20: rings, 30: bear }, { 30: `CLAUDE_CONFIG_DIR=${bee} PATH=/bin` }), platform: 'darwin', home }); assert.deepEqual(r.get(20), { cwd: bear, agent: 'claude', config: bee });
  const usual = await scan([20], { run: fake(table, { 30: bear }, { 30: `PATH=/bin CLAUDE_CONFIG_DIR=${at('.claude')}` }), platform: 'darwin', home }); assert.equal(usual.get(20).config, null, 'the usual folder is the usual account');
});
test('what it cannot read stays empty and nothing throws', async () => {
  const none = async () => ''; const r = await scan([20, 21], { run: none, platform: 'darwin', home }); assert.deepEqual(r.get(21), { cwd: null, agent: null, config: null });
  assert.equal((await scan([20], { run: none, platform: 'win32', home })).size, 0); assert.equal((await scan([], { run: none, platform: 'darwin', home })).size, 0);
});
test('the project follows the shell: cd into another one moves it, a plain folder does not, a lost reading keeps it', () => {
  const h = new Here({ cwd: rings, pid: 20, home }); assert.equal(h.root, rings);
  h.apply({ cwd: bear, agent: null, config: null }); assert.equal(h.root, bear); assert.equal(h.at.cwd, bear);
  h.apply({ cwd: at('Documents/plain'), agent: null, config: null }); assert.equal(h.root, null, 'a folder with no history is no project');
  h.apply({ cwd: rings, agent: 'claude', config: bee }); assert.equal(h.root, rings); assert.deepEqual(h.live, { agent: 'claude', config: bee });
  h.apply(null); assert.equal(h.root, rings); h.apply({ cwd: null, agent: null, config: null }); assert.equal(h.at.cwd, rings, 'no folder read: it stays where it was'); assert.equal(h.live.agent, null);
});
test('the name of the account of a shell', () => {
  const list = [{ id: 'default', name: 'main', dir: null }, { id: '.claude-b', name: 'b', dir: bee }];
  assert.deepEqual(label(list, 'claude', bee), { name: 'b', show: true }); assert.deepEqual(label(list, 'claude', null), { name: 'main', show: true });
  assert.deepEqual(label([list[0]], 'claude', null), { name: 'main', show: false }, 'one account only: no name');
  assert.deepEqual(label([list[0]], 'claude', at('.claude-new')), { name: 'new', show: true }, 'an account the list does not know yet');
});
