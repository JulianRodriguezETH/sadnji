// One terminal for both. Claude and Codex share a conversation and a working copy:
// the first one acts, the second one sees it, corrects it or goes on from there.
// Each turn is saved on its own branch, so nothing is lost and your folder waits.
import path from 'node:path';
import { Run } from './runner.js';
import { NAMES } from './plan.js';
import * as P from './prompts.js';
import * as G from './git.js';
import { verdict } from './adapters.js';
import { orders, words } from './lead.js';
import { slim, slimLog } from './lean.js';
import { borrow } from './mixer.js';

const OUT = /not (logged|signed) in|\/login|codex login|invalid api key|\b401\b|oauth token|unauthorized/i;
const OTHER = { claude: 'codex', codex: 'claude' };

export class Duo extends Run {
  constructor(o) { super({ ...o, prompt: '', cables: [] }); this.log = []; this.seen = { claude: 0, codex: 0 }; this.links = []; this.here = o.here ?? { claude: true, codex: true }; this.direct = !!o.direct; this.steps = []; }
  get branch() { return `sadnji/together-${this.id}`; }
  get dir() { return this.direct ? this.repo?.root : this.trees.duo; }
  where() { return this.dir; }

  /** In the user's own folder: whatever they had half done gets a commit of its own first, so undoing never takes it away. */
  async settle1() {
    const r = await G.inspect(this.project); if (!r.ok) throw new Error(r.error); if (r.branch === 'HEAD') throw new Error('This project is not on a branch right now. Switch to one first.'); if (/^(UU|AA|DD|AU|UA|DU|UD) /m.test(await G.git(r.root, 'status', '--porcelain'))) throw new Error('There is a merge half done in this project. Finish it first.');
    this.repo = r; this.tip = r.head; await G.leaveOut(r.root); const d = await G.diff(r.root, r.head); if (d.files.length) { await this.commit('What was there before'); this.say({ type: 'note', text: `You had ${d.files.length} unsaved ${d.files.length === 1 ? 'file' : 'files'}. ${d.files.length === 1 ? 'It has' : 'They have'} a commit of ${d.files.length === 1 ? 'its' : 'their'} own now, so nothing of yours gets mixed in.` }); }
    this.from = this.tip;
  }

  /** The shared copy is made on the first message, so opening the app touches nothing. */
  ready() {
    if (this.direct) return this.settle1();
    return (this.opening ??= (async () => {
      const r = await G.inspect(this.project); if (!r.ok) throw new Error(r.error); this.repo = r; this.tip = r.head; const dir = path.join(this.treeRoot, `${this.id}-duo`); await G.addTree(r.root, r.head, dir); this.trees.duo = dir;
      await G.git(dir, 'switch', '-c', this.branch); await borrow(r.root, dir); if (r.dirty) this.say({ type: 'note', text: `They start from your last commit. ${r.dirty} unsaved ${r.dirty === 1 ? 'change is' : 'changes are'} not included.` });
    })().catch((e) => { this.opening = null; throw e; }));
  }

  /** "@claude ..." or "@codex ..." talks to one. Anything else goes to both. */
  static to(text) { const m = text.match(/^\s*@(claude|codex)\b[\s,:]*/i); return m ? { only: m[1].toLowerCase(), text: text.slice(m[0].length).trim() } : { only: null, text: text.trim() }; }

  async send(raw, files = [], { lead = null, cmd = '' } = {}) {
    if (this.going) throw new Error('They are still working.'); const { only, text } = Duo.to(raw); if (!text && !files.length) throw new Error('Write something first.'); if (only && !this.here[only]) throw new Error(`${NAMES[only]} is not installed on this computer.`);
    const team = (only ? [only] : ['claude', 'codex']).filter((a) => this.here[a]); if (!team.length) throw new Error('Install Claude Code or Codex first.');
    this.going = true; this.stopped = false;
    try { await this.ready(); } catch (e) { this.going = false; this.say({ type: 'idle' }); throw e; }
    this.log.push({ who: 'user', text, files }); this.dirs = [...new Set([...(this.dirs ?? []), ...files.map((f) => f.dir)])]; this.about = text || files[0].name;
    this.how = { lead, cmd: cmd.trim() }; if (!only && OTHER[lead] && team.length === 2) await this.led(lead, OTHER[lead], cmd.trim()); else await this.turns(team);
  }

  /** What this agent has not seen of the conversation, with its pictures. */
  news(agent) { const news = this.log.slice(this.seen[agent]); return { images: news.flatMap((n) => n.files ?? []).flatMap((f) => (f.image ? [f.path] : f.pages ?? [])), text: P.together({ me: NAMES[agent], other: NAMES[OTHER[agent]], first: !this.sessions[`${agent}:duo`], news }) }; }

