// Mixes two versions of the same change, file by file, without asking a model.
// Each agent wrote its own tests, so every mix has to pass both: neither one
// gets to grade its own work.
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as G from './git.js';
import { defaults, options } from './fader.js';
import { fresh } from './scan.js';
import { failed, around } from './clash.js';

const SIDES = ['claude', 'codex'];
const TEST = /(^|\/)(tests?|__tests__|specs?|e2e)\/|[._-](test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py|rb)$|Tests?\.(java|kt|cs|swift)$/;
export const isTest = (f) => TEST.test(f);
const LIMIT = 32; // most mixes one search will try

/** git with a private index and optional stdin, so the user's index is never involved. */
function plumb(cwd, args, { index, input } = {}) {
  return new Promise((ok, no) => {
    const c = execFile('git', args, { cwd, encoding: 'buffer', maxBuffer: 64 << 20, windowsHide: true, env: index ? { ...process.env, GIT_INDEX_FILE: index } : process.env }, (e, out, err) => (e && typeof e.code !== 'number' ? no(e) : ok({ code: e?.code ?? 0, out, err: String(err) })));
    c.stdin.on('error', () => {}); c.stdin.end(input ?? '');
  });
}
async function must(...a) { const r = await plumb(...a); if (r.code) throw new Error(r.err.trim() || `git ${a[1][0]} failed`); return r.out; }

export class Mixer {
  constructor({ root, head, trees, dir, env = process.env, message = 'Mixed change' }) {
    Object.assign(this, { root, head, trees, dir, env, message }); // trees: {claude, codex} as git tree ids
    this.cache = new Map(); this.kids = new Set(); this.line = Promise.resolve();
  }

  async open() {
    this.tmp = await mkdtemp(path.join(os.tmpdir(), 'mix-')); this.n = 0;
    const list = async (t) => { // -z keeps odd file names intact
      const p = String(await must(this.root, ['ls-tree', '-r', '-z', '--full-tree', t])).split('\0').filter(Boolean);
      return new Map(p.map((l) => { const [meta, file] = [l.slice(0, l.indexOf('\t')), l.slice(l.indexOf('\t') + 1)]; const [mode, , sha] = meta.split(' '); return [file, `${mode} ${sha}`]; }));
    };
    const [base, a, b] = await Promise.all([list(this.head), list(this.trees.claude), list(this.trees.codex)]); this.at = { base, claude: a, codex: b };
    const files = new Set(); for (const side of [a, b]) for (const f of new Set([...base.keys(), ...side.keys()])) if (base.get(f) !== side.get(f)) files.add(f);
    const size = {}; for (const s of SIDES) for (const l of String(await must(this.root, ['diff', '--numstat', '-z', '--no-renames', this.head, this.trees[s]])).split('\0').filter(Boolean)) { const [x, y, f] = l.split('\t'); size[f] = (size[f] ?? 0) + (Number(x) || 0) + (Number(y) || 0); }
    this.stems = []; this.merged = new Map();
    for (const file of [...files].sort()) {
      const [o, c, x] = [base.get(file), a.get(file), b.get(file)]; const by = c === o ? 'codex' : x === o ? 'claude' : c === x ? 'same' : 'both'; let both = false;
      if (by === 'both') { const m = await this.merge(o, c, x); if (m) { this.merged.set(file, m); both = true; } }
      this.stems.push({ file, by, both, test: isTest(file), size: size[file] ?? 0 });
    }
    return this.view();
  }

  // Files both wrote the same way need no fader.
  view() { return this.stems.filter((s) => s.by !== 'same'); }

  async merge(o, c, x) {
    if (!c || !x) return null; const f = ['c', 'o', 'x'].map((k) => path.join(this.tmp, `m${this.n}-${k}`)); this.n++;
    for (const [i, e] of [[0, c], [1, o], [2, x]]) await writeFile(f[i], e ? await must(this.root, ['cat-file', 'blob', e.split(' ')[1]]) : '');
    const r = await plumb(this.root, ['merge-file', '-p', ...f]); if (r.code !== 0) return null; // conflicts: the user picks a side
    return `${c.split(' ')[0]} ${String(await must(this.root, ['hash-object', '-w', '--stdin'], { input: r.out })).trim()}`;
  }

