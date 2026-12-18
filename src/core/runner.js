import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { command, parse, verdict } from './adapters.js';
import { plan, NAMES } from './plan.js';
import * as P from './prompts.js';
import * as G from './git.js';
import { slim, slimLog, tokens } from './lean.js';
import { Mixer, borrow } from './mixer.js';

const win = process.platform === 'win32';

/** One run of a patch. Emits 'event' with plain objects the interface can draw. */
export class Run extends EventEmitter {
  constructor({ project, prompt, cables, rounds, testCmd, treeRoot, env = process.env }) {
    super();
    Object.assign(this, { project, prompt, testCmd, treeRoot, env });
    this.id = randomBytes(4).toString('hex');
    this.plan = plan(cables, { rounds });
    this.kids = new Set();
    this.trees = {};
    this.sessions = {};
    this.failed = new Set();
    this.saved = 0; // characters that were never sent
    this.stopped = false;
  }

  say(e) { this.emit('event', { run: this.id, at: Date.now(), ...e }); }

  async start() {
    const p = this.plan;
    try {
      if (!p.ok) throw new Error(p.error);
      const tests = p.groups.flat().some((s) => s.op === 'test');
      if (tests && !this.testCmd?.trim()) throw new Error('Type a test command in the Test module, or unplug it.');
      const repo = await G.inspect(this.project);
      if (!repo.ok) throw new Error(repo.error);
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
  build({ agent, lane }) { return this.ask(agent, lane, 'builds', 'write', P.build(this.prompt, this.plan.finals.length > 1)); }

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
  async ask(agent, lane, verb, role, prompt, { fresh, images } = {}) {
    if (this.stopped) throw new Error('Stopped');
    const key = `${agent}:${lane}`;
    const { bin, args } = command(agent, { role, session: fresh ? undefined : this.sessions[key], allow: this.allow, dirs: this.dirs, images });
    this.say({ type: 'begin', agent, lane, verb });
    let last = '';
    let end = null;
    let err = '';
    const child = this.spawn(bin, args, this.trees[lane]);
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
    const closed = new Promise((ok) => {
      child.on('error', (e) => ok(e.code === 'ENOENT' ? `${NAMES[agent]} is not installed, or not on your PATH.` : e.message));
      child.on('close', (code) => ok(code ? `exit code ${code}` : null));
    });
    for await (const line of createInterface({ input: child.stdout })) {
      for (const e of parse(agent, line)) {
        if (e.session && !fresh) this.sessions[key] = e.session;
        if (e.kind === 'text') last = e.text;
        if (e.kind === 'end') end = { ...end, ...e };
        else if (e.kind === 'warn') err = e.text;
        this.say({ type: 'agent', agent, lane, ...e });
      }
    }
    const bad = await closed;
    const ok = !!end?.ok && !bad;
    this.say({ type: 'finish', agent, lane, verb, ok });
    if (this.stopped) throw new Error('Stopped');
    if (!ok) throw new Error(`${NAMES[agent]} stopped early. ${end?.error || err.trim().split('\n').pop() || bad || ''}`.trim());
    return { text: end.text || last };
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
      const end = (code) => { this.say({ type: 'finish', agent: 'test', verb: 'tests', ok: code === 0 }); ok({ code, output }); };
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

  stop() {
    this.stopped = true;
    for (const c of this.kids) {
      if (!c.pid) continue;
      if (win) spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true });
      else {
        const kill = (sig) => { try { process.kill(-c.pid, sig); } catch { /* already gone */ } };
        kill('SIGTERM');
        setTimeout(() => this.kids.has(c) && kill('SIGKILL'), 3000).unref();
      }
    }
  }

  // ---- results ----
  get title() { return this.prompt.trim().split('\n')[0].slice(0, 70); }
  get branch() {
    const slug = this.prompt.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32).replace(/-$/, '') || 'change';
    return `sadnjiqnd/${slug}-${this.id}`;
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