  /** One decides and checks, the other does the work, task by task. */
  async led(boss, worker, cmd) {
    const at = this.log.length; let trouble = null; const halt = () => { if (this.stopped) throw new Error('Stopped'); };
    const ask = async (agent, verb, role, prompt, images) => { halt(); try { return (await this.ask(agent, 'duo', verb, role, prompt, { images })).text; } catch (e) { halt(); e.agent = agent; throw e; } };
    const tell = (i, state, more) => this.say({ type: 'task', i, state, ...more });
    try {
      const b = this.news(boss); const plan = orders(await ask(boss, 'decides', 'read', P.lead(NAMES[worker], b.text, cmd), b.images)); this.seen[boss] = at;
      if (!plan.tasks.length) { this.log.push({ who: boss, text: plan.say, diff: '' }); this.seen[boss] = this.log.length; this.say({ type: 'turn', agent: boss, text: plan.say, files: [], add: 0, del: 0 }); return; }
      const { tasks } = plan; this.say({ type: 'plan', agent: boss, worker, text: plan.say, tasks: tasks.map((t) => t.title) }); const start = this.tip; let end = ''; let told = false; let off = false;
      for (let i = 0; i < tasks.length; i++) {
        const task = tasks[i]; const from = this.tip; const n = i + 1; tell(i, 'going'); let state = 'done'; let why = ''; let rounds = 0;
        const look = async () => { const d = await G.diff(this.dir, from); const t = cmd ? await this.shell(cmd, this.dir) : null; halt(); return { d, pass: t ? t.code === 0 : null, tests: !t ? '' : t.code === 0 ? `The tests pass: ${cmd}` : `The tests fail: ${cmd}\n<output>\n${slimLog(t.output).text}\n</output>` }; };
        try {
          if (off) throw Object.assign(new Error(off), { agent: worker });
          const w = told ? null : this.news(worker); let text = await ask(worker, 'works', 'write', P.order({ me: NAMES[worker], boss: NAMES[boss], news: w?.text, task, n, of: tasks.length }), w?.images); told = true; this.seen[worker] = at;
          for (;;) {
            await this.save(worker, task.title); const { d, tests } = await look(); const last = n === tasks.length; const r = await ask(boss, 'checks', 'read', P.inspect({ worker: NAMES[worker], task, n, of: tasks.length, text, diff: d.files.length ? slim(d.text).text : '', tests, last, left: !last })); const said = words(r);
            if (verdict(r) === 'APPROVED') { const next = orders(r).tasks; if (!last && next.length) { tasks.splice(n, tasks.length, ...next.slice(0, 8 - n)); this.say({ type: 'plan', agent: boss, worker, again: true, tasks: tasks.map((t) => t.title) }); } end = said.user || said.notes || text; break; }
            why = said.notes; if (++rounds > 2) { state = 'taken'; break; } tell(i, 'again', { text: said.notes }); text = await ask(worker, 'fixes', 'write', P.redo(NAMES[boss], said.notes, /^The tests fail/.test(tests) ? tests : ''));
          }
        } catch (e) { if (e.agent !== worker) throw e; off = e.message; why = e.message; state = 'taken'; this.say({ type: 'trouble', agent: worker, text: e.message, out: OUT.test(e.message) }); await this.save(worker, task.title).catch(() => {}); } // it cannot work any more, so the one in charge does the rest
        if (state === 'taken') { tell(i, 'taken'); end = await ask(boss, 'works', 'write', P.take(NAMES[worker], task, why)); await this.save(boss, task.title); }
        const { d, pass } = state === 'taken' ? await look() : { d: await G.diff(this.dir, from), pass: null }; tell(i, 'done', { by: state === 'taken' ? boss : worker, files: d.files, add: d.add, del: d.del, rounds, pass });
      }
      const all = await G.diff(this.dir, start); this.log.push({ who: boss, text: end, diff: '' }); this.say({ type: 'turn', agent: boss, text: end, files: all.files, add: all.add, del: all.del }); this.seen[boss] = this.seen[worker] = this.log.length;
    } catch (e) { await this.save(e.agent ?? boss, this.about).catch(() => {}); if (!this.stopped) { trouble = e; this.say({ type: 'trouble', agent: e.agent ?? boss, text: e.message, out: OUT.test(e.message) }); } } finally { this.done(); }
    if (trouble) throw new Error('Nobody could answer.');
  }

  /** The same message again for the one who could not answer, for example after signing in. */
  async again(agent) {
    if (this.going) throw new Error('They are still working.'); if (!OTHER[agent] || !this.here[agent]) throw new Error('Bad input'); const last = this.log.findLastIndex((n) => n.who === 'user'); if (last < 0 || this.seen[agent] > last) throw new Error('There is nothing left to answer.');
    this.going = true; this.stopped = false; if (this.how?.lead === agent && this.here[OTHER[agent]]) { if (this.direct) await this.settle1(); return this.led(agent, OTHER[agent], this.how.cmd); } if (this.direct) await this.settle1(); await this.turns([agent], this.log.slice(last).some((n) => n.who === OTHER[agent]));
  }