  /** Builds the mix as a git tree. tests: whose test files to include. */
  async tree(pick, tests = 'both') {
    const index = path.join(this.tmp, `i${this.n++}`); await must(this.root, ['read-tree', this.head], { index }); let input = '';
    for (const s of this.stems) {
      let side = s.test ? tests : pick[s.file] ?? 'claude'; if (!['claude', 'both', 'codex'].includes(side)) throw new Error('Bad mix');
      if (s.by === 'same') side = 'claude'; else if (side === 'both') side = s.by === 'both' ? 'both' : s.by;
      let e = side === 'both' ? this.merged.get(s.file) : this.at[side].get(s.file); if (side === 'both' && !e) e = this.at.claude.get(s.file);
      input += e ? `${e}\t${s.file}\0` : `0 ${'0'.repeat(40)}\t${s.file}\0`;
    }
    await must(this.root, ['update-index', '-z', '--index-info'], { index, input }); const t = String(await must(this.root, ['write-tree'], { index })).trim(); await rm(index, { force: true }); return t;
  }

  async look(pick) { const t = await this.tree(pick); return { tree: t, text: await G.git(this.root, 'diff', '--no-color', '--no-ext-diff', '--no-renames', this.head, t) }; }

  // Whose tests exist? With none, the project's own tests are the only judge.
  suites() { const has = (s) => this.stems.some((x) => x.test && (x.by === s || x.by === 'both' || x.by === 'same')); const l = SIDES.filter(has); return l.length ? l : ['project']; }

  /** Runs the mix against each agent's tests. Results are remembered. */
  async check(pick, cmd) {
    const out = {};
    for (const s of this.suites()) {
      const t = await this.tree(pick, s === 'project' ? 'both' : s); const key = `${t}|${cmd}`;
      if (!this.cache.has(key)) { const r = await (this.line = this.line.catch(() => {}).then(() => this.run(t, cmd))); if (this.halt) throw new Error('Stopped'); this.cache.set(key, r); }
      out[s] = this.cache.get(key);
    }
    return { suites: Object.fromEntries(Object.entries(out).map(([k, r]) => [k, r.pass])), pass: Object.values(out).every((r) => r.pass), output: Object.entries(out).find(([, r]) => !r.pass)?.[1].output ?? '' };
  }

  async run(tree, cmd) {
    if (this.halt) throw new Error('Stopped');
    await this.settle(tree);
    return new Promise((ok) => {
      const win = process.platform === 'win32'; const c = spawn(cmd, [], { cwd: this.dir, env: { ...this.env, CI: '1' }, shell: true, detached: !win, windowsHide: true }); this.kids.add(c); let output = '';
      const add = (d) => { output = (output + d).slice(-20_000); }; c.stdout.on('data', add); c.stderr.on('data', add); c.stdin.end(); const t = setTimeout(() => { add('\nStopped after 5 minutes'); kill(c); }, 300_000);
      const end = (code) => { clearTimeout(t); this.kids.delete(c); ok({ pass: code === 0, output: output.slice(-4000), fails: code === 0 ? [] : failed(output) }); }; c.on('error', (e) => { add(e.message); end(1); }); c.on('close', end);
    });
  }

  /** Runs `look(dir)` over the mix and over the starting point, and returns what is new. */
  async audit(pick, look) {
    const at = async (t) => { const k = `scan|${t}`; if (!this.cache.has(k)) this.cache.set(k, await (this.line = this.line.catch(() => {}).then(async () => { if (this.halt) throw new Error('Stopped'); await this.settle(t); return look(this.dir); }))); return this.cache.get(k); };
    const base = await at(String(await must(this.root, ['rev-parse', `${this.head}^{tree}`])).trim()); const now = await at(await this.tree(pick)); return { added: fresh(base, now), ran: now.ran };
  }

  async settle(tree) {
    if (!this.ready) { await G.addTree(this.root, this.head, this.dir); this.ready = true; await borrow(this.root, this.dir); }
    await G.git(this.dir, 'read-tree', '--reset', '-u', tree); await G.git(this.dir, 'clean', '-fdq');
  }

