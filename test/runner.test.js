import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, copyFileSync, chmodSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Run } from '../src/core/runner.js';
import { PATCHES } from '../src/core/plan.js';

const skip = process.platform === 'win32' && 'fake CLIs need a POSIX shell';
const cables = (id) => PATCHES.find((p) => p.id === id).cables;

function lab(extra = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sadnjiqnd-'));
  const bin = path.join(dir, 'bin'); mkdirSync(bin);
  for (const n of ['claude', 'codex']) {
    copyFileSync(new URL('./fake/agent.mjs', import.meta.url), path.join(bin, `${n}.mjs`));
    writeFileSync(path.join(bin, n), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, `${n}.mjs`)}" "$@"\n`);
    chmodSync(path.join(bin, n), 0o755);
  }
  const project = path.join(dir, 'repo'); mkdirSync(project);
  const git = (...a) => execFileSync('git', a, { cwd: project }).toString();
  git('init', '-q', '-b', 'main'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  writeFileSync(path.join(project, 'a.txt'), 'a\n'); git('add', '.'); git('commit', '-qm', 'first');
  const log = path.join(dir, 'log'); writeFileSync(log, '');
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_LOG: log, ...extra };
  const go = async (opt) => {
    const run = new Run({ project, prompt: 'Add a thing', treeRoot: path.join(dir, 'trees'), env, rounds: 3, ...opt });
    const events = []; run.on('event', (e) => events.push(e));
    const p = run.start();
    return { run, events, p, end: async () => { await p; return events.at(-1); } };
  };
  return { dir, project, git, go, calls: () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map(JSON.parse) };
}

test('relay: reviews, fixes in the same session, stops when approved', { skip }, async () => {
  const l = lab({ FAKE_APPROVE_AT: '3' });
  const r = await l.go({ cables: cables('relay') });
  const end = await r.end();
  assert.equal(end.type, 'done', end.error);
  assert.deepEqual(r.events.filter((e) => e.type === 'verdict').map((e) => e.verdict), ['CHANGES', 'CHANGES', 'APPROVED']);
  const c = l.calls();
  assert.deepEqual(c.map((x) => x.me), ['claude', 'codex', 'claude', 'codex', 'claude', 'codex']);
  assert.ok(c[2].args.includes('claude-session-1'), 'the fix resumes the builder');
  assert.ok(!c[3].args.includes('resume'), 'each review starts with fresh eyes');
  assert.deepEqual(end.lanes[0].files.map((f) => f.file), ['claude.js', 'fix1.txt', 'fix2.txt']);
  assert.match(c[1].prompt, /by claude/); // round one sees everything
  assert.doesNotMatch(c[3].prompt, /by claude/, 'later rounds only see what changed since');
  assert.match(c[5].prompt, /fix2/); assert.doesNotMatch(c[5].prompt, /\+fix1/); assert.ok(end.saved > 0);
  // the user's folder is untouched until they decide, and even then only a branch appears
  assert.deepEqual(readdirSync(l.project).sort(), ['.git', 'a.txt']);
  const branch = await r.run.keep('claude');
  assert.match(l.git('show', '--stat', branch), /claude\.js/);
  assert.equal(l.git('status', '--porcelain'), '');
  assert.equal(l.git('worktree', 'list').trim().split('\n').length, 1);
});
test('mix: two isolated lanes, two results', { skip }, async () => {
  const l = lab(); const r = await l.go({ cables: cables('mix') }); const end = await r.end();
  assert.deepEqual(end.lanes.map((x) => x.files.map((f) => f.file)), [['claude.js'], ['codex.js']]);
  assert.equal(new Set(l.calls().map((c) => c.cwd)).size, 2);
  await r.run.cleanup();
  assert.equal(l.git('worktree', 'list').trim().split('\n').length, 1);
});
test('fuse: the merging agent sees the other diff, one result comes out', { skip }, async () => {
  const l = lab(); const r = await l.go({ cables: cables('fuse') }); const end = await r.end();
  assert.equal(end.lanes.length, 1);
  assert.match(l.calls().at(-1).prompt, /by codex/);
  assert.equal(l.calls().at(-1).me, 'claude');
});
test('mix survives one agent failing', { skip }, async () => {
  const l = lab({ FAKE_BROKEN: 'codex' }); const r = await l.go({ cables: cables('mix') }); const end = await r.end();
  assert.deepEqual(end.lanes.map((x) => x.lane), ['claude']);
  assert.ok(r.events.some((e) => e.type === 'note' && /Codex dropped out.*not signed in/.test(e.text)));
});
test('a failing test goes back to the agent and is run again', { skip }, async () => {
  const l = lab(); const r = await l.go({ testCmd: 'test -f pass', cables: [['in', 'claude'], ['claude', 'test'], ['test', 'claude'], ['test', 'out']] });
  const end = await r.end();
  assert.deepEqual(r.events.filter((e) => e.type === 'tested').map((e) => e.pass), [false, true]);
  assert.equal(end.lanes[0].tests, 'pass');
});
test('stop kills the agents and cleans up', { skip }, async () => {
  const l = lab({ FAKE_HANG: '1' }); const r = await l.go({ cables: cables('mix') });
  while (l.calls().length < 2) await new Promise((k) => setTimeout(k, 30));
  const t = Date.now(); r.run.stop(); const end = await r.end();
  assert.equal(end.stopped, true); assert.ok(Date.now() - t < 5000);
  assert.deepEqual(readdirSync(path.join(l.dir, 'trees')), []);
});
test('says what is wrong with the folder or the machine', { skip }, async () => {
  const l = lab();
  let r = await l.go({ cables: cables('mix'), project: l.dir }); assert.match((await r.end()).error, /not a git repository/);
  r = await l.go({ cables: [['in', 'claude'], ['claude', 'out']], env: { PATH: '/usr/bin:/bin' } });
  const e = (await r.end()).error; assert.match(e, /Claude is not installed/);
  assert.equal(existsSync(path.join(l.project, 'claude.js')), false);
});
