import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, truncateSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { begin, inspect } from '../src/core/git.js';

const g = (cwd, ...a) => execFileSync('git', a, { cwd }).toString().trim(); const put = (root, files) => { for (const [f, t] of Object.entries(files)) { mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); writeFileSync(path.join(root, f), t); } };
const spot = () => mkdtempSync(path.join(os.tmpdir(), 'begin-'));

test('a folder without history gets a first commit, and only .git is added to it', async () => {
  const d = spot(); put(d, { 'index.html': '<h1>', 'src/a b.js': '1', 'node_modules/x/i.js': '1', '.env': 'KEY=1', '.env.example': 'KEY=', 'key.pem': 'x', 'video (1).mov': '' }); truncateSync(path.join(d, 'video (1).mov'), 51 << 20);
  assert.equal((await inspect(d)).fresh, true); const r = await begin(d); assert.deepEqual(r.heavy, ['video (1).mov']); const i = await inspect(d); assert.equal(i.ok, true); assert.equal(i.dirty, 0); assert.deepEqual(g(d, 'ls-files').split('\n').sort(), ['.env.example', 'index.html', 'src/a b.js']); assert.equal(readdirSync(d).length, 8);
});
test('an empty folder works, and so does one with git but no commits', async () => {
  const a = spot(); await begin(a); assert.equal((await inspect(a)).ok, true); const b = spot(); g(b, 'init', '-q', '-b', 'trunk'); put(b, { 'a.txt': 'a' }); assert.equal((await inspect(b)).fresh, true); await begin(b); assert.equal((await inspect(b)).branch, 'trunk');
});
test('a repository further up does not swallow it', async () => {
  const home = spot(); const was = process.env.HOME; process.env.HOME = process.env.USERPROFILE = home; try {
    g(home, 'init', '-q', '-b', 'main'); put(home, { 'notes.txt': 'n', 'Documents/rings/a.js': '1' }); const rings = path.join(home, 'Documents/rings'); assert.equal((await inspect(rings)).fresh, true); g(home, 'config', 'user.email', 'a@a'); g(home, 'config', 'user.name', 'a'); g(home, 'add', '-A'); g(home, 'commit', '-qm', 'all');
    assert.equal((await inspect(rings)).fresh, true, 'even when the home folder is a repository with commits'); await begin(rings); const i = await inspect(rings); assert.equal(i.ok, true); assert.match(i.root, /rings$/); assert.match((await inspect(home)).error, /more than one project/); await assert.rejects(begin(path.join(home, 'Documents')), /more than one project/);
  } finally { process.env.HOME = was; delete process.env.USERPROFILE; }
  const mono = spot(); put(mono, { 'web/a.js': '1' }); await begin(mono); assert.equal((await inspect(path.join(mono, 'web'))).root, (await inspect(mono)).root, 'a folder that the repository above does follow opens it'); mkdirSync(path.join(mono, 'new')); assert.equal((await inspect(path.join(mono, 'new'))).fresh, true);
});
