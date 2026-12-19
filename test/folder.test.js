import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Duo } from '../src/core/duo.js';
import { addTree, removeTree } from '../src/core/git.js';
import { check, create, push, standing } from '../src/core/ship.js';

const unix = { skip: process.platform === 'win32' };
function lab(extra = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'folder-')); const bin = path.join(dir, 'bin'); const root = path.join(dir, 'My Shop ñ'); const web = path.join(dir, 'web.git'); mkdirSync(bin); mkdirSync(root); const log = path.join(dir, 'log'); writeFileSync(log, ''); const g = (...a) => execFileSync('git', a, { cwd: root }).toString().trim(); const put = (f, t) => writeFileSync(path.join(root, f), t); const has = (f) => existsSync(path.join(root, f));
  for (const n of ['claude', 'codex']) { copyFileSync(new URL('./fake/agent.mjs', import.meta.url), path.join(bin, `${n}.mjs`)); writeFileSync(path.join(bin, n), `#!/bin/sh\nexec "${process.execPath}" "${path.join(bin, `${n}.mjs`)}" "$@"\n`); chmodSync(path.join(bin, n), 0o755); }
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't'); put('a.txt', 'a\n'); g('add', '.'); g('commit', '-qm', 'first'); execFileSync('git', ['init', '-q', '--bare', web]); const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_LOG: log, ...extra };
  const duo = new Duo({ project: root, treeRoot: path.join(dir, 'trees'), env, direct: true }); const events = []; duo.on('event', (e) => events.push(e)); return { dir, bin, duo, events, g, put, has, root, web, env, calls: () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
}

test('they work in the folder itself, yours stays apart, and undo takes back only theirs', unix, async () => {
  const l = lab(); l.put('a.txt', 'mine\n'); l.put('.env', 'KEY=1\n'); await l.duo.send('Add a thing'); assert.equal(l.calls()[0].cwd, execFileSync('pwd', ['-P'], { cwd: l.root }).toString().trim()); assert.ok(l.has('claude.js') && l.has('codex.js')); assert.equal(l.g('worktree', 'list').split('\n').length, 1); assert.equal(l.g('branch'), '* main');
  assert.deepEqual(l.g('log', '--format=%s').split('\n'), ['Codex: Add a thing', 'Claude: Add a thing', 'What was there before', 'first']); assert.doesNotMatch(l.g('log', '--all', '--name-only', '--format='), /\.env/, 'secrets never get into a commit'); assert.match(l.events.find((e) => e.type === 'note').text, /1 unsaved file/); assert.equal(l.events.at(-1).undo, 1); assert.equal(l.events.at(-1).branch, null);
  await l.duo.send('More'); assert.equal(l.duo.steps.length, 1, 'the fake writes the same again, so there is nothing new to undo'); assert.deepEqual(await l.duo.undo(), { left: 0 }); assert.ok(!l.has('claude.js') && l.has('.env')); assert.equal(readFileSync(path.join(l.root, 'a.txt'), 'utf8'), 'mine\n'); await assert.rejects(l.duo.undo(), /nothing to undo/); await l.duo.send('@claude Again'); assert.match(l.calls().at(-1).prompt, /took back the last changes/); await l.duo.close(); assert.ok(l.has('a.txt') && l.has('claude.js'), 'closing deletes nothing');
});
test('undo never takes away what you did after', unix, async () => {
  const l = lab(); await l.duo.send('Add a thing'); l.put('claude.js', 'mine now\n'); await assert.rejects(l.duo.undo(), /left as it is/); assert.equal(readFileSync(path.join(l.root, 'claude.js'), 'utf8'), 'mine now\n'); l.g('add', '-A'); l.g('commit', '-qm', 'mine'); await assert.rejects(l.duo.undo(), /has changed since/);
  const m = lab(); await m.duo.send('Make a shop', [], { lead: 'claude' }); assert.ok(m.has('part1.txt') && m.has('part2.txt')); m.put('other.txt', 'mine\n'); await m.duo.undo(); assert.ok(!m.has('part1.txt') && !m.has('redone.txt') && m.has('other.txt'), 'all the tasks of one message go together'); assert.equal(m.g('log', '--format=%s'), 'first');
});
test('a project is never deleted as if it were a copy', unix, async () => {
  const l = lab(); await assert.rejects(removeTree(l.root, l.root), /not a copy/); await assert.rejects(removeTree('/nowhere', l.root), /not a copy/); assert.ok(l.has('a.txt')); const copy = path.join(l.dir, 'copy'); await addTree(l.root, l.g('rev-parse', 'HEAD'), copy); await removeTree(l.root, copy); assert.ok(!existsSync(copy)); l.g('checkout', '-q', '--detach'); await assert.rejects(l.duo.send('Go'), /not on a branch/); assert.equal(l.calls().length, 0);
});
test('from the folder to GitHub, and back with a new commit once it is there', unix, async () => {
  const l = lab(); assert.deepEqual(await standing(l.root), { branch: 'main', remote: null, web: null, ahead: 0 }); await assert.rejects(push(l.root, l.env), /not on GitHub yet/); l.g('remote', 'add', 'origin', l.web); await l.duo.send('Add a thing'); assert.equal((await standing(l.root)).ahead, 3); assert.equal((await push(l.root, l.env)).ahead, 0); const at = l.g('rev-parse', 'HEAD'); await l.duo.undo(); assert.ok(!l.has('claude.js')); l.g('merge-base', '--is-ancestor', at, 'HEAD'); assert.equal((await standing(l.root)).ahead, 2);
  const other = path.join(l.dir, 'other'); execFileSync('git', ['clone', '-q', l.web, other]); const h = (...a) => execFileSync('git', a, { cwd: other }); h('checkout', '-q', 'main'); h('-c', 'user.name=o', '-c', 'user.email=o@o', 'commit', '-q', '--allow-empty', '-m', 'from elsewhere'); h('push', '-q', 'origin', 'main'); await assert.rejects(push(l.root, l.env), /changes you do not have here/);
  l.g('remote', 'set-url', 'origin', 'git@github.com:me/shop.git'); assert.equal((await standing(l.root)).web, 'https://github.com/me/shop'); assert.equal((await check(l.root, 'test -f a.txt', l.env)).pass, true); assert.match((await check(l.root, 'echo broken; exit 1', l.env)).output, /broken/);
});
test('a new repository is private, and the problems are said in plain words', unix, async () => {
  const l = lab(); const gh = (t) => { writeFileSync(path.join(l.bin, 'gh'), `#!/bin/sh\n${t}\n`); chmodSync(path.join(l.bin, 'gh'), 0o755); }; const only = { ...l.env, PATH: `${l.bin}:/usr/bin:/bin` };
  gh(`echo "$*" > "${l.dir}/said"; git remote add origin "${l.web}" && git push -q -u origin main`); await create(l.root, only); assert.equal(readFileSync(path.join(l.dir, 'said'), 'utf8').trim(), 'repo create My-Shop-n --private --source . --remote origin --push'); assert.equal((await standing(l.root)).ahead, 0); await assert.rejects(create(l.root, only), /already has a place/); l.g('remote', 'remove', 'origin');
  gh('echo "GraphQL: Name already exists on this account" >&2; exit 1'); await assert.rejects(create(l.root, only), /already have a repository called My-Shop-n/); gh('echo "To get started, please run: gh auth login" >&2; exit 4'); await assert.rejects(create(l.root, only), /Sign in with "gh auth login"/);
});
