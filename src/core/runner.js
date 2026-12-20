import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { command, parse, verdict } from './adapters.js';
import { plan, NAMES } from './plan.js';
import * as P from './prompts.js';
import * as G from './git.js';
import { slim, slimLog, tokens } from './lean.js';
import { Mixer, borrow, isTest } from './mixer.js';
import { resumes } from './limits.js';
import { decide, lessons, points, touched, votes, without } from './court.js';

const win = process.platform === 'win32';

/** One run of a patch. Emits 'event' with plain objects the interface can draw. */
export class Run extends EventEmitter {
  constructor({ project, base, effort, lone, relay, prompt, cables, rounds, testCmd, treeRoot, env = process.env, rules = [], models = {} }) {
    super();
    Object.assign(this, { project, base, effort, lone, relay, prompt, testCmd, treeRoot, env, rules, models });
    this.id = randomBytes(4).toString('hex');
    this.plan = plan(cables, { rounds });
    this.kids = new Set();
    this.trees = {};
    this.sessions = {};
    this.failed = new Set();
    this.saved = 0; // characters that were never sent
    this.used = 0; // tokens, without the cached ones
    this.stopped = false;
    this.naps = new Set();
  }

  say(e) { if (this.quiet && !['court', 'limit'].includes(e.type)) return; this.emit('event', { run: this.id, at: Date.now(), ...e }); }

  async start() {
    const p = this.plan;
    try {
      if (!p.ok) throw new Error(p.error);
      const tests = p.groups.flat().some((s) => s.op === 'test');
      if (tests && !this.testCmd?.trim()) throw new Error('Type a test command in the Test module, or unplug it.');
      const repo = await G.inspect(this.project);
      if (!repo.ok) throw new Error(repo.error);
      if (this.base) repo.head = this.base; // on top of something that is not in the user's folder yet
      this.repo = repo;
      this.say({ type: 'run', mode: p.mode, say: p.say });
      if (repo.dirty) this.say({ type: 'note', text: `${repo.dirty} uncommitted ${repo.dirty === 1 ? 'file is' : 'files are'} not part of this run. The agents start from your last commit.` });
      for (const lane of p.lanes) {
        const dir = path.join(this.treeRoot, `${this.id}-${lane}`);
        await G.addTree(repo.root, repo.head, dir);
        this.trees[lane] = dir;
      }
      for (const group of p.groups) {
        await Promise.all(group.map((s) => this.step(s)));
        if (this.stopped) throw new Error('Stopped');
      }
      const lanes = [];
      for (const lane of p.finals) {
        if (this.failed.has(lane)) continue;
        const d = await G.diff(this.trees[lane], repo.head);
        lanes.push({ lane, ...d, tests: this.tests?.[lane] ?? null });
      }
      for (const lane of Object.keys(this.trees)) if (!lanes.some((l) => l.lane === lane)) await this.drop(lane);
      if (!lanes.length) throw new Error('No agent finished. Open a terminal to check that both are signed in.');
      this.lanes = lanes;
      let stems = null;
      if (lanes.length === 2 && lanes.every((l) => l.files.length)) {
        const trees = {}; for (const l of lanes) trees[l.lane] = await G.writeTree(this.trees[l.lane]);
        this.mixer = new Mixer({ root: repo.root, head: repo.head, trees, dir: path.join(this.treeRoot, `${this.id}-mix`), env: this.env, message: this.title });
        stems = await this.mixer.open();
        for (const l of lanes) await this.drop(l.lane); // git keeps both versions, the folders are done
      }
      this.say({ type: 'done', lanes, stems, saved: tokens(this.saved) });
    } catch (e) {
      await this.cleanup();
      this.say({ type: 'failed', stopped: this.stopped, error: this.stopped ? 'Stopped' : e.message });
    }
  }

