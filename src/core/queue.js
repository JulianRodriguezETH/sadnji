// A list of tasks that gets done while nobody is looking. Each one is built by both, mixed,
// settled if they contradict each other, tested, and left on a branch of its own.
import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { defaults } from './fader.js';
import { names } from './court.js';
import { git } from './git.js';
import { borrow, isTest } from './mixer.js';
import { NAMES } from './plan.js';
import { Run } from './runner.js';
import { split } from './split.js';

const BOTH = [['in', 'claude'], ['in', 'codex'], ['claude', 'out'], ['codex', 'out']]; const WHO = { both: BOTH, claude: [['in', 'claude'], ['claude', 'out']], codex: [['in', 'codex'], ['codex', 'out']] };
const first = (t) => t.trim().split('\n')[0].slice(0, 90);

/** The tests of the project that are not in the result any more. Nobody is there to see one disappear, so it is said. */
async function gone(root, base, branch) {
  const files = (await git(root, 'diff', '--name-only', '--no-renames', base, branch)).split('\n').filter((f) => f && isTest(f)); if (!files.length) return [];
  const at = async (ref) => (await Promise.all(files.map((f) => git(root, 'show', `${ref}:${f}`).catch(() => '')))).flatMap((t) => names(t)); const now = new Set(await at(branch)); return [...new Set((await at(base)).filter((n) => !now.has(n)))];
}

export class Queue extends EventEmitter {
  constructor({ file, treeRoot, env = () => process.env, rules = async () => [], models = () => ({}), patience }) { super(); Object.assign(this, { file, treeRoot, env, rules, models, patience, items: [], going: null, run: null }); }

  async load() {
    const all = await readFile(this.file, 'utf8').then(JSON.parse).catch(() => []); this.items = Array.isArray(all) ? all.filter((x) => x?.id && x.root && typeof x.text === 'string') : [];
    for (const x of this.items) if (x.state === 'going') Object.assign(x, { state: 'waiting', now: '', until: null, step: null, team: null }); // the app was closed in the middle
    return this;
  }
  save() { // one write at a time, and never half a file
    this.writing = (this.writing ?? Promise.resolve()).catch(() => {}).then(async () => { await mkdir(path.dirname(this.file), { recursive: true }); await writeFile(`${this.file}.new`, JSON.stringify(this.items)); await rename(`${this.file}.new`, this.file); }); return this.writing;
  }
  async tell() { this.emit('change'); await this.save().catch(() => {}); }

  list(root) { return this.items.filter((x) => x.root === root); }
  get(id) { const x = this.items.find((y) => y.id === id); if (!x) throw new Error('That task is gone.'); return x; }
  async add(root, text) { for (const t of split(text).slice(0, 50)) this.items.push({ id: randomBytes(5).toString('hex'), root, text: t, title: first(t), state: 'waiting', added: Date.now() }); await this.tell(); }
  async remove(id) { const x = this.get(id); if (x.state === 'going') throw new Error('Stop it first.'); if (x.branch) await git(x.root, 'branch', '-D', x.branch).catch(() => {}); this.items = this.items.filter((y) => y !== x); await this.tell(); }
  async again(id) { const x = this.get(id); if (x.state === 'going') return; if (x.branch) await git(x.root, 'branch', '-D', x.branch).catch(() => {}); this.items = [...this.items.filter((y) => y !== x), { id: x.id, root: x.root, text: x.text, title: x.title, state: 'waiting', added: Date.now() }]; await this.tell(); }
  async diff(id) { const x = this.get(id); if (!x.branch) return ''; return git(x.root, 'diff', '--no-color', '--no-ext-diff', '--no-renames', x.base, x.branch).catch(() => { throw new Error('That branch is gone.'); }); }

  /** Works through the list until it is empty, `max` are done, `hours` have gone by, or someone stops it. `who` builds each one: both, or one of them alone. */
  start(root, { cmd, max = Infinity, hours = 0, who = 'both' }) {
    if (this.going) throw new Error('The queue is already going.'); if (!cmd?.trim()) throw new Error('Type the command that runs your tests.'); if (!this.list(root).some((x) => x.state === 'waiting')) throw new Error('There is nothing waiting in the queue.');
    if (!WHO[who]) throw new Error('Choose who builds them.'); this.halt = false; this.root = root; this.why = null; this.late = false; const end = hours > 0 ? Date.now() + hours * 3_600_000 : Infinity; this.began = Date.now();
    this.going = (async () => {
      let last = null;
      for (let n = 0; n < max && !this.halt; n++) {
        const x = this.list(root).find((y) => y.state === 'waiting'); if (!x) break; if (Date.now() >= end) { this.late = true; break; } const at = Date.now(); Object.assign(x, { state: 'going', now: who === 'both' ? 'Both are building it' : `${NAMES[who]} is building it`, at, note: '', tokens: 0, step: 0, team: Object.fromEntries((who === 'both' ? ['claude', 'codex'] : [who]).map((a) => [a, { is: 'on', at: '' }])) }); await this.tell();
        let r; try { r = await this.work(x, cmd.trim(), who); } catch (e) { r = { state: 'failed', note: e.message }; }
        const lost = r.branch ? await gone(x.root, r.base, r.branch).catch(() => []) : []; if (lost.length) { r.state = 'check'; r.note += ` It took out ${lost.length === 1 ? 'a test you had' : `${lost.length} tests you had`}: ${lost.slice(0, 4).join(', ')}${lost.length > 4 ? ' and more' : ''}.`; }
        if (this.halt) r = { state: 'waiting', note: '' }; Object.assign(x, r, { now: '', until: null, step: null, team: null, ms: Date.now() - at, ended: Date.now() }); await this.tell();
        if (r.state === 'failed' && r.note === last && !/changed a file/.test(r.note)) { this.why = `It stopped: two tasks in a row failed the same way. ${r.note}`; break; } last = r.state === 'failed' ? r.note : null; // whatever it is, the next ones would fail too
      }
    })().finally(async () => { this.going = null; this.root = null; await this.tell(); this.emit('end', this.halt); });
    this.emit('change');
  }
  async stop() { this.halt = true; this.run?.hold(); this.run?.stop(); await this.going; }