  /** Every combination worth trying: the plain ones first, then from small to large. */
  candidates() {
    const code = this.view().filter((s) => !s.test); const list = [0, 0.5, 1].map((x) => defaults(this.view(), x)); let all = [{}];
    for (const s of code) { all = all.flatMap((p) => options(s).map((o) => ({ ...p, [s.file]: o }))); if (all.length > 512) { all = all.slice(0, 512); break; } }
    const weigh = (p) => code.reduce((n, s) => n + (s.by === 'both' ? s.size / 2 : p[s.file] === s.by ? s.size : 0), 0);
    const full = all.length <= 512 ? all.filter((p) => Object.keys(p).length === code.length) : []; full.sort((a, b) => weigh(a) - weigh(b));
    const seen = new Set(); const uniq = [...list, ...full].filter((p) => { const k = JSON.stringify(code.map((s) => p[s.file])); return !seen.has(k) && seen.add(k); });
    return { tries: uniq.slice(0, LIMIT), total: uniq.length, weigh };
  }

  /** Tries the mixes and returns the smallest one that passes every test. */
  async best(cmd, step = () => {}) {
    this.halt = false; const { tries, total, weigh } = this.candidates(); let top = null; let passed = 0;
    for (let i = 0; i < tries.length; i++) {
      const r = await this.check(tries[i], cmd); const n = Object.values(r.suites).filter(Boolean).length; if (r.pass) passed++;
      if (!top || n > top.n || (n === top.n && weigh(tries[i]) < weigh(top.pick))) top = { pick: tries[i], n, ...r }; step({ i: i + 1, of: tries.length, pick: tries[i], suites: r.suites, pass: r.pass });
    }
    return { pick: top.pick, pass: top.pass, suites: top.suites, passed, tried: tries.length, total };
  }

  /** Where the two see things differently: each one's version against the other's tests. */
  async clash(cmd) {
    this.halt = false; const out = []; const suites = this.suites(); const code = this.view().filter((s) => !s.test);
    for (const [who, judge] of [['claude', 'codex'], ['codex', 'claude']]) {
      if (!suites.includes(judge)) continue; const pure = Object.fromEntries(code.map((s) => [s.file, who])); const t = await this.tree(pure, judge); await this.check(pure, cmd); const r = this.cache.get(`${t}|${cmd}`); if (!r || r.pass) continue;
      const files = []; for (const s of this.stems) if (s.test && this.at[judge].get(s.file)) files.push([s.file, String(await must(this.root, ['cat-file', 'blob', this.at[judge].get(s.file).split(' ')[1]]))]);
      const found = r.fails.slice(0, 12).map((name) => { for (const [file, text] of files) { const c = around(text, name); if (c) return { name, file, code: c }; } return { name, file: '', code: '' }; }); out.push({ who, judge, fails: found, output: found.length ? '' : r.output.slice(-1500) });
    }
    return out;
  }

  stop() { this.halt = true; for (const c of this.kids) kill(c); }
  resume() { this.halt = false; }

  /** Saves the mix as a branch. No checkout moves. */
  async keep(pick, branch) {
    const t = await this.tree(pick); const c = (await G.git(this.root, 'commit-tree', t, '-p', this.head, '-m', this.message)).trim(); await G.git(this.root, 'branch', branch, c); await this.close(); return branch;
  }
  async close() { this.stop(); await this.line.catch(() => {}); if (this.ready) await G.removeTree(this.root, this.dir); this.ready = false; if (this.tmp) await rm(this.tmp, { recursive: true, force: true }); }
}

function kill(c) { if (!c.pid) return; if (process.platform === 'win32') spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true }); else try { process.kill(-c.pid, 'SIGKILL'); } catch { /* gone */ } }

/** A fresh worktree has no installed packages, so copy the project's. On macOS and
 *  on copy-on-write disks this is instant and takes no space. */
export async function borrow(root, dir) {
  if (process.platform === 'win32') return;
  for (const d of ['node_modules', '.venv', 'vendor']) {
    const from = path.join(root, d); if (!existsSync(from) || existsSync(path.join(dir, d)) || !(await stat(from)).isDirectory()) continue;
    if ((await plumb(root, ['check-ignore', '-q', d])).code !== 0) continue;
    await new Promise((ok) => { execFile('cp', [process.platform === 'darwin' ? '-cR' : '-R', ...(process.platform === 'linux' ? ['--reflink=auto'] : []), from, path.join(dir, d)], { timeout: 120_000 }, ok); });
  }
}
