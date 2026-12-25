import { app, BrowserWindow, clipboard, dialog, ipcMain, MessageChannelMain, nativeImage, Notification, powerSaveBlocker, session, shell } from 'electron';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { cpSync, existsSync, realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pty from 'node-pty';
import { learn } from './core/court.js';
import { Run } from './core/runner.js';
import { begin, inspect, git } from './core/git.js';
import { usage } from './core/usage.js';
import { command } from './core/adapters.js';
import { models, named } from './core/models.js';
import { installed, scan, ownTarget } from './core/scan.js';
import { SHELF, commandFor, brief } from './core/tools.js';
import { Where, projectOf } from './core/where.js';
import { Here, nameOf, scan as lookAt } from './core/shell.js';
import { Linked } from './core/linked.js';
import { GitHub, REPO, intro } from './core/github.js';
import { accounts, as, create, KEY } from './core/accounts.js';
import { Duo } from './core/duo.js';
import { percent, Queue } from './core/queue.js';
import { brief as describe } from './core/brief.js';
import { testCommand } from './core/tests.js';
import { take } from './core/drop.js';
import { pdf } from './core/pdf.js';
import { reference } from './core/prompts.js';
import { install, present, AGENTS } from './core/install.js';
import { addTree, removeTree } from './core/git.js';
import { goodName, Machines } from './core/machines.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const page = path.join(here, '..', 'dist', 'index.html');
const win = process.platform === 'win32';
const testing = !!process.env.APP_TEST;
if (testing) app.setPath('userData', process.env.APP_TEST);
else { // the app was called sadnjiqnd before: bring the settings over once
  const now = app.getPath('userData'); const old = path.join(path.dirname(now), 'sadnjiqnd');
  if (!existsSync(path.join(now, 'settings.json')) && existsSync(path.join(old, 'settings.json'))) for (const f of ['settings.json', 'stars.json', 'Local Storage']) try { cpSync(path.join(old, f), path.join(now, f), { recursive: true }); } catch { /* it starts fresh */ }
}
const trees = path.join(app.getPath('userData'), 'worktrees');
const linked = new Linked(path.join(app.getPath('userData'), 'linked'));
const drops = path.join(app.getPath('userData'), 'drops');
// The installer of Warlock, when this copy of the app brings it. Fedora's image is only for Macs with an Apple chip
const warlock = testing && process.env.APP_WARLOCK ? process.env.APP_WARLOCK : process.platform === 'darwin' && process.arch === 'arm64' ? path.join(app.isPackaged ? process.resourcesPath : path.join(here, '../build'), 'warlock.tgz') : null;
const machines = new Machines({ dir: path.join(app.getPath('userData'), 'machines'), own: { bundle: warlock, ...(testing && process.env.APP_PARTS ? { parts: JSON.parse(process.env.APP_PARTS), disk: 4 << 20, room: 1 } : {}) }, ...(testing && process.env.APP_PARTS ? { apple: true } : {}), ...(testing && process.env.APP_UTM !== undefined ? { utm: process.env.APP_UTM || null, ssh: process.env.APP_SSH, home: process.env.HOME } : {}) });
const settings = path.join(app.getPath('userData'), 'settings.json');
let w; let project = null; let run = null; let env = { ...process.env };
const terms = new Map(); const brain = { claude: null, codex: null }; // the chosen model of each, or null for its own default
const pick = { claude: null, codex: null }; // the chosen account of each, or null for whatever the shell uses
const remember = async (more) => { const old = await readFile(settings, 'utf8').then(JSON.parse).catch(() => ({})); await mkdir(path.dirname(settings), { recursive: true }); await writeFile(settings, JSON.stringify({ ...old, ...more })); };
const mineEnv = () => Object.keys(KEY).reduce((e, a) => (pick[a] ? as(e, a, pick[a].dir) : e), env);

const sh = (bin, args, opt = {}) => new Promise((ok) => { execFile(bin, args, { timeout: 8000, windowsHide: true, ...opt }, (e, out) => ok(e ? null : String(out))); });

/** Apps opened from the Dock get a bare PATH, so ask the user's shell for the real one. */
async function findPath() {
  if (win) return;
  const extra = ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.homebrew/bin'), path.join(os.homedir(), '.local/bin'), path.join(os.homedir(), '.claude/local'), ...['/Applications', path.join(os.homedir(), 'Applications')].map((d) => path.join(d, 'Codex.app/Contents/Resources')).filter((d) => existsSync(path.join(d, 'codex')))]; // the Codex desktop app carries the same program
  const out = testing ? null : await sh(process.env.SHELL || '/bin/sh', ['-ilc', 'printf "\\n<<%s>>" "$PATH"']);
  const p = out?.match(/<<(.*)>>/s)?.[1] || env.PATH || '';
  env = { ...env, PATH: [...new Set([...p.split(':'), ...extra])].filter(Boolean).join(':') };
}

async function agents() {
  const one = async (bin) => { const v = await sh(bin, ['--version'], { env, shell: win }); return { found: v !== null, version: v?.trim().match(/\d+\.\d+\.\d+/)?.[0] ?? '' }; };
  const [claude, codex] = await Promise.all([one('claude'), one('codex')]);
  return { claude, codex };
}

async function openProject(dir) {
  const r = await inspect(dir);
  if (!r.ok) throw new Error(r.error);
  await drop(); await duo?.close(); duo = null;
  project = { root: r.root, branch: r.branch, dirty: r.dirty, test: await testCommand(r.root) };
  await remember({ project: r.root });
  return project;
}

// The folder on screen is the one they work in. It moves when Claude or Codex, in a terminal of their own, go to work in
// another project, and it goes away when the folder does. Never in the middle of something this app is doing.
const places = new Map(); let front = null; let watching = false; const gone = (dir) => !existsSync(dir);
const idle = () => !run && !duo?.going && !queue.going && !getting && !duo?.log.some((x) => x.who === 'user');
// A plain shell has no log to read: the folder it is in and what runs in it come from the processes themselves
async function shells() {
  const mine = [...places].filter(([, p]) => p instanceof Here); if (!mine.length) return; const seen = await lookAt(mine.map(([, p]) => p.pid)).catch(() => new Map());
  for (const [id, p] of mine) { p.apply(seen.get(p.pid)); const sig = `${p.live.agent ?? ''}|${p.live.config ?? ''}`; if (sig === p.sig) continue; p.sig = sig; const a = p.live.agent; send('shell', { id, agent: a, name: a ? nameOf(a, p.live.config) : '' }); }
}
async function watch() {
  if (watching || !w) return; watching = true;
  try {
    if (project && gone(project.root)) { const was = project.root; run?.stop(); run = null; const d = duo; duo = null; project = null; d?.close().catch(() => {}); for (const p of places.values()) p.skip = null; await remember({ project: null }); send('project', { gone: path.basename(was), was }); }
    await shells();
    for (const [id, p] of places) { const r = await p.look().catch(() => p.root); const name = r && r !== project?.root ? path.basename(r) : ''; if (name !== (p.told ?? '')) { p.told = name; send('where', { id, name }); } }
    const p = places.get(front) ?? [...places.values()].at(-1); const to = p?.root; if (!to || to === project?.root || to === p.skip || gone(to) || !idle()) return; p.skip = null;
    const was = project?.root ?? p.start; try { for (const l of linked.list(was)) if (!linked.list(to).some((x) => x.id === l.id)) linked.add(to, { ...l, text: linked.text(was, l.id) }); const next = await openProject(to); send('project', { project: next, was, agent: p.agent, links: linked.list(to).map((l) => l.id) }); } catch { p.skip = to; }
  } finally { watching = false; }
}
/** What is linked goes to the folder on screen and to the one each open terminal started in, which is the list it reads. */
const homes = () => [...new Set([project.root, ...[...places.values()].filter((p) => p.root === project.root).map((p) => p.start)])];

async function drop() { if (run) { run.stop(); await run.ended; await run.cleanup(); run = null; } }

// Only our own page may talk to the main process.
const mine = (e) => { if (e.senderFrame !== w?.webContents.mainFrame || e.senderFrame.url.split('#')[0] !== pathToFileURL(page).href) throw new Error('Blocked'); };
const handle = (n, f) => ipcMain.handle(n, (e, ...a) => { mine(e); return f(...a); });
const on = (n, f) => ipcMain.on(n, (e, ...a) => { mine(e); f(...a); });
const str = (s, max) => { if (typeof s !== 'string' || s.length > max) throw new Error('Bad input'); return s; };
const send = (ch, e) => { if (w && !w.isDestroyed()) w.webContents.send(ch, e); };

handle('info', async () => ({ platform: process.platform, version: app.getVersion(), agents: await agents(), project }));
// Accounts: whichever Claude and Codex logins this computer has.
const agentOf = (a) => { if (!Object.hasOwn(KEY, a)) throw new Error('Bad input'); return a; };
async function choose(agent, a) { if (duo?.going) throw new Error('Wait until they finish.'); pick[agent] = { id: a.id, dir: a.dir }; await remember({ accounts: pick }); if (duo) { duo.env = mineEnv(); delete duo.sessions[`${agent}:duo`]; duo.seen[agent] = 0; } } // the new account has not read the conversation yet
async function people() { const o = {}; for (const a of Object.keys(KEY)) { const list = await accounts(a, env); const on = pick[a]?.id ?? (env[KEY[a]] ? list.find((x) => x.dir === path.resolve(env[KEY[a]]))?.id : null) ?? 'default'; o[a] = { on, list: list.map(({ id, name, user }) => ({ id, name, user })) }; } return o; }
handle('acc:list', people);
handle('acc:pick', async (agent, id) => { const a = (await accounts(agentOf(agent), env)).find((x) => x.id === id); if (!a) throw new Error('That account is gone.'); await choose(agent, a); return people(); });
handle('acc:add', async (agent, name) => { const dir = await create(agentOf(agent), str(name, 40)); await choose(agent, { id: path.basename(dir), dir }); return people(); });
// Models: which one each of them uses, in the shared terminal, the mixer, the queue and a terminal of its own.
handle('model:on', () => ({ ...brain }));
handle('model:list', (agent) => models(agentOf(agent), mineEnv()));
handle('model:pick', async (agent, id) => { brain[agentOf(agent)] = named(id); await remember({ models: brain }); if (duo) duo.models = { ...brain }; return { ...brain }; });
handle('pick', async () => {
  const r = await dialog.showOpenDialog(w, { properties: ['openDirectory'], title: 'Open a git repository' });
  if (r.canceled) return null; const dir = r.filePaths[0]; const i = await inspect(dir); bare = i.fresh ? dir : null; for (const p of places.values()) p.skip = p.root; return bare ? { fresh: path.basename(dir) } : openProject(dir); // a choice of the user stays until they go somewhere new
});
let bare = null; // a folder without history, waiting for a yes
handle('pick:begin', async () => { if (!bare) throw new Error('Open the folder again.'); const dir = bare; const { heavy } = await begin(dir); bare = null; return { ...await openProject(dir), heavy }; });
handle('run', async (o) => {
  if (!project) throw new Error('Open a folder first.');
  if (run?.going) throw new Error('A run is already going.');
  await drop();
  const r = new Run({ project: project.root, prompt: str(o.prompt, 100_000), cables: o.cables, rounds: Math.max(1, Math.min(5, Number(o.rounds) || 3)), testCmd: str(o.testCmd ?? '', 2000), treeRoot: trees, env: mineEnv(), rules: await law(), models: { ...brain } });
  run = r; r.going = true;
  r.on('event', (e) => send('run', e));
  r.ended = r.start().finally(() => { r.going = false; });
});
handle('stop', () => run?.stop());
handle('keep', async (lane) => { const b = await run.keep(str(lane, 10)); run = null; return b; });

// What was settled before in each project, so both start from it the next time.
async function law(list, root = project?.root) {
  const f = path.join(app.getPath('userData'), 'rules.json'); const all = await readFile(f, 'utf8').then(JSON.parse).catch(() => ({})); if (!root) return []; if (!list) return Array.isArray(all[root]) ? all[root].filter((x) => typeof x === 'string') : [];
  all[root] = list; await mkdir(path.dirname(f), { recursive: true }); await writeFile(f, JSON.stringify(all)); return list;
}

// The mixer. Picks come from the page, so only known files and sides get through.
const mixer = () => { if (!run?.mixer) throw new Error('There is nothing to mix.'); return run.mixer; };
const picks = (p) => { const ok = {}; for (const s of mixer().view()) if (['claude', 'both', 'codex'].includes(p?.[s.file])) ok[s.file] = p[s.file]; return ok; };
handle('mix:look', async (p) => (await mixer().look(picks(p))).text);
handle('mix:check', (p, cmd) => { mixer().resume(); return mixer().check(picks(p), str(cmd, 2000)); });
handle('mix:best', (cmd) => mixer().best(str(cmd, 2000), (e) => send('run', { type: 'mixing', ...e })));
handle('mix:stop', () => { mixer(); run.hold(); });
handle('mix:settle', async (cmd, forced) => { const r = run; mixer(); if (r.settling) throw new Error('It is already settling.'); r.settling = true; const f = {}; for (const [k, v] of Object.entries(forced ?? {}).slice(0, 50)) f[str(k, 600)] = !!v; try { const x = await r.settle(str(cmd, 2000), f); return x && { ...x, known: (await law()).length }; } finally { r.settling = false; } });
handle('mix:forget', () => law([]));
handle('mix:clash', (cmd) => mixer().clash(str(cmd, 2000)));
async function merge(root, b, learned) { // into the user's folder, on the branch they are on
  try { await git(root, 'merge', '--no-edit', b); } catch (e) { await git(root, 'merge', '--abort').catch(() => {}); throw new Error(`Git could not combine it with your folder: ${e.message.split('\n')[0]} The work is safe on ${b}.`); }
  if (learned?.length) await law(learn(await law(undefined, root), learned), root); await git(root, 'branch', '-d', b).catch(() => {}); return (await inspect(root)).branch;
}
handle('mix:save', async (p) => {
  const m = mixer(); const root = run.repo.root; const learned = m.settled(picks(p)) ? run.lessons() : []; const b = await m.keep(picks(p), run.branch); run.mixer = null; await drop();
  return merge(root, b, learned);
});
// The queue: a project built from its CLAUDE.md while nobody is looking. The computer stays awake until it is over.
const queue = new Queue({ file: path.join(app.getPath('userData'), 'queue.json'), treeRoot: trees, env: mineEnv, rules: (root) => law(undefined, root), models: () => ({ ...brain }) }); let awake = null;
const OWN = ['CLAUDE.md', '.claude/CLAUDE.md', 'AGENTS.md']; const own = () => (project ? OWN.filter((f) => existsSync(path.join(project.root, f))) : []);
const line = () => { const p = project && queue.of(project.root); return { going: !!queue.going && queue.root === project?.root, elsewhere: !!queue.going && queue.root !== project?.root ? path.basename(queue.root) : null, own: own(), plan: p ? { ...p, text: undefined, root: undefined, percent: percent(p), spent: undefined, rest: undefined } : null }; };
queue.on('change', () => send('queue', line()));
queue.on('end', ({ plan, stopped }) => {
  if (awake !== null) { powerSaveBlocker.stop(awake); awake = null; } if (stopped || testing || w?.isFocused() || !Notification.isSupported()) return;
  new Notification({ title: path.basename(plan.root), body: plan.ask ? `${plan.name} does not say enough yet. Answer ${plan.ask.list.length === 1 ? 'a question' : `${plan.ask.list.length} questions`} and it starts.` : plan.state === 'done' ? 'It is at 100%. The project is built.' : `It stopped at ${percent(plan)}%. ${plan.why}`.trim() }).show();
});
const theRoot = () => { if (!project) throw new Error('Open a folder first.'); return project.root; };
const build = (o) => { queue.start(theRoot(), { cmd: str(o?.cmd ?? '', 2000), lead: o?.lead === 'codex' ? 'codex' : 'claude' }); awake ??= powerSaveBlocker.start('prevent-app-suspension'); return line(); };
handle('q:list', line);
// Where a dropped file would be built, and whether there is anything there yet: only papers and settings is nothing.
const PAPER = /(^|\/)(\.[^/]*|LICENSE|LICENCE|[^/]*\.(md|markdown|mdx|txt))$/i; const bareAt = async (root) => { const l = (await git(root, 'ls-files', '-co', '--exclude-standard', '-z')).split('\0'); return !l.some((f) => f && !PAPER.test(f)); };
const home1 = async (f) => { const dir = f?.original && path.dirname(f.original); return dir && dir !== drops ? { dir, i: await inspect(dir) } : null; };
handle('q:where', async (ids) => {
  if (!Array.isArray(ids) || ids.length > 3) throw new Error('Bad input'); const h = await home1(ids.length ? held.get(ids[0]) : null); const root = h?.i.ok && idle() ? h.i.root : project?.root; if (root) return { name: path.basename(root), bare: await bareAt(root).catch(() => false) }; return h?.i.fresh ? { name: path.basename(h.dir), bare: true } : null;
});
// A file that was dropped, or the one the project already has. The project is the folder the file is in, when it has one.
handle('q:open', async (n, o) => {
  if (queue.going) throw new Error('It is already building. Stop it first.'); let list;
  if (typeof n === 'string') { if (!own().includes(n)) throw new Error(`This project has no ${path.basename(str(n, 100))}.`); list = [{ name: path.basename(n), file: path.join(theRoot(), n), dir: path.dirname(path.join(theRoot(), n)) }]; } else {
    if (!Array.isArray(n) || !n.length || n.length > 3) throw new Error('Drop your CLAUDE.md, your AGENTS.md or both.'); const all = n.map((id) => { const f = held.get(id); if (!f) throw new Error('That file is gone. Drop it again.'); if (!/\.(md|markdown|mdx|txt)$/i.test(f.name)) throw new Error('Drop a text file, such as CLAUDE.md or AGENTS.md.'); return f; }); const f = all[0]; list = all.map((x) => ({ name: x.name, file: x.path, dir: x.original && path.dirname(x.original) }));
    const h = await home1(f); const dir = h?.dir; const i = h?.i;
    if (i?.ok && i.root !== project?.root && idle()) { for (const p of places.values()) p.skip = p.root; send('project', { project: await openProject(i.root), own: true, links: [] }); } else if (!project && i?.fresh) { bare = dir; return { fresh: path.basename(dir) }; }
  }
  await queue.open(theRoot(), await describe(list)); return build(o);
});
handle('q:start', build);
handle('q:answer', async (list, o) => { if (!Array.isArray(list) || list.length > 6) throw new Error('Bad input'); await queue.answer(theRoot(), list.map((x) => str(x, 2000))); return build(o); });
handle('q:stop', async () => { await queue.stop(); return line(); });
handle('q:clear', async () => { await queue.clear(theRoot()); return line(); });
handle('q:accept', async (o) => { await queue.accept(theRoot()); return build(o); });
handle('q:diff', (id) => queue.diff(theRoot(), str(id, 20)));
handle('q:save', async () => {
  const p = queue.of(theRoot()); if (!p?.branch || queue.busy(p)) throw new Error('There is nothing to save yet.'); const b = await merge(p.root, p.branch); Object.assign(p, { branch: null, saved: true }); await queue.tell(); return b;
});
handle('discard', drop);
// Security: scanners read a clean copy of the last commit, never the user's folder.
let have;
const hub = new GitHub(path.join(app.getPath('userData'), 'stars.json'), testing ? async () => { throw new Error('offline'); } : undefined);
const rules = () => (testing ? process.env.APP_SEMGREP : undefined);
handle('hub:list', () => hub.refresh(SHELF.map((t) => t.repo)));
handle('hub:search', (q) => hub.search(str(q, 200)));
handle('sec:tools', async () => { have = await installed(env); return { have: { ...(await present(SHELF, env, project?.root)), ...have } }; });
// The shared terminal, and the projects linked to it.
let getting = null; let duo = null; const cli = {}; let place = 'folder'; // where the two of them work: in the project itself, or in a copy of it
async function both() {
  if (!project) throw new Error('Open a folder first.'); if (duo) return duo; const a = await agents(); for (const k of ['claude', 'codex']) cli[k] = a[k].found;
  duo = new Duo({ project: project.root, treeRoot: trees, env: mineEnv(), here: { ...cli }, models: { ...brain }, direct: place === 'folder' }); duo.on('event', (e) => send('duo', e)); return duo;
}
handle('duo:send', async (text, ids = [], how = {}) => { if (!Array.isArray(ids) || ids.length > 10) throw new Error('Ten files at a time.'); const files = ids.map((i) => { const f = held.get(i); if (!f) throw new Error('One of the files is gone. Drop it again.'); return f; }); await (await both()).send(str(text, 100_000), files, { lead: Object.hasOwn(KEY, how?.lead ?? '') ? how.lead : null, cmd: str(how?.cmd ?? '', 2000) }); return true; });
// Pictures and files dropped on a terminal. The page gets a number for each one, never a path to use.
const held = new Map(); let count = 0;
const turn = process.platform === 'darwin' ? async (a, b) => (await sh('/usr/bin/sips', ['-s', 'format', 'jpeg', a, '--out', b], { timeout: 20_000 })) !== null && existsSync(b) : null;
const FACE = /\.(pdf|mov|mp4|m4v|psd|ai|bmp|avif|key|pages|numbers|docx?|pptx?|xlsx?)$/i; // files with something to see. Text and code keep their name
async function preview(f) {
  const pic = f.image ? f.path : f.pages?.[0]; if (pic) { const i = nativeImage.createFromPath(pic); if (i.isEmpty()) return null; const s = i.getSize(); const k = Math.min(1, 1400 / Math.max(s.width, s.height)); return `data:image/jpeg;base64,${(k < 1 ? i.resize({ width: Math.round(s.width * k), quality: 'good' }) : i).toJPEG(86).toString('base64')}`; }
  if (!FACE.test(f.name)) return null;
  if (process.platform === 'win32') { const i = await nativeImage.createThumbnailFromPath(f.path, { width: 900, height: 900 }); return i.isEmpty() ? null : i.toDataURL(); }
  if (process.platform !== 'darwin') return null;
  const out = await mkdtemp(path.join(os.tmpdir(), 'sadnji-')); // the Finder's own preview, in its real shape: Electron's version squashes it into a square
  try { if (await sh('/usr/bin/qlmanage', ['-t', '-s', '1000', '-o', out, f.path], { timeout: 12_000 }) === null) return null; const png = (await readdir(out)).find((x) => x.endsWith('.png')); return png ? `data:image/png;base64,${(await readFile(path.join(out, png))).toString('base64')}` : null; } finally { await rm(out, { recursive: true, force: true }); }
}
handle('file:take', async (file, bytes, name, look) => {
  const f = await take(file ? { path: str(file, 4096) } : { name: str(name, 300), bytes }, { dir: drops, root: project?.root, turn, pdf: process.platform === 'darwin' ? pdf : null }); const id = ++count; held.set(id, f);
  const pic = look ? await preview(f).catch(() => null) : null;
  return { id, name: f.name, size: f.size, image: f.image, pic, path: f.original && !/[\x00-\x1f\x7f]/.test(f.original) ? f.original : f.path }; // a name with a hidden Enter in it must not reach a shell
});
handle('duo:again', async (agent) => { if (!duo) throw new Error('There is nothing left to answer.'); await duo.again(agentOf(agent)); return true; });
handle('duo:stop', () => { getting?.stop(); duo?.stop(); });
handle('duo:place', async (where) => {
  if (!where) return place; if (!['folder', 'copy'].includes(where)) throw new Error('Bad input'); if (where === place) return place; if (duo?.going) throw new Error('Wait until they finish.'); if (duo && !duo.direct && duo.repo && duo.tip !== duo.repo.head) throw new Error('Save what they did to your folder first.');
  await duo?.close(); duo = null; place = where; return place;
});
handle('duo:undo', async () => { if (!duo) throw new Error('There is nothing to undo.'); return duo.undo(); });
handle('duo:merge', async () => { if (!duo) throw new Error('There is nothing new to save.'); await duo.merge(); return project.branch; });
handle('agent:get', async (agent) => { const t = AGENTS[agentOf(agent)]; if (getting) throw new Error('Something is already installing.'); getting = install(t, { env, cwd: os.homedir(), say: (line) => send('install', { id: t.id, line }) }); try { await getting.done; } finally { getting = null; } const a = await agents(); if (duo) duo.here = { claude: a.claude.found, codex: a.codex.found }; return a; });
handle('duo:link', async (what, again) => {
  const id = str(what, 150); const t = SHELF.find((x) => x.id === id); if (!t && !REPO.test(id)) throw new Error('Bad project name'); if (getting) throw new Error('Something is already being linked.'); const d = await both(); if (d.going) throw new Error('Wait until they finish, then link it.'); if (d.links.some((l) => l.id === id)) return true;
  const say = (line) => send('install', { id, line }); const kept = again ? linked.text(project.root, id) : ''; let text = t ? brief(t) : 'Use it as reference, or propose the smallest integration that helps this project.';
  if (t?.get) { if (t.get.skills) await d.ready(); if (!(await present([t], env, d.dir ?? project.root))[t.id]) { getting = install(t, { env, cwd: t.get.skills ? d.dir : os.homedir(), say }); try { await getting.done; } finally { getting = null; } } if (t.get.skills) await d.save('Link', t.name); have = undefined; }
  if (kept) text = kept; else if (!t?.get?.skills && t?.plug !== 'scan') { say('Reading what it does'); const r = await hub.readme(t?.repo ?? id).catch((e) => { if (!t) throw e; return ''; }); if (r) text = `${reference(t?.repo ?? id, r)}\n${text}`; else text = `${t.name} (${t.repo}): ${t.about}\n${text}`; }
  if (!t?.get?.skills) for (const r of homes()) linked.add(r, { id, name: t?.name ?? id.split('/')[1], repo: t?.repo ?? id, text }); // skills are in the project already
  d.link({ id, name: t?.name ?? id.split('/')[1], text, allow: t?.plug === 'scan' ? t.bin : undefined }); return true;
});
handle('duo:unlink', async (what) => { const id = str(what, 150); const d = await both(); if (d.going) throw new Error('Wait until they finish.'); d.unlink(id); for (const r of homes()) linked.remove(r, id); return true; });
handle('hub:about', async (repo) => intro(await hub.raw(str(repo, 150))));
handle('sec:scan', async () => {
  if (!project) throw new Error('Open a folder first.'); have ??= await installed(env); if (!Object.values(have).some(Boolean)) throw new Error('Install at least one scanner first.');
  const r = await inspect(project.root); const dir = path.join(trees, `scan-${Date.now().toString(36)}`); await addTree(r.root, r.head, dir);
  try { return await scan(dir, { env, have, semgrepRules: rules() }); } finally { await removeTree(r.root, dir); }
});
handle('mix:audit', async (p) => { have ??= await installed(env); if (!Object.values(have).some(Boolean)) return null; return mixer().audit(picks(p), (d) => scan(d, { env, have, semgrepRules: rules() })); });

handle('usage', (days) => usage({ days: Number(days) || 30, env }));

/** Conversations left in the background live outside this app, where the permissions given to it do not count. Opening one again would make a second one. */
async function outside(its) {
  const out = await sh('claude', ['agents', '--json'], { env: its, timeout: 6000 }); let l; try { l = JSON.parse(out); } catch { return []; } if (!Array.isArray(l)) return [];
  const base = its.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'); const ok = (x) => typeof x === 'string' && /^[\w-]{4,64}$/.test(x);
  return Promise.all(l.filter((x) => x?.kind === 'background' && ok(x.id) && ok(x.sessionId)).map(async (x) => { let from = null; try { from = JSON.parse(await readFile(path.join(base, 'jobs', x.id, 'state.json'), 'utf8')).movedFromSessionId; } catch { /* an older version does not say */ } return { id: x.id, session: x.sessionId, from: ok(from) ? from : null, name: String(x.name ?? '').slice(0, 80), busy: x.status === 'busy' }; })); // it gets another number when it goes there
}
async function fetchBack(id, its) {
  const mine = (l) => l.find((x) => x.session === id || x.from === id); const b = mine(await outside(its)); if (!b) return id;
  const { response } = await dialog.showMessageBox(w, { type: 'question', buttons: ['Bring it here', 'Cancel'], defaultId: 0, cancelId: 1, message: 'This conversation is running outside sadnji', detail: `${b.busy ? 'Claude is working on it right now, and that stops. ' : ''}Bringing it here keeps the whole conversation, but what it left running, such as a server or a game, closes.` });
  if (response !== 0) return null; await sh('claude', ['stop', b.id], { env: its, timeout: 15_000 });
  for (let i = 0; i < 12; i++) { if (!mine(await outside(its))) { const known = (await usage({ days: 30, env })).sessions.map((x) => x.id); return known.includes(b.session) ? b.session : b.from ?? id; } await new Promise((r) => { setTimeout(r, 400); }); } throw new Error('It is still running outside. Stop it there first.');
}
handle('term:outside', () => (win ? [] : outside(mineEnv()).then((l) => l.map((x) => ({ id: x.session, name: x.name })))));
// Every program a terminal runs, until it is really over. One that does not leave when asked would keep the app from closing
const alive = new Map();
function end(id) {
  const t = alive.get(id); if (!t || t.ending) return; t.ending = true; try { t.kill(); } catch { /* it just ended */ }
  if (!win) setTimeout(() => { if (!alive.has(id)) return; try { process.kill(-t.pid, 'SIGKILL'); } catch { try { t.kill('SIGKILL'); } catch { /* gone */ } } }, 2000);
}

// Machines: the Linux next to this Mac. Its desktop goes from ssh to the page through a port that only the two of them have.
handle('mach:state', () => machines.state());
handle('mach:list', () => machines.list());
handle('mach:use', async (id, user) => { await remember({ machine: await machines.use(id, user) }); });
handle('mach:power', (up) => machines.power(up === true));
handle('mach:forge', async (what) => { const { name, user, password } = what ?? {}; const made = machines.forge({ name, user, password }, (m) => send('forging', m)); if (typeof name === 'string') await remember({ machine: { ...machines.chosen, id: `own:${name}` } }); await made; });
handle('mach:forget', async (name) => { await machines.forget(name); await remember({ machine: machines.chosen }); });
/** macOS lets an app read what the person chooses in its own window, even when it belongs to another app. */
const chooseUtm = async (name, root) => { const r = await dialog.showOpenDialog(w, { title: `Choose ${name}`, message: `Choose ${name} and press Open. That lets sadnji copy it, and only it.`, buttonLabel: 'Open', defaultPath: path.join(root, `${name}.utm`), properties: ['openFile', 'openDirectory'], filters: [{ name: 'UTM', extensions: ['utm'] }] }); return r.canceled ? null : r.filePaths[0]; };
handle('mach:bring', async (id) => { if (typeof id !== 'string') throw new Error('Bad input'); await machines.bring(id, (m) => send('forging', m), chooseUtm); await remember({ machine: machines.chosen }); });
handle('mach:again', () => machines.again());
handle('mach:allow', () => shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Automation'));
handle('mach:check', (name) => { goodName(name); });
handle('mach:make', ({ name, distro }) => machines.make({ name, distro }, (m) => send('making', m)));
handle('mach:pod', (op, name) => machines.pod(op, name));
handle('clip', async (text) => { if (text === undefined) return (await clipboard.readText()).slice(0, 200_000); if (str(text, 1_000_000)) await clipboard.writeText(text); return ''; });
let screen = null; // one desktop at a time
handle('mach:screen', async (scale) => {
  screen?.kill(); const p = await machines.desktop(scale); screen = p; const { port1, port2 } = new MessageChannelMain(); let err = ''; const bye = () => { if (screen === p) screen = null; p.kill(); };
  p.stderr.on('data', (d) => { err = (err + d).slice(-2000); }); p.stdout.on('data', (d) => port1.postMessage({ bytes: new Uint8Array(d) })); p.stdin.on('error', () => {}); p.on('error', bye);
  port1.on('message', ({ data }) => { if (data?.close) bye(); else if (data?.bytes instanceof Uint8Array) p.stdin.write(data.bytes); }); port1.on('close', bye);
  p.on('close', (code) => { if (screen === p) screen = null; port1.postMessage({ end: true, why: code === 3 ? err.trim().split('\n').at(-1) : '' }); }); port1.start(); port1.postMessage({ open: true }); w.webContents.postMessage('screen', null, [port2]);
});
handle('term:open', async ({ kind, cols, rows, resume, target, mine: own, tool, pod }) => {
  if (!['claude', 'codex', 'shell', 'shannon', 'shannon-setup', 'tool', 'pod', 'unlock'].includes(kind)) throw new Error('Bad input');
  const inside = kind === 'pod' ? await machines.terminal(pod) : kind === 'unlock' ? await machines.unlock() : null;
  let cwd = project?.root; let its = mineEnv();
  let line = kind === 'shell' ? '' : brain[kind] ? `${kind} --model '${named(brain[kind])}'` : kind;
  if (resume) { // the page only sends an id; where it lives comes from the CLI's own log
    const find = async (x) => (await usage({ days: 30, env })).sessions.find((y) => y.id === x && y.agent === kind); const whose = (x) => as(env, kind, x.config === path.join(os.homedir(), `.${kind}`) ? null : x.config); // the account it was made with
    command(kind, { role: 'read', session: resume }); let s = await find(resume); // the first one throws on a malformed id
    if (kind === 'claude' && !win) { const to = await fetchBack(resume, s ? whose(s) : its); if (!to) return null; if (to !== resume) { resume = to; s = await find(to); } }
    if (!s) throw new Error('That session is gone.');
    if (!existsSync(s.cwd)) throw new Error('The folder of that session no longer exists.');
    its = whose(s);
    cwd = s.cwd; line = kind === 'claude' ? `claude --resume ${s.id}` : `codex resume ${s.id}`;
  }
  const tell = project && cwd === project.root && !resume && !win && (kind === 'claude' || kind === 'codex') ? linked.note(cwd) : ''; // what is linked reaches this window too
  const typed = kind === 'tool' ? commandFor(str(tool, 40)) : ''; if (typed || inside) line = ''; if (inside) cwd = os.homedir(); if (typed || kind === 'claude' || kind === 'codex') cwd ??= os.homedir(); // signing in needs no project
  if (!cwd) throw new Error('Open a folder first.');
  let extra = [];
  if (tell) { extra = ['sh', kind === 'claude' ? tell : `developer_instructions=${JSON.stringify(tell)}`, linked.allow(cwd)]; line += kind === 'claude' ? ' --append-system-prompt "$1" --settings "$2"' : ' -c "$1"'; }
  if (kind === 'shannon-setup') line = 'npx --yes @keygraph/shannon@latest setup';
  if (kind === 'shannon') { // it attacks for real: this computer only, and only with the owner's word
    if (own !== true) throw new Error('Confirm that the app is yours first.'); const url = ownTarget(str(target, 300));
    const q = (x) => `'${x.replace(/'/g, "''")}'`; if (win) line = `npx --yes '@keygraph/shannon@latest' start -u ${q(url)} -r ${q(cwd)}`; else { line = 'npx --yes @keygraph/shannon@latest start -u "$1" -r "$2"'; extra = ['sh', url, cwd]; }
  }
  const bin = inside ? inside[0] : win ? 'powershell.exe' : env.SHELL || '/bin/sh';
  const args = inside ? inside[1] : win ? ['-NoLogo', ...(line ? ['-Command', line] : [])] : line ? ['-c', line, ...extra] : ['-l'];
  let place1 = null; if ((kind === 'claude' || kind === 'codex') && !win) { // a name for its log, to know later where it works
    let id = resume ?? null; if (kind === 'claude' && !resume) { id = randomUUID(); line += ` --session-id ${id}`; args[1] = line; } place1 = new Where({ agent: kind, cwd: cwd && existsSync(cwd) ? realpathSync(cwd) : cwd, config: its[KEY[kind]] || path.join(os.homedir(), `.${kind}`), id }); place1.start = cwd; place1.root = projectOf(cwd); place1.others = (n) => [...places.values()].some((p) => p !== place1 && p.id && n.includes(p.id));
  }
  if (kind === 'claude') its = { ...its, CLAUDE_CODE_DISABLE_AGENT_VIEW: '1' }; // its left arrow would take the conversation out of this app without a word
  const size = (n, d) => Math.max(2, Math.min(500, Math.floor(n) || d));
  const t = pty.spawn(bin, args, { name: 'xterm-256color', cwd, env: its, cols: size(cols, 80), rows: size(rows, 24) });
  const id = `t${t.pid}`; terms.set(id, t); alive.set(id, t); opened.set(id, { kind, cwd, used: !!resume || typed !== '', draft: '' }); if (place1) { places.set(id, place1); front = id; }
  if (kind === 'shell' && !win) { places.set(id, new Here({ cwd: existsSync(cwd) ? realpathSync(cwd) : cwd, pid: t.pid })); front = id; }
  let wait = !!typed; // the command is typed but not started: pressing Enter is the user's part
  t.onData((data) => { send('term', { id, data }); if (wait) { wait = false; setTimeout(() => { if (terms.has(id)) t.write(typed); }, 700); } });
  t.onExit(() => { alive.delete(id); terms.delete(id); opened.delete(id); places.delete(id); send('term', { id, exit: true }); });
  return { id, name: AGENTS[kind] ? nameOf(kind, its[KEY[kind]]) : '' };
});
// What each terminal is for and whether something was said in it, so a folder change knows which ones to bring along
const opened = new Map();
handle('term:away', () => (!project ? [] : [...opened].filter(([, o]) => ['claude', 'codex', 'shell'].includes(o.kind)).map(([id, o]) => { const p = places.get(id); const at = p ? projectOf(p.at.cwd) ?? p.at.cwd : o.cwd; return { id, kind: o.kind, used: o.used, draft: !!o.draft.trim(), at }; }).filter((x) => x.at !== project.root && !(existsSync(x.at) && realpathSync(x.at) === realpathSync(project.root))).map((x) => ({ ...x, at: path.basename(x.at) }))));
// What the terminal answers by itself is not the user
on('term:write', (id, d) => { if (typeof d === 'string' && !/^\x1b(\[[\d;?>]*[cnRIO]|\]|P)/.test(d)) { if (places.has(id)) front = id; const o = opened.get(id); if (o) { const t = d.replace(/\x1b\[20[01]~/g, ''); if (t === '\r') { if (o.draft.trim()) o.used = true; o.draft = ''; } else if (/^[\x03\x15]$/.test(t)) o.draft = ''; else if (t === '\x7f') o.draft = o.draft.slice(0, -1); else if (!/^\x1b/.test(t)) o.draft = (o.draft + t.replace(/[\x00-\x1f]/g, ' ')).slice(-500); } } terms.get(id)?.write(str(d, 1 << 20)); });
on('term:resize', (id, c, r) => { try { terms.get(id)?.resize(Math.max(2, c | 0), Math.max(2, r | 0)); } catch { /* it just closed */ } });
on('term:close', (id) => { end(id); terms.delete(id); places.delete(id); opened.delete(id); });

function open() {
  w = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 640, show: false, backgroundColor: '#0c0b0b', title: 'sadnji',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default', autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, additionalArguments: testing ? ['--sadnji-test'] : [] },
  });
  w.once('ready-to-show', () => w.show());
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.on('closed', () => { w = null; for (const id of alive.keys()) end(id); terms.clear(); });
  w.loadFile(page);
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { w?.show(); w?.focus(); });
  app.whenReady().then(async () => {
    if (!app.isPackaged) app.dock?.setIcon(path.join(here, '../build/icon.png'));
    session.defaultSession.setPermissionRequestHandler((_, __, ok) => ok(false));
    await rm(drops, { recursive: true, force: true }).catch(() => {}); await findPath();
    const saved = await readFile(settings, 'utf8').then(JSON.parse).catch(() => null);
    for (const a of Object.keys(KEY)) { const id = saved?.accounts?.[a]?.id; const x = id && (await accounts(a, env)).find((y) => y.id === id); if (x) pick[a] = { id: x.id, dir: x.dir }; }
    if (saved?.machine) machines.chosen = { id: String(saved.machine.id ?? ''), user: saved.machine.user }; if (saved?.workIn === 'copy') place = 'copy'; // only by hand, in settings.json
    for (const a of Object.keys(brain)) try { brain[a] = named(saved?.models?.[a]); } catch { /* its own default */ }
    if (saved?.project) {
      const r = await inspect(saved.project).catch(() => null);
      if (r?.ok) { project = { root: r.root, branch: r.branch, dirty: r.dirty, test: await testCommand(r.root) }; await rm(trees, { recursive: true, force: true }); await git(r.root, 'worktree', 'prune').catch(() => {}); }
    }
    await queue.load(); open(); setInterval(watch, testing ? 400 : 2500); app.on('browser-window-focus', watch);
  });
  app.on('activate', () => { if (!w && app.isReady()) open(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  let clean = false; let leaving = false;
  app.on('before-quit', (e) => {
    screen?.kill();
    if (clean || !(run || duo || queue.going || alive.size)) return; e.preventDefault(); if (leaving) return; leaving = true; for (const id of alive.keys()) end(id);
    const over = async () => { for (let i = 0; i < 60 && alive.size; i++) await new Promise((r) => { setTimeout(r, 50); }); };
    Promise.allSettled([drop(), duo?.close(), queue.stop(), over()]).finally(() => { clean = true; app.quit(); });
  });
}
