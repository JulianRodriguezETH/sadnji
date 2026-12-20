// A project built from the file that describes it. One agent reads it and splits it into parts, says which ones are
// already there, and is in charge: it writes what each part has to be and looks at what comes back. The other one builds
// them, one on top of the other, each one tested before the next.
// Everything grows on one branch, and the user's folder does not move until they save it.
import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { verdict } from './adapters.js';
import { slim, slimLog } from './lean.js';
import { names } from './court.js';
import { addTree, git, inspect, leaveOut } from './git.js';
import { borrow, isTest } from './mixer.js';
import { percent } from './percent.js';
import { NAMES } from './plan.js';
import * as P from './prompts.js';
import { Run } from './runner.js';

const WHO = { claude: [['in', 'claude'], ['claude', 'out']], codex: [['in', 'codex'], ['codex', 'out']] };
const first = (t) => t.trim().split('\n')[0].replace(/[*_`#]+/g, '').trim().slice(0, 90); const id = () => randomBytes(5).toString('hex');
const part = (text, more = {}) => { const [a, ...b] = text.trim().split('\n'); return { id: id(), title: first(a), what: (a.trim().length > 90 ? [a, ...b] : b).join('\n').trim(), size: 2, state: 'waiting', ...more }; };

/** What the one who read the file answered: the commands, and the parts with their size and whether they are there already. */
export function parts(text) {
  const t = String(text ?? '').replace(/\r/g, ''); const line = (k) => { const v = t.match(new RegExp(`^[\\s*_]*${k}[*_]*:[*_]*[ \\t]*(.+)$`, 'im'))?.[1].trim().replace(/^`+|`+$/g, '') ?? ''; return /^none\b/i.test(v) || v.length > 200 ? '' : v; };
  const at = [...t.matchAll(/^[\s*#_]*PART\s+\d+\s*\|\s*(DONE|TODO)\s*\|\s*([123])\s*\|\s*(.+?)[*_\s]*$/gim)];
  return { say: line('SAY'), setup: line('SETUP'), tests: line('TESTS'), parts: at.slice(0, 40).map((m, i) => ({ id: id(), title: first(m[3]), what: t.slice(m.index + m[0].length, at[i + 1]?.index ?? t.length).trim().slice(0, 4000), size: Number(m[2]), state: m[1].toUpperCase() === 'DONE' ? 'done' : 'waiting', ...(m[1].toUpperCase() === 'DONE' ? { was: true } : {}) })) };
}

/** What is missing from the file before anything can be built well: why, and the questions with the answers to choose from. */
export function asks(text) {
  const t = String(text ?? '').replace(/\r/g, ''); if (!/^[\s*_#]*NOT ENOUGH\b/im.test(t)) return null; const at = [...t.matchAll(/^[\s*#_]*ASK\s+\d+\s*\|\s*(.+?)[*_\s]*$/gim)];
  const list = at.slice(0, 6).map((m, i) => ({ q: m[1].slice(0, 300), options: [...t.slice(m.index + m[0].length, at[i + 1]?.index ?? t.length).matchAll(/^\s*[-*]\s+(.+?)\s*$/gm)].slice(0, 4).map((o) => o[1].replace(/^\*+|\*+$/g, '').slice(0, 200)) })); return list.length ? { why: t.match(/^[\s*_#]*NOT ENOUGH[*_]*:?[*_]*[ \t]*(.*)$/im)[1].trim().slice(0, 400), list } : null;
}

/** The tests of the project that are not in the result any more. Nobody is there to see one disappear, so it is said. */
async function gone(root, base, branch) {
  const files = (await git(root, 'diff', '--name-only', '--no-renames', base, branch)).split('\n').filter((f) => f && isTest(f)); if (!files.length) return [];
  const at = async (ref) => (await Promise.all(files.map((f) => git(root, 'show', `${ref}:${f}`).catch(() => '')))).flatMap((t) => names(t)); const now = new Set(await at(branch)); return [...new Set((await at(base)).filter((n) => !now.has(n)))];
}

export { percent };

export class Queue extends EventEmitter {
  constructor({ file, treeRoot, env = () => process.env, rules = async () => [], models = () => ({}), patience }) { super(); Object.assign(this, { file, treeRoot, env, rules, models, patience, plans: [], going: null, run: null }); }

  async load() {
    const all = await readFile(this.file, 'utf8').then(JSON.parse).catch(() => []); this.plans = (Array.isArray(all?.plans) ? all.plans : []).filter((p) => p?.id && p.root && Array.isArray(p.parts));
    if (Array.isArray(all)) for (const x of all.filter((y) => y?.root && typeof y.text === 'string' && ['waiting', 'going'].includes(y.state))) (this.of(x.root) ?? this.make(x.root, { name: 'Your list', text: '' })).parts.push(part(x.text)); // the list of the versions before
    for (const p of this.plans) { if (p.state !== 'done') p.state = 'waiting'; for (const x of p.parts) if (x.state === 'going') Object.assign(x, { state: 'waiting', now: '', until: null, step: null, team: null, acts: 0 }); } // the app was closed in the middle
    return this;
  }
  save() { // one write at a time, and never half a file
    this.writing = (this.writing ?? Promise.resolve()).catch(() => {}).then(async () => { await mkdir(path.dirname(this.file), { recursive: true }); await writeFile(`${this.file}.new`, JSON.stringify({ plans: this.plans })); await rename(`${this.file}.new`, this.file); }); return this.writing;
  }
  async tell() { this.emit('change'); await this.save().catch(() => {}); }

  of(root) { return this.plans.find((p) => p.root === root) ?? null; }
  make(root, { name, text }) { const p = { id: id(), root, name, text, say: '', state: 'waiting', parts: [], cmd: '', setup: '', tip: null, branch: null, why: '', read: !text, checked: !text, tokens: 0, ms: 0 }; this.plans = [...this.plans.filter((x) => x.root !== root), p]; return p; }
  busy(p) { return !!this.going && this.plan === p; }

  /** A file that says what the project is, or a few words that do. It takes the place of the plan there was. */
  async open(root, { name, text }) {
    if (!text?.trim()) throw new Error('That file is empty.'); if (text.length > 100_000) throw new Error('That file is too long. The limit is 100,000 characters.'); if (this.busy(this.of(root))) throw new Error('Stop it first.');
    await this.clear(root); const p = this.make(root, { name, text: text.trim() }); await this.tell(); return p;
  }
  async clear(root) { const p = this.of(root); if (!p) return; if (this.busy(p)) throw new Error('Stop it first.'); if (p.branch) await git(p.root, 'branch', '-D', p.branch).catch(() => {}); this.plans = this.plans.filter((x) => x !== p); await this.tell(); }
  /** The user looked at a part that did not pass and wants it as it is. */
  async accept(root) { const p = this.of(root); const x = p?.parts.find((y) => y.state === 'check'); if (!x || this.busy(p)) return; x.state = 'done'; await this.grow(p, x); await this.tell(); }
  async diff(root, n) { const p = this.of(root); const x = p?.parts.find((y) => y.id === n); if (!x?.tip) return ''; return git(p.root, 'diff', '--no-color', '--no-ext-diff', '--no-renames', x.base, x.tip).catch(() => { throw new Error('That version is gone.'); }); }

  async grow(p, x) { p.branch ??= `sadnji/project-${p.id.slice(0, 6)}`; await git(p.root, 'branch', '-f', p.branch, x.tip); p.tip = x.tip; p.saved = false; }
  /** Where the next part starts: on top of the ones before, or on the user's own branch when it already has them. */
  async base(p) { const head = (await git(p.root, 'rev-parse', 'HEAD')).trim(); if (!p.tip) return head; return git(p.root, 'merge-base', '--is-ancestor', p.tip, head).then(() => head, () => p.tip); }

  /** Reads the file if it has not been read, and builds part after part until all are done, one gets stuck, or someone stops it. */
  start(root, { cmd = '', who = 'both', lead = 'claude' } = {}) {
    if (this.going) throw new Error('It is already building.'); const p = this.of(root); if (!p) throw new Error('Drop your CLAUDE.md first.'); if ((who !== 'both' && !WHO[who]) || !WHO[lead]) throw new Error('Choose who builds it.');
    if (p.ask) throw new Error('Answer the questions first.');
    Object.assign(this, { halt: false, root, plan: p, broken: new Set() }); Object.assign(p, { state: 'going', why: '', who, lead, at: Date.now() }); const typed = cmd.trim(); if (typed) p.cmd = typed;
    for (const x of p.parts) if (['failed', 'check'].includes(x.state)) x.state = 'waiting';
    this.going = (async () => {
      if (!p.read && !(await this.plot(p, who))) return;
      for (;;) {
        if (this.halt) break; const x = p.parts.find((y) => y.state === 'waiting');
        if (!x) { if (!p.checked && (await this.review(p, who))) continue; if (!this.halt) p.state = 'done'; break; }
        if (!p.cmd) throw new Error(`They found no way to test it. Say in ${p.name} how it is tested, and drop it again.`);
        if (!(await this.build(p, x, who))) break;
      }
    })().catch((e) => { if (!this.halt) p.why = e.message; }).finally(async () => { if (p.state !== 'done') p.state = 'waiting'; p.ms += Date.now() - p.at; p.at = null; p.now = ''; p.until = null; this.going = null; this.root = null; this.plan = null; await this.tell(); this.emit('end', { plan: p, stopped: this.halt }); });
    this.emit('change');
  }
  async stop() { this.halt = true; this.run?.hold(); this.run?.stop(); await this.going; }

  /** One of them reads and answers. It works on a copy, and if one cannot, the other does it. */
  async consult(p, who, prompt, now, more) {
    let bad; const l = who === 'both' ? [p.lead, p.lead === 'claude' ? 'codex' : 'claude'] : [who]; for (const a of l) {
      const run = new Run({ project: p.root, prompt, cables: WHO[a], rounds: 1, testCmd: '', treeRoot: this.treeRoot, env: this.env(), models: { ...this.models(), ...more }, lone: true }); this.run = run; run.waits = a === l.at(-1); Object.assign(run.patience, this.patience); p.now = `${NAMES[a]} ${now}`; this.emit('change');
      run.on('event', (e) => { if (e.type === 'limit') { p.until = e.until; this.emit('change'); } else if (e.type === 'agent' && e.kind === 'tool') { p.doing = `${e.tool} ${e.target ?? ''}`.trim().slice(0, 90); this.emit('change'); } });
      try { const r = await inspect(p.root); if (!r.ok) throw new Error(r.error); run.repo = r; const dir = path.join(this.treeRoot, `${run.id}-plan`); await addTree(r.root, await this.base(p), dir); run.trees.plan = dir; if (this.halt) throw new Error('Stopped'); return (await run.ask(a, 'plan', 'plans', 'read', prompt, { fresh: true })).text; } catch (e) { if (this.halt) throw e; bad ??= e; } finally { p.tokens += run.used; p.spent = { ...p.spent, [a]: (p.spent?.[a] ?? 0) + run.used }; p.doing = ''; p.until = null; this.run = null; await run.cleanup().catch(() => {}); }
    } throw bad;
  }
  async plot(p, who) {
    await leaveOut(p.root).catch(() => {}); const text = await this.consult(p, who, P.plot(p.name, p.text, p.cmd, p.told), `is reading ${p.name}`); const ask = !p.told && asks(text); if (ask) { p.ask = ask; await this.tell(); return false; }
    const r = parts(text); if (!r.parts.length) throw new Error(`It did not find what to build in ${p.name}. Say in it what the project has to do.`);
    Object.assign(p, { say: r.say, setup: r.setup, cmd: p.cmd || r.tests, read: true, parts: [...r.parts, ...p.parts] }); await this.tell(); return true;
  }
  /** The answers become part of the file, so everyone who builds reads them too. */
  async answer(root, list) {
    const p = this.of(root); if (!p?.ask || this.busy(p)) throw new Error('There is nothing to answer.'); const said = p.ask.list.map(({ q, options }, i) => `- ${q}\n  ${String(list?.[i] ?? '').trim().slice(0, 2000) || options[0] || 'Decide it yourself.'}`);
    p.text += `\n\n## Answers from the user\n\n${said.join('\n')}`; p.ask = null; p.told = true; await this.tell();
  }
  /** Before saying 100, the file is read once more against what was built. What is missing becomes another part. */
  async review(p, who) {
    if (!p.parts.some((x) => !x.was)) { p.checked = true; return false; } const r = parts(await this.consult(p, who, P.missing(p.name, p.text, p.parts.map((x) => x.title)), `is checking it against ${p.name}`, this.models().claude ? {} : { claude: 'sonnet' })); p.checked = true; const more = r.parts.filter((x) => x.state === 'waiting').slice(0, 6).map((x) => ({ ...x, late: true })); p.parts.push(...more); await this.tell(); return more.length > 0;
  }

  /** Who builds: not the one in charge, unless the other cannot, is out of usage, or has failed twice. */
  turn(p, stuck) {
    const can = [p.lead === 'claude' ? 'codex' : 'claude', p.lead].filter((a) => !this.broken.has(a)); const free = can.filter((a) => !(p.rest?.[a] > Date.now())); const l = free.length ? free : can; return stuck ? l.at(-1) : l[0];
  }
  /** The one in charge reads what changed in a part. Returns what has to be fixed, or nothing. */
  async look(p, x, from, tip) {
    const a = p.lead; const run = new Run({ project: p.root, prompt: x.title, cables: WHO[a], rounds: 1, testCmd: '', treeRoot: this.treeRoot, env: this.env(), models: x.size < 3 && !this.models().claude ? { ...this.models(), claude: 'sonnet' } : this.models(), lone: true }); this.run = run; Object.assign(run.patience, this.patience); Object.assign(x, { step: 2, now: `${NAMES[a]} is checking it`, team: { [a]: { is: 'on', at: 'reads what changed' } } }); this.emit('change');
    try {
      const i = await inspect(p.root); run.repo = i; const dir = path.join(this.treeRoot, `${run.id}-look`); await addTree(p.root, tip, dir); run.trees.look = dir; const d = slim(await git(p.root, 'diff', '--no-color', '--no-ext-diff', '--no-renames', from, tip)).text; if (this.halt) return '';
      const { text } = await run.ask(a, 'look', 'checks', 'read', P.look({ title: x.title, what: x.what, diff: d, who: NAMES[a === 'claude' ? 'codex' : 'claude'] }), { fresh: true }); x.seen = a; return verdict(text) === 'APPROVED' ? '' : text.replace(/^\W*VERDICT:.*$/gim, '').trim().slice(0, 6000);
    } catch { return ''; } finally { x.used = (x.used ?? 0) + run.used; p.spent = { ...p.spent, [a]: (p.spent?.[a] ?? 0) + run.used }; this.run = null; await run.cleanup().catch(() => {}); } // without a check, the tests have the last word
  }
  /** Small and medium parts do not need the biggest model. A model the user chose is always respected. */
  sized(x, n) { const m = this.models(); return n ? { models: m } : { models: { ...m, claude: m.claude ?? (x.size < 3 ? 'sonnet' : null) }, effort: m.codex ? undefined : [, 'low', 'medium'][x.size] }; }

  /** One part: built, tested, and read by the one in charge when it is not a small one. Returns whether to go on. */
  async build(p, x, who) {
    const at = Date.now(); const cmd = p.setup && p.setup !== p.cmd ? `${p.setup} && ${p.cmd}` : p.cmd; const from = await this.base(p); let base = from; let r; let out = ''; let n = 0; let half = false; let notes = ''; let seen = false; Object.assign(x, { note: '', tokens: 0, far: 0, seen: null, used: 0 }); let used = 0; const by = new Set();
    for (;;) {
      const a = who === 'both' ? this.turn(p, n === 2) : who; const other = a === 'claude' ? 'codex' : 'claude';
      Object.assign(x, { state: 'going', at, now: notes ? `${NAMES[a]} is fixing what ${NAMES[p.lead]} saw` : n ? `${NAMES[a]} is fixing what does not pass` : half ? `${NAMES[a]} is finishing it` : `${NAMES[a]} is building it`, step: 0, acts: 0, team: { [a]: { is: 'on', at: '' } } }); await this.tell();
      const prompt = P.piece({ title: x.title, what: x.what, n: p.parts.indexOf(x) + 1, of: p.parts.length, name: p.name, text: p.text, before: p.parts.filter((y) => y.state === 'done').map((y) => y.title), after: p.parts.filter((y) => y.state === 'waiting').map((y) => y.title), cmd, again: n > 0 && !notes, half, out, notes, boss: NAMES[p.lead] });
      try { r = await this.work(x, { root: p.root, base, from, prompt, cmd, who: a, relay: who === 'both' && !this.broken.has(other) && !(p.rest?.[other] > Date.now()), ...this.sized(x, n) }); } catch (e) { r = { state: 'failed', note: e.message }; }
      used += r.tokens ?? 0; p.spent = { ...p.spent, [a]: (p.spent?.[a] ?? 0) + (r.tokens ?? 0) }; if (this.halt) break;
      if (r.state === 'relay') { p.rest = { ...p.rest, [a]: r.until }; if (r.tip) { base = r.tip; half = true; by.add(a); x.far = Math.max(x.far, 0.3); } continue; }
      if (r.state === 'failed' && who === 'both' && !this.broken.has(other)) { this.broken.add(a); continue; } // this one cannot work: not installed, not signed in
      if (r.branch) { r.tip = (await git(p.root, 'rev-parse', r.branch)).trim(); await git(p.root, 'branch', '-D', r.branch).catch(() => {}); by.add(a); } if (r.tip) base = r.tip;
      half = false; notes = '';
      if (r.state === 'done' && who === 'both' && !seen && x.size > 1 && a !== p.lead && !this.broken.has(p.lead) && !(p.rest?.[p.lead] > Date.now())) { seen = true; x.far = 0.85; notes = await this.look(p, x, from, base); if (this.halt) break; if (notes) continue; }
      if (r.state !== 'check' || ++n === (who === 'both' ? 3 : 2)) break; x.far = Math.max(x.far, 0.6); out = r.out ? slimLog(r.out).text : '';
    }
    used += x.used; p.tokens += used; const ms = Date.now() - at; if (this.halt) { Object.assign(x, { state: 'waiting', note: '', now: '', until: null, step: null, team: null, far: 0, tokens: 0 }); await this.tell(); return false; }
    if (r.tip && by.size) r.note = `Built by ${[...by].map((a) => NAMES[a]).join(' and ')}${x.seen && !by.has(x.seen) ? `, checked by ${NAMES[x.seen]}` : ''}. ${r.note}`; const lost = r.tip && r.state === 'done' ? await gone(p.root, from, r.tip).catch(() => []) : []; if (lost.length) r.note += ` It took out ${lost.length === 1 ? 'a test there was' : `${lost.length} tests there were`}: ${lost.slice(0, 4).join(', ')}${lost.length > 4 ? ' and more' : ''}.`;
    Object.assign(x, { state: r.state === 'same' ? 'done' : r.state, note: r.note, base: from, tip: r.tip ?? null, tokens: used, ms, now: '', until: null, step: null, team: null });
    if (x.state === 'done') { if (x.tip) await this.grow(p, x); } else p.why = x.state === 'check' ? `The tests of "${x.title}" do not pass, and they could not fix it.` : x.note;
    await this.tell(); return x.state === 'done';
  }

  async work(x, { root, base, from, prompt, cmd, who, relay, models, effort }) {
    const run = new Run({ project: root, base, prompt, cables: WHO[who], rounds: 1, testCmd: '', treeRoot: this.treeRoot, env: this.env(), rules: await this.rules(root), models, effort, lone: true, relay }); this.run = run; run.waits = true; Object.assign(run.patience, this.patience);
    let bad = null; let slept = 0; let asleep = 0; const doing = x.now; let told = 0; const live = () => { x.tokens = run.used; if (Date.now() - told > 400) { told = Date.now(); this.emit('change'); } };
    run.on('event', (e) => {
      const one = x.team?.[e.agent]; if (one && e.type === 'finish') Object.assign(one, { is: e.ok === false ? 'out' : 'done', at: '' }); else if (one && e.type === 'begin') Object.assign(one, { is: 'on', at: '' }); else if (one && e.type === 'agent' && e.kind === 'tool') { one.at = `${e.tool} ${e.target ?? ''}`.trim().slice(0, 90); x.acts = (x.acts ?? 0) + 1; live(); } // what it is doing, for whoever is looking
      if (one && ['begin', 'finish'].includes(e.type)) { told = 0; live(); }
      if (e.type === 'limit') { if (one) one.is = e.until ? 'rest' : 'on'; if (e.until) asleep = Date.now(); else slept += Date.now() - asleep; x.until = e.until; x.now = e.until ? `${NAMES[e.agent]} is out of usage` : doing; this.emit('change'); } else if (e.type === 'failed') bad = e.error;
    });
    const end = (state, note, more = {}) => ({ state, note: [note, slept > 60_000 ? `It waited ${Math.round(slept / 60_000)} min for more usage.` : ''].filter(Boolean).join(' '), tokens: run.used, ...more }); const halted = () => { if (this.halt) throw new Error('Stopped'); };
    try {
      await run.start(); halted(); if (run.relayed) return end('relay', '', { until: run.relayed, tip: run.left }); if (bad) return end('failed', bad);
      const l = run.lanes[0]; const wrote = l.files.length > 0; if (!wrote && base === from) return end('same', 'There was nothing left to change here.');
      x.step = 2; x.now = 'Testing it'; this.emit('change'); const dir = run.trees[l.lane]; await borrow(root, dir); const r = await run.shell(cmd, dir); halted();
      return end(r.code === 0 ? 'done' : 'check', r.code === 0 ? 'Every test passes.' : 'Its tests do not pass.', { ...(wrote ? { branch: await run.keep(l.lane) } : { tip: base }), out: r.code ? r.output : '' });
    } finally { this.run = null; await run.cleanup().catch(() => {}); }
  }
}
