import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PATCHES } from '../src/core/plan.js';
import { Run } from '../src/core/runner.js';

const skip = process.platform === 'win32';

async function go(extra, patience) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'patience-')); const bin = path.join(dir, 'bin'); const project = path.join(dir, 'repo'); mkdirSync(bin); mkdirSync(project); const g = (...a) => execFileSync('git', a, { cwd: project });
  for (const n of ['claude', 'codex']) { copyFileSync(new URL('./fake/agent.mjs', import.meta.url), path.join(bin, `${n}.mjs`)); writeFileSync(path.join(bin, n), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, `${n}.mjs`)}" "$@"\n`); chmodSync(path.join(bin, n), 0o755); }
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't'); writeFileSync(path.join(project, 'a.txt'), 'a\n'); g('add', '.'); g('commit', '-qm', 'first'); const log = path.join(dir, 'log'); writeFileSync(log, '');
  const run = new Run({ project, prompt: 'Add a thing', treeRoot: path.join(dir, 'trees'), env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_LOG: log, ...extra }, rounds: 1, testCmd: '', cables: PATCHES.find((p) => p.id === 'mix').cables }); Object.assign(run.patience, patience);
  const seen = []; run.on('event', (e) => seen.push(e)); const at = Date.now(); await run.start(); const ms = Date.now() - at; const mixes = !!run.mixer; await run.cleanup();
  return { seen, ms, mixes, calls: readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l).me) };
}

test('an agent that hangs before working is started once more', { skip }, async () => {
  const r = await go({ FAKE_STALL: 'codex:once' }, { first: 2500 }); assert.equal(r.seen.at(-1).type, 'done'); assert.equal(r.mixes, true); assert.deepEqual(r.calls.filter((c) => c === 'codex').length, 2); assert.equal(r.calls.filter((c) => c === 'claude').length, 1);
});
test('one that hangs twice is stopped, and says why', { skip }, async () => {
  const r = await go({ FAKE_STALL: 'codex:always' }, { first: 2500 }); assert.match(JSON.stringify(r.seen), /Codex said nothing for 1 min, so it was stopped/); assert.equal(r.mixes, false); assert.ok(r.ms < 30_000);
});
test('one that finished but never closes does not hold the run', { skip }, async () => {
  const r = await go({ FAKE_LINGER: '1' }, { exit: 500 }); assert.equal(r.seen.at(-1).type, 'done'); assert.equal(r.mixes, true); assert.ok(r.ms < 30_000, `${r.ms} ms`);
});