  async step(s) {
    if (this.failed.has(s.lane)) return;
    const solo = this.plan.lanes.length === 1;
    try { await this[s.op](s); } catch (e) {
      if (this.stopped || solo) throw e;
      this.failed.add(s.lane);
      this.say({ type: 'note', text: `${NAMES[s.lane]} dropped out: ${e.message}` });
    }
  }

  // ---- operations, one per step kind in plan.js ----
  build({ agent, lane }) { return this.ask(agent, lane, 'builds', 'write', P.build(this.prompt, this.plan.finals.length > 1, this.rules)); }

  async learn({ agent, lane, from }) {
    const d = await this.snapshot(from);
    if (d) await this.ask(agent, lane, 'compares', 'write', P.fuse(this.prompt, d, NAMES[from]));
  }

  async fuse({ agent, lane, from }) {
    const d = await this.snapshot(from);
    if (d) await this.ask(agent, lane, 'merges', 'write', P.fuse(this.prompt, d, NAMES[from]));
  }

  async finish({ agent, lane, from }) {
    const d = this.lean(slim((await G.diff(this.trees[lane], this.repo.head)).text));
    await this.ask(agent, lane, 'finishes', 'write', P.finish(this.prompt, d, NAMES[from]));
  }

  async loop({ agent, builder, lane, max }) {
    let seen = null; // the tree the reviewer saw last
    let notes = '';
    for (let i = 1; i <= max && !this.stopped; i++) {
      const whole = (await G.diff(this.trees[lane], this.repo.head)).text;
      if (!whole.trim()) throw new Error(`${NAMES[builder]} changed no files, so there is nothing to review.`);
      const tree = await G.writeTree(this.trees[lane]);
      let prompt;
      if (seen) {
        const step = (await G.diff(this.trees[lane], seen)).text;
        if (!step.trim()) { this.say({ type: 'note', text: `${NAMES[builder]} disagreed with the last notes and changed nothing.` }); return; }
        const lean = this.lean(slim(step)); this.saved += Math.max(0, slim(whole).text.length - lean.length);
        prompt = P.recheck(this.prompt, notes, lean, NAMES[builder]);
      } else prompt = P.review(this.prompt, this.lean(slim(whole)), NAMES[builder]);
      const r = await this.ask(agent, lane, 'reviews', 'read', prompt, { fresh: true });
      const v = verdict(r.text);
      this.say({ type: 'verdict', agent, round: i, max, verdict: v, text: r.text });
      if (v === 'APPROVED') return;
      seen = tree; notes = r.text.replace(/^\W*VERDICT:.*$/gim, '').trim();
      await this.ask(builder, lane, 'fixes', 'write', P.fix(notes, NAMES[agent]));
    }
    this.say({ type: 'note', text: `${NAMES[agent]} still had notes after ${max} ${max === 1 ? 'round' : 'rounds'}. The last fixes were not reviewed again.` });
  }

  lean({ text, saved }) { this.saved += saved; return text; }

  async test({ agent, lane, back, max }) {
    this.tests ??= {};
    await borrow(this.repo.root, this.trees[lane]);
    for (let i = 0; ; i++) {
      const r = await this.shell(this.testCmd, this.trees[lane]);
      this.tests[lane] = r.code === 0 ? 'pass' : 'fail';
      this.say({ type: 'tested', lane, pass: r.code === 0, output: r.output.slice(-4000) });
      if (r.code === 0 || !back || i >= max || this.stopped) return;
      await this.ask(agent, lane, 'fixes', 'write', P.testFailed(this.testCmd, this.lean(slimLog(r.output))));
    }
  }

  // Both lanes may read each other at once, so each diff is taken a single time.
  snapshot(lane) {
    if (this.failed.has(lane)) return null;
    this.snaps ??= {};
    return (this.snaps[lane] ??= G.diff(this.trees[lane], this.repo.head).then((d) => this.lean(slim(d.text))));
  }

  // ---- processes ----
  where(lane) { return this.trees[lane]; }