  async work(x, cmd, who = 'both') {
    const run = new Run({ project: x.root, prompt: x.text, cables: WHO[who], rounds: 1, testCmd: '', treeRoot: this.treeRoot, env: this.env(), rules: await this.rules(x.root), models: this.models() }); this.run = run; run.waits = true; Object.assign(run.patience, this.patience);
    const said = []; let bad = null; let slept = 0; let asleep = 0; let doing = x.now; const beds = {}; const step = (s, n = 2) => { doing = s; x.step = n; show(); }; let told = 0; const live = () => { x.tokens = run.used; if (Date.now() - told > 400) { told = Date.now(); this.emit('change'); } };
    const show = () => { const [who] = Object.entries(beds).sort((a, b) => a[1] - b[1]); x.until = who?.[1] ?? null; x.now = who ? `${NAMES[who[0]]} is out of usage` : doing; this.emit('change'); };
    run.on('event', (e) => {
      const one = x.team?.[e.agent]; if (one && e.type === 'begin') Object.assign(one, { is: 'on', at: '' }); else if (one && e.type === 'finish') Object.assign(one, { is: e.ok === false ? 'out' : 'done', at: '' }); else if (one && e.type === 'agent' && e.kind === 'tool') { one.at = `${e.tool} ${e.target ?? ''}`.trim().slice(0, 90); live(); } // who is doing what, for whoever is looking
      if (one && ['begin', 'finish'].includes(e.type)) { told = 0; live(); }
      if (e.type === 'limit') { if (one) one.is = e.until ? 'rest' : 'on'; if (e.until) { asleep ||= Date.now(); beds[e.agent] = e.until; } else { delete beds[e.agent]; if (!Object.keys(beds).length) { slept += Date.now() - asleep; asleep = 0; } } show(); }
      else if (e.type === 'failed') bad = e.error; else if (e.type === 'note' && /dropped out/.test(e.text)) said.push(e.text); else if (e.type === 'court') step(e.step === 'judge' ? 'They disagree. Ruling on it' : e.step === 'fix' ? `${NAMES[e.who]} is fixing what is left` : 'Testing the result');
    });
    const end = (state, note, more = {}) => ({ state, note: [note, ...said, slept > 60_000 ? `It waited ${Math.round(slept / 60_000)} min for more usage.` : ''].filter(Boolean).join(' '), tokens: run.used, base: run.repo?.head, ...more }); const halted = () => { if (this.halt) throw new Error('Stopped'); };
    try {
      await run.start(); halted(); if (bad) return end('failed', said.length ? '' : bad);
      if (!run.mixer) { // only one of them has something to show
        const l = run.lanes.find((y) => y.files.length); if (!l) return end('failed', who === 'both' ? 'Neither of them changed a file.' : `${NAMES[who]} did not change any file.`); const dir = run.trees[l.lane]; step('Testing the result'); await borrow(x.root, dir); const r = await run.shell(cmd, dir); halted();
        const branch = await run.keep(l.lane); return end(r.code === 0 ? 'done' : 'check', `${who === 'both' ? 'Only ' : ''}${NAMES[l.lane]}'s version. ${r.code === 0 ? 'Every test passes.' : 'Its tests do not pass.'}`, { branch });
      }
      const m = run.mixer; step('Looking for the best mix', 1); const b = await m.best(cmd); b.by = Object.values(b.pick).includes('codex') && !Object.values(b.pick).includes('claude') ? 'codex' : 'claude'; halted(); let { pick, pass } = b; let rulings = []; let note = `The mix of both passes every test.`;
      if (pass && b.suites.project) note = `${NAMES[b.by]}'s version. Your tests pass, but neither of them wrote new ones.`;
      else if (pass && Object.keys(b.suites).length === 1) note = `Only ${NAMES[Object.keys(b.suites)[0]]} wrote tests, and they pass.`;
      else if (pass) { const sides = new Set(Object.values(pick)); if (sides.size === 1 && !sides.has('both')) note = `${NAMES[[...sides][0]]}'s code passes the tests of both.`; }
      else if (b.suites.claude !== undefined && b.suites.codex !== undefined) { const r = await run.settle(cmd); halted(); if (r) { ({ pick, pass } = r); rulings = r.points.map(({ name, keep, why, judge }) => ({ name, keep, why, judge })); note = `They disagreed on ${rulings.length} ${rulings.length === 1 ? 'point' : 'points'}. ${pass ? 'Settled, and every test passes.' : 'Settled, but some tests still fail.'}`; } else note = 'No mix passes every test.'; }
      else note = 'The tests do not pass.';
      const learned = pass && rulings.length ? run.lessons() : []; const branch = await m.keep(pick ?? defaults(m.view(), 0), run.branch); run.mixer = null; return end(pass ? 'done' : 'check', note, { branch, rulings, learned });
    } finally { this.run = null; await run.cleanup().catch(() => {}); }
  }
}
