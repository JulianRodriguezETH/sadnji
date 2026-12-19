import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Where, placesIn, projectOf } from '../src/core/where.js';

const home = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'wh-'))); const at = (...p) => path.join(home, ...p); for (const d of ['Documents/rings/.git', 'Documents/Seventy Seven/.git', 'Documents/Seventy Seven/src', 'Documents/tunnels/.git', 'Documents/plain', 'Library/x/.git', '.config/y/.git', '.git']) mkdirSync(at(d), { recursive: true });
const rings = at('Documents/rings'); const seven = at('Documents/Seventy Seven'); const tunnels = at('Documents/tunnels');
test('the project of a path: the closest one with history, never the home, a hidden or a system folder', () => {
  assert.equal(projectOf(at('Documents/Seventy Seven/src/new/deep.js'), home), seven); for (const p of ['Documents/plain/a', 'Library/x/a', '.config/y/a', 'a', 'Documents']) assert.equal(projectOf(at(p), home), null, p); assert.equal(projectOf('/usr/bin', home), null);
});
test('the folders of a command', () => {
  const p = (c) => placesIn(c, rings, home); assert.deepEqual(p('npm test'), [rings]); assert.deepEqual(p('cd ~/Documents/tunnels && npm test'), [tunnels]); assert.deepEqual(p(`cd "${seven}" && ls`), [seven]); assert.deepEqual(p(`cd ${seven.replace(' ', '\\ ')}; ls`), [seven]); assert.deepEqual(p('cd ../tunnels && ls'), [tunnels]);
  assert.deepEqual(p('git clone https://github.com/a/b.git "$HOME/Documents/tunnels"'), [tunnels]); assert.deepEqual(p('curl https://x.co/Users/a && ls /Applications/x.app'), [rings]); assert.deepEqual(p(`cat > a.md <<'EOF'\nsee ~/Documents/tunnels\nEOF`), [rings]);
});
const line = (name, input, cwd = rings) => `${JSON.stringify({ type: 'assistant', cwd, message: { content: [{ type: 'text', text: 'Sí, ñ' }, { type: 'tool_use', name, input }] } })}\n`;
test('it follows Claude to the folder where it works', async () => {
  const dir = at('.claude/projects', rings.replace(/[^a-zA-Z0-9]/g, '-')); mkdirSync(dir, { recursive: true }); writeFileSync(path.join(dir, 'old.jsonl'), line('Write', { file_path: path.join(tunnels, 'a') })); await new Promise((r) => setTimeout(r, 1100));
  const w = new Where({ agent: 'claude', cwd: rings, config: at('.claude'), id: 'me-1', home }); w.since = Date.now() + 1000; w.root = projectOf(rings, home); const f = path.join(dir, 'me-1.jsonl'); assert.equal(await w.look(), rings, 'a conversation from before is not this one'); w.since = Date.now();
  writeFileSync(f, line('Bash', { command: 'ls' }) + line('Read', { file_path: path.join(seven, 'a') }) + line('Read', { file_path: path.join(seven, 'b') })); assert.equal(await w.look(), rings, 'looking is not working');
  const l = line('Edit', { file_path: path.join(seven, 'src/ñ.js') }); appendFileSync(f, l + l.slice(0, 60)); assert.equal(await w.look(), rings, 'one change could be a visit'); appendFileSync(f, l.slice(60)); assert.equal(await w.look(), seven); assert.equal(await w.look(), seven);
  for (let i = 0; i < 4; i++) { appendFileSync(f, line('Bash', { command: `cd ${tunnels} && ls` })); await w.look(); appendFileSync(f, line('Edit', { file_path: path.join(seven, 'b') })); assert.equal(await w.look(), seven, 'two at a time: it stays'); }
  for (let i = 0; i < 6; i++) appendFileSync(f, line('Bash', { command: 'npm test' }, tunnels)); assert.equal(await w.look(), tunnels); appendFileSync(path.join(dir, 'after-clear.jsonl'), line('Edit', { file_path: path.join(seven, 'b') }).repeat(6)); await new Promise((r) => setTimeout(r, 20)); assert.equal(await w.look(), seven, 'a new conversation in the same terminal'); rmSync(path.join(home, 'Documents/Seventy Seven'), { recursive: true }); assert.equal(await w.look(), null, 'the folder is gone');
});
test('/cd takes Claude and its log to another folder', async () => {
  mkdirSync(at('Documents/Seventy Seven/.git'), { recursive: true }); const slug = (d) => at('.claude/projects', d.replace(/[^a-zA-Z0-9]/g, '-')); mkdirSync(slug(tunnels), { recursive: true }); const w = new Where({ agent: 'claude', cwd: rings, config: at('.claude'), id: 'cd-1', home }); w.root = rings; w.others = (n) => !n.startsWith('cd-');
  const a = path.join(slug(rings), 'cd-1.jsonl'); writeFileSync(a, line('Bash', { command: 'ls' }).repeat(5)); assert.equal(await w.look(), rings); const b = path.join(slug(tunnels), 'cd-1.jsonl'); renameSync(a, b); appendFileSync(b, `${JSON.stringify({ type: 'user', cwd: tunnels, message: { content: 'hi' } })}\n`); assert.equal(await w.look(), tunnels); assert.equal(w.at.cwd, tunnels); assert.equal(await w.look(), tunnels);
});
test('and Codex', async () => {
  const d = new Date(); const dir = at('.codex/sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')); mkdirSync(dir, { recursive: true }); const w = new Where({ agent: 'codex', cwd: rings, config: at('.codex'), home }); w.root = rings; const o = (x) => `${JSON.stringify(x)}\n`;
  writeFileSync(path.join(dir, 'rollout-other.jsonl'), o({ type: 'session_meta', payload: { id: 'o', cwd: '/elsewhere' } })); assert.equal(await w.look(), rings); const f = path.join(dir, 'rollout-mine.jsonl');
  writeFileSync(f, o({ type: 'session_meta', payload: { id: 'm', cwd: rings } }) + o({ type: 'response_item', payload: { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'ls', workdir: tunnels }) } }) + o({ type: 'response_item', payload: { type: 'custom_tool_call', name: 'apply_patch', input: `*** Begin Patch\n*** Update File: ${tunnels}/a.js\n@@\n*** End Patch` } })); assert.equal(await w.look(), tunnels);
});