  /** How long an agent may stay silent, in ms: before its first sign of work, between messages, while a command runs, and after it has finished. `margin` is how long after the limit is back to try again. */
  patience = { first: 5 * 60_000, idle: 10 * 60_000, tool: 20 * 60_000, exit: 15_000, margin: 120_000 };

  async ask(agent, lane, verb, role, prompt, { fresh, images, again, tries = 0 } = {}) {
    if (this.stopped) throw new Error('Stopped');
    const key = `${agent}:${lane}`;
    const before = this.sessions[key];
    const { bin, args } = command(agent, { role, session: fresh ? undefined : this.sessions[key], allow: this.allow, dirs: this.dirs, images, model: this.models?.[agent], effort: this.effort, lone: this.lone });
    this.say({ type: 'begin', agent, lane, verb });
    let last = '';
    let end = null;
    let err = '';
    const child = this.spawn(bin, args, this.where(lane));
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
    // A CLI can lose its connection and never say so, or finish and never close. Neither may hold everything up.
    let worked = false; let hung = 0; let late = false; let timer; let force; const lines = createInterface({ input: child.stdout }); let limit = this.patience.first;
    const watch = (ms = limit) => { limit = ms; clearTimeout(timer); timer = setTimeout(() => { if (end) late = true; else hung = ms; this.kill([child]); force = setTimeout(() => { lines.close(); child.stdout.destroy(); child.stderr.destroy(); }, 4000); }, ms); };
    watch();
    const closed = new Promise((ok) => {
      child.on('error', (e) => ok(e.code === 'ENOENT' ? `${NAMES[agent]} is not installed, or not on your PATH.` : e.message));
      child.on('close', (code) => ok(code ? `exit code ${code}` : null));
    });
    for await (const line of lines) {
      watch();
      for (const e of parse(agent, line)) {
        if (e.session && !fresh) this.sessions[key] = e.session;
        if (e.kind === 'text') last = e.text;
        if (e.kind === 'text' || e.kind === 'tool') worked = true;
        if (e.kind === 'end') { end = { ...end, ...e }; this.used += (e.tokens?.input ?? 0) + (e.tokens?.output ?? 0); }
        else if (e.kind === 'warn') err = e.text;
        this.say({ type: 'agent', agent, lane, ...e });
        watch(end ? this.patience.exit : e.kind === 'tool' ? this.patience.tool : worked ? this.patience.idle : this.patience.first);
      }
    }
    const bad = await closed; clearTimeout(timer); clearTimeout(force);
    const ok = !!end?.ok && (!bad || late);
    this.say({ type: 'finish', agent, lane, verb, ok });
    if (this.stopped) throw new Error('Stopped');
    if (hung && !worked && !again && !this.held) { this.sessions[key] = before; return this.ask(agent, lane, verb, role, prompt, { fresh, images, again: true }); }
    if (hung) throw new Error(`${NAMES[agent]} said nothing for ${Math.max(1, Math.round(hung / 60_000))} min, so it was stopped.`);
    if (!ok) {
      const why = end?.error || err.trim().split('\n').pop() || bad || ''; const until = this.waits && !this.held && tries < 20 && resumes(why, Date.now(), this.patience.margin);
      if (until && this.relay && role === 'write') { // out of usage, and someone else is free: what is written so far is handed over
        const dir = this.where(lane); if ((await G.diff(dir, this.repo.head)).files.length) this.left = (await G.git(dir, ...await G.signer(dir), 'commit-tree', await G.writeTree(dir), '-p', this.repo.head, '-m', this.title)).trim(); this.relayed = until; throw new Error('Handed over');
      }
      if (until) { // out of usage: sleep until it is back, then carry on in the same folder
        this.say({ type: 'limit', agent, until }); await this.nap(until); this.say({ type: 'limit', agent, until: null }); this.sessions[key] = before;
        return this.ask(agent, lane, verb, role, worked && role === 'write' && !tries ? P.back(prompt) : prompt, { fresh, images, tries: tries + 1 });
      }
      throw new Error(`${NAMES[agent]} stopped early. ${why}`.trim());
    }
    return { text: end.text || last };
  }