  async turns(team, late) {
    const errors = [];
    try {
      for (const [i, agent] of team.entries()) {
        if (this.stopped) break;
        try {
          const news = this.log.slice(this.seen[agent]); const images = news.flatMap((n) => n.files ?? []).flatMap((f) => (f.image ? [f.path] : f.pages ?? [])); const prompt = P.together({ me: NAMES[agent], other: this.here[OTHER[agent]] ? NAMES[OTHER[agent]] : null, first: !this.sessions[`${agent}:duo`], news, second: late || (i > 0 && errors.length < i) });
          const at = this.log.length; const r = await this.ask(agent, 'duo', 'works', 'write', prompt, { images }); const d = await this.save(agent, this.about); this.seen[agent] = at + 1;
          this.log.push({ who: agent, text: r.text, diff: d ? slim(d.text).text : '' }); this.say({ type: 'turn', agent, text: r.text, files: d?.files ?? [], add: d?.add ?? 0, del: d?.del ?? 0 });
        } catch (e) { await this.save(agent, this.about).catch(() => {}); if (this.stopped) break; errors.push(e.message); this.say({ type: 'trouble', agent, text: e.message, out: OUT.test(e.message) }); }
      }
    } finally { this.done(); }
    if (errors.length === team.length) throw new Error('Nobody could answer.');
  }

  done() { this.going = false; if (this.direct && this.from && this.tip !== this.from) this.steps.push({ from: this.from, to: this.tip }); this.from = this.tip; this.say({ type: 'idle', stopped: this.stopped, undo: this.steps.length, branch: !this.direct && this.tip !== this.repo?.head ? this.branch : null }); }

  async save(who, text) {
    const d = await G.diff(this.dir, this.tip); if (!d.files.length) return null;
    await this.commit(`${NAMES[who] ?? who}: ${text.split('\n')[0].slice(0, 60)}`); return d;
  }
  async commit(message) { await G.git(this.dir, ...await G.signer(this.dir), 'commit', '-m', message); this.tip = (await G.git(this.dir, 'rev-parse', 'HEAD')).trim(); }

  /** Takes back everything the last message did. What is on GitHub already is taken back with a new commit instead. */
  async undo() {
    if (this.going) throw new Error('They are still working.'); const s = this.steps.at(-1); if (!s) throw new Error('There is nothing to undo.'); const root = this.repo.root; const head = (await G.git(root, 'rev-parse', 'HEAD')).trim(); if (head !== s.to) throw new Error('The project has changed since then. Ask them to take it back.');
    const out = (await G.git(root, 'branch', '-r', '--contains', s.to).catch(() => '')).trim();
    try { if (out) await G.git(root, ...await G.signer(root), 'revert', '--no-edit', `${s.from}..${s.to}`); else await G.git(root, 'reset', '--keep', s.from); } catch { if (out) await G.git(root, 'revert', '--abort').catch(() => {}); throw new Error('You changed the same files after that, so it was left as it is.'); }
    this.steps.pop(); this.tip = (await G.git(root, 'rev-parse', 'HEAD')).trim(); this.log.push({ who: 'undo' }); return { left: this.steps.length };
  }

  /** Both know about it from the next message on. */
  link({ id, name, text, allow }) { if (this.links.some((l) => l.id === id)) return; this.links.push({ id, name, allow }); this.log.push({ who: 'link', name, text }); this.allow = this.links.map((l) => l.allow).filter(Boolean); }
  unlink(id) { const l = this.links.find((x) => x.id === id); if (!l) return; this.links = this.links.filter((x) => x !== l); this.allow = this.links.map((x) => x.allow).filter(Boolean); this.log.push({ who: 'unlink', name: l.name }); }

  /** Puts their work in the user's folder, only when asked. */
  async merge() {
    if (this.direct) return; if (this.going) throw new Error('They are still working.'); if (!this.repo || this.tip === this.repo.head) throw new Error('There is nothing new to save.');
    try { await G.git(this.repo.root, 'merge', '--no-edit', this.branch); } catch (e) { await G.git(this.repo.root, 'merge', '--abort').catch(() => {}); throw new Error(`Git could not combine it with your folder: ${e.message.split('\n')[0]} The work is safe on ${this.branch}.`); }
    this.repo.head = this.tip;
  }

  /** A commit hook may have refused a turn. Closing must not lose that work, so it is written down anyway. */
  async rescue() { const d = await G.diff(this.dir, this.tip); if (!d.files.length) return; const c = (await G.git(this.dir, 'commit-tree', await G.writeTree(this.dir), '-p', this.tip, '-m', 'Unsaved work from the shared terminal')).trim(); await G.git(this.dir, 'update-ref', `refs/heads/${this.branch}`, c); this.tip = c; }

  async close() { this.stop(); while (this.going) await new Promise((r) => { setTimeout(r, 50); }); if (this.direct || !this.trees.duo) return; await this.rescue().catch(() => {}); const empty = this.tip === this.repo.head; await this.cleanup(); if (empty) await G.git(this.repo.root, 'branch', '-D', this.branch).catch(() => {}); }
}