  /** Waits by the clock on the wall, so a computer that slept wakes up on time. */
  async nap(until) {
    while (Date.now() < until) { if (this.stopped || this.held) throw new Error('Stopped'); await new Promise((ok) => { const wake = () => { clearTimeout(t); this.naps.delete(wake); ok(); }; const t = setTimeout(wake, Math.max(1, Math.min(30_000, until - Date.now()))); this.naps.add(wake); }); }
  }

  shell(cmd, cwd) {
    this.say({ type: 'begin', agent: 'test', verb: 'tests' });
    return new Promise((ok) => {
      const child = this.spawn(cmd, [], cwd, true);
      let output = '';
      const add = (d) => { output = (output + d).slice(-200_000); };
      child.stdout.on('data', add);
      child.stderr.on('data', add);
      child.stdin.end();
      const t = setTimeout(() => { add('\nStopped after 5 minutes'); this.kill([child]); }, 300_000); const end = (code) => { clearTimeout(t); this.say({ type: 'finish', agent: 'test', verb: 'tests', ok: code === 0 }); ok({ code, output }); };
      child.on('error', (e) => { add(e.message); end(1); });
      child.on('close', (code) => end(code ?? 1));
    });
  }

  spawn(bin, args, cwd, shell = false) {
    // npm installs .cmd shims on Windows, which need a shell. Arguments are
    // fixed strings from adapters.js, the prompt goes through stdin.
    const child = spawn(bin, args, { cwd, env: this.env, shell: shell || win, detached: !win, windowsHide: true, stdio: 'pipe' });
    this.kids.add(child);
    child.on('close', () => this.kids.delete(child));
    return child;
  }

  stop() { this.stopped = true; this.kill(); }

  /** Stops what the mixer is doing, not the run: the mix stays. */
  hold() { this.held = true; this.mixer?.stop(); this.kill(); }

  kill(kids = this.kids) {
    if (kids === this.kids) for (const wake of this.naps) wake();
    for (const c of kids) {
      if (!c.pid) continue;
      if (win) spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true });
      else {
        const kill = (sig) => { try { process.kill(-c.pid, sig); } catch { /* already gone */ } };
        kill('SIGTERM');
        setTimeout(() => this.kids.has(c) && kill('SIGKILL'), 3000).unref();
      }
    }
  }

  // ---- when no mix passes: the ruling ----
  async settle(cmd, forced = {}) {
    const m = this.mixer; m.resume(); this.held = false; this.quiet = true; m.final = null; const halt = () => { if (this.held || this.stopped) throw new Error('Stopped'); };
    try {
      const pts = points(await m.clash(cmd)).slice(0, 16); halt(); if (!pts.length) return null; this.say({ type: 'court', step: 'judge', n: pts.length });
      if (!this.trees.court) { const dir = path.join(this.treeRoot, `${this.id}-court`); await G.addTree(this.repo.root, this.repo.head, dir); this.trees.court = dir; }
      const dir = this.trees.court; const put = async (t) => { await G.git(dir, 'read-tree', '--reset', '-u', t); await G.git(dir, 'clean', '-fdq'); };
      const key = pts.map((p) => p.id).join(); if (this.ballots?.key !== key && pts.some((p) => !Object.hasOwn(forced, p.id))) {
        await put(this.repo.head); const all = await Promise.allSettled(['claude', 'codex'].map((a) => this.ask(a, 'court', 'judges', 'read', P.court(this.prompt, pts, this.rules), { fresh: true }))); halt(); const ok = all.filter((x) => x.status === 'fulfilled').map((x) => votes(x.value.text, pts.length));
        if (!ok.length) throw all[0].reason; this.ballots = { key, list: ok };
      }
      const ruled = decide(pts, this.ballots?.key === key ? this.ballots.list : [], forced); const top = await m.closest(cmd, ruled); halt();
      for (const p of ruled) if (p.keep === null) { p.keep = !top.open.includes(p.id); p.why = p.keep ? 'No side won, and the mix passes it.' : 'No side won, and this gave the smallest mix.'; }

      // Build it: the mix, the tests of both, minus the ones that lost.
      const { tree, moved } = await m.court(top.pick); await put(tree); await borrow(this.repo.root, dir); const at = (p) => (p.judge === 'codex' && moved[p.file]) || p.file; const tests = async () => Promise.all((await G.git(dir, 'ls-files', '-co', '--exclude-standard', '-z')).split('\0').filter((f) => f && isTest(f)).map((f) => readFile(path.join(dir, f), 'utf8').catch(() => '')));
      const before = await tests(); const gone = ruled.filter((p) => !p.keep).map((p) => ({ ...p, file: at(p) })); const left = [];
      for (const p of gone) { const f = p.file && path.join(dir, p.file); const t = f && (await readFile(f, 'utf8').catch(() => null)); const cut = t && without(t, p.name); if (cut) await writeFile(f, cut); else left.push(p); }
      const order = Object.values(top.pick).filter((x) => x === 'codex').length * 2 > Object.keys(top.pick).length ? ['codex', 'claude'] : ['claude', 'codex']; let who = null; let out = null; let pass = false;
      for (let i = 0; i < 4; i++) {
        halt(); await G.git(dir, 'add', '-A'); const snap = await G.writeTree(dir); this.say({ type: 'court', step: 'test', n: pts.length }); const r = left.length && !i ? { code: 1, output: 'Not run yet: the tests that lost are still there.' } : await this.shell(cmd, dir); halt(); const bad = touched(before, await tests(), ruled);
        if (r.code === 0 && !bad.length) { m.final = { key: m.keyOf(top.pick), tree: snap, cmd }; pass = true; break; } if (i === 3) break;
        const say = bad.length && i ? P.restore(bad.map((n) => ruled.find((p) => p.name === n) ?? { name: n })) : i && out ? P.testFailed(cmd, slimLog(r.output).text) : P.settle(this.prompt, ruled.filter((p) => p.keep), left.length ? left : gone, cmd, slimLog(r.output).text);
        for (const a of who ? [who] : order) { this.say({ type: 'court', step: 'fix', who: a, n: pts.length }); try { out = await this.ask(a, 'court', 'settles', 'write', say); who = a; break; } catch (e) { halt(); if (a === order[1] || who) throw e; } }
      }
      this.ruled = ruled; return { points: ruled, pick: top.pick, pass, by: who };
    } catch (e) { if (this.held) throw new Error('Stopped'); throw e; } finally { this.quiet = false; }
  }

  /** What this run taught, to remember once the user keeps the result. */
  lessons() { return this.mixer?.final ? lessons(this.ruled) : []; }

  // ---- results ----
  get title() { return this.prompt.trim().split('\n')[0].slice(0, 70); }
  get branch() {
    const slug = this.title.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32).replace(/-$/, '') || 'change';
    return `sadnji/${slug}-${this.id}`;
  }

  async keep(lane) {
    const dir = this.trees[lane];
    if (!dir) throw new Error('That result is gone.');
    const branch = await G.keep(this.repo.root, dir, this.repo.head, this.branch, this.title);
    delete this.trees[lane];
    await this.cleanup();
    return branch;
  }

  async drop(lane) {
    if (!this.trees[lane]) return;
    await G.removeTree(this.repo.root, this.trees[lane]);
    delete this.trees[lane];
  }

  async cleanup() { if (this.mixer) { await this.mixer.close().catch(() => {}); this.mixer = null; } for (const l of Object.keys(this.trees)) await this.drop(l).catch(() => {}); }
}
