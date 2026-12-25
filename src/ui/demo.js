// Plays a patch with invented agents, using the same events as a real run.
// Used by the web preview, and by the app before a project is open.
import { plan } from '../core/plan.js';
import { defaults, options } from '../core/fader.js';
import { SHELF, commandFor } from '../core/tools.js';
import { percent } from '../core/percent.js';

const DIFF = {
  claude: `diff --git a/src/auth/login.js b/src/auth/login.js
--- a/src/auth/login.js
+++ b/src/auth/login.js
@@ -1,9 +1,16 @@
 import { verify } from './password.js';
+import { limiter } from './limiter.js';
 
 export async function login(req, res) {
   const { email, password } = req.body;
+  const key = \`\${req.ip}:\${email.trim().toLowerCase()}\`;
+  const wait = await limiter.hit(key);
+  if (wait) {
+    res.set('Retry-After', String(wait));
+    return res.status(429).json({ error: 'Too many attempts' });
+  }
   const user = await verify(email, password);
   if (!user) return res.status(401).json({ error: 'Wrong email or password' });
+  await limiter.clear(key);
   res.json({ token: user.sign() });
 }
diff --git a/src/auth/limiter.js b/src/auth/limiter.js
new file mode 100644
--- /dev/null
+++ b/src/auth/limiter.js
@@ -0,0 +1,11 @@
+const MAX = 5;
+const WINDOW = 15 * 60;
+
+export const limiter = {
+  async hit(key) {
+    const n = await store.incr(key);
+    if (n === 1) await store.expire(key, WINDOW);
+    return n > MAX ? store.ttl(key) : 0;
+  },
+  clear: (key) => store.del(key),
+};`,
  codex: `diff --git a/src/server.js b/src/server.js
--- a/src/server.js
+++ b/src/server.js
@@ -8,5 +8,12 @@
 app.use(express.json());
 
-app.post('/login', login);
+const loginLimit = rateLimit({
+  windowMs: 15 * 60 * 1000,
+  limit: 5,
+  skipSuccessfulRequests: true,
+});
+
+app.post('/login', loginLimit, login);
 app.get('/health', (_, res) => res.send('ok'));`,
};
const stat = (t) => ({ text: t, add: (t.match(/^\+(?!\+\+)/gm) ?? []).length, del: (t.match(/^-(?!--)/gm) ?? []).length, files: [...t.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => ({ file: m[1] })) });
const WORK = {
  builds: [['read', 'login.js'], ['search', 'rate limit'], ['read', 'server.js'], ['edit', 'limiter.js'], ['edit', 'login.js'], ['run', 'node --check src/auth/limiter.js'], ['edit', 'login.js']],
  reviews: [['read', 'login.js'], ['read', 'limiter.js'], ['search', 'req.ip']],
  fixes: [['read', 'login.js'], ['edit', 'login.js'], ['edit', 'limiter.js']],
  merges: [['read', 'login.js'], ['read', 'server.js'], ['edit', 'login.js'], ['edit', 'limiter.js']],
  finishes: [['read', 'limiter.js'], ['edit', 'limiter.js'], ['edit', 'login.js']],
  compares: [['read', 'limiter.js'], ['edit', 'login.js']],
};
const TALK = { builds: 'I’ll look at how login works today, then add the limit.', reviews: 'Reading the change with fresh eyes.', fixes: 'That point is right. Fixing it.', merges: 'Their window logic is simpler, my key is safer. Taking both.', finishes: 'Good start. The reset after a good login is missing.', compares: 'Their version handles the proxy case. Bringing that over.' };
const NOTE = 'src/auth/login.js: the limit is keyed by IP only, so a whole office behind one address locks itself out. Key it by IP and email.';

// Two invented versions of one change. Claude's counts people but misses the proxy.
// Codex's handles the proxy but locks out a whole office.
const add = (f, t) => `diff --git a/${f} b/${f}\nnew file mode 100644\n--- /dev/null\n+++ b/${f}\n@@ -0,0 +1,${t.split('\n').length} @@\n${t.split('\n').map((l) => `+${l}`).join('\n')}\n`;
const FILES = {
  'src/auth/login.js': ['claude', DIFF.claude.split(/^(?=diff --git a\/src\/auth\/limiter)/m)[0]],
  'src/auth/limiter.js': ['claude', `${DIFF.claude.slice(DIFF.claude.indexOf('diff --git a/src/auth/limiter'))}\n`],
  'src/server.js': ['codex', `diff --git a/src/server.js b/src/server.js\n--- a/src/server.js\n+++ b/src/server.js\n@@ -3,5 +3,7 @@\n const app = express();\n \n+// behind a proxy, req.ip is the proxy unless we trust it\n+app.set('trust proxy', 1);\n app.use(express.json());\n`],
  'src/routes.js': ['codex', `diff --git a/src/routes.js b/src/routes.js\n--- a/src/routes.js\n+++ b/src/routes.js\n@@ -1,5 +1,12 @@\n+import { rateLimit } from 'express-rate-limit';\n import { login } from './auth/login.js';\n \n-app.post('/login', login);\n+const perAddress = rateLimit({\n+  windowMs: 15 * 60 * 1000,\n+  limit: 5,\n+});\n+\n+app.post('/login', perAddress, login);\n`],
};
const TESTS = { claude: add('test/lockout.test.js', "test('one person\u2019s typos do not lock out the office', async () => {\n  await fail('ana@shop.co', 6);\n  assert.equal((await login('leo@shop.co')).status, 200);\n});"), codex: add('test/proxy.test.js', "test('counts the real address behind a proxy', async () => {\n  await fail('ana@shop.co', 6, { forwardedFor: '203.0.113.7' });\n  assert.equal((await login('ana@shop.co')).status, 429);\n});") };
const STEMS = [...Object.entries(FILES).map(([file, [by, t]]) => ({ file, by, both: false, test: false, size: stat(t).add + stat(t).del })), { file: 'test/lockout.test.js', by: 'claude', test: true, size: 4 }, { file: 'test/proxy.test.js', by: 'codex', test: true, size: 4 }];
const on = (p, f) => p[f] === FILES[f][0] || p[f] === 'both';
const textOf = (p) => Object.keys(FILES).sort().filter((f) => on(p, f)).map((f) => FILES[f][1]).join('') + TESTS.claude + TESTS.codex;
function judge(p) {
  const [l, m, s, r] = ['src/auth/login.js', 'src/auth/limiter.js', 'src/server.js', 'src/routes.js'].map((f) => on(p, f)); const own = l && m;
  const claude = own && !r; const codex = !(l && !m) && s && (r || own); return { suites: { claude, codex }, pass: claude && codex, output: l && !m ? 'Cannot find module ./limiter.js' : !claude ? 'one person’s typos do not lock out the office' : 'counts the real address behind a proxy' };
}
let demoStop = false; const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const FOUND = [
  { tool: 'semgrep', sev: 'high', file: 'src/orders.js', line: 42, title: 'SQL is built by joining user input into the query.', id: 'sql-injection' },
  { tool: 'gitleaks', sev: 'high', file: 'src/billing.js', line: 7, title: 'A Stripe secret key is written in the code.', id: 'stripe-access-token' },
  { tool: 'osv-scanner', sev: 'high', file: 'package-lock.json', line: null, title: 'lodash 4.17.15: Command Injection in lodash', id: 'GHSA-35jh-r3h4-6jhm' },
  { tool: 'semgrep', sev: 'medium', file: 'src/server.js', line: 19, title: 'Cookies are sent without the secure flag.', id: 'cookie-no-secure' },
];
const people = { claude: { on: 'default', list: [{ id: 'default', name: 'main', user: 'you@example.com' }, { id: '.claude-a', name: 'a', user: 'studio@example.com' }, { id: '.claude-b', name: 'b', user: 'work@example.com' }] }, codex: { on: 'default', list: [{ id: 'default', name: 'main', user: '' }, { id: '.codex-b', name: 'b', user: '' }] } };
const got = { semgrep: true, gitleaks: true, 'osv-scanner': true };
export const demoMix = (emit) => ({
  secTools: async () => ({ have: { ...got } }), secScan: async () => { await wait(1800); return { ran: ['semgrep', 'gitleaks', 'osv-scanner'], failed: {}, findings: FOUND }; }, mixAudit: async () => { await wait(900); return { ran: ['semgrep'], added: [] }; },
  mixLook: async (p) => textOf(p), mixCheck: async (p) => { await wait(420); return judge(p); }, mixStop: async () => { demoStop = true; }, mixClash: async () => { await wait(900); const body = (t) => t.split('\n').filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1)).join('\n'); return [{ who: 'claude', judge: 'codex', fails: [{ name: 'counts the real address behind a proxy', file: 'test/proxy.test.js', code: body(TESTS.codex) }] }, { who: 'codex', judge: 'claude', fails: [{ name: 'one person’s typos do not lock out the office', file: 'test/lockout.test.js', code: body(TESTS.claude) }] }]; },
  mixBest: async () => {
    demoStop = false; const code = STEMS.filter((s) => !s.test); let all = [{}]; for (const s of code) all = all.flatMap((q) => options(s).map((o) => ({ ...q, [s.file]: o }))); const w = (p) => code.reduce((n, s) => n + (on(p, s.file) ? s.size : 0), 0); all.sort((a, b) => w(a) - w(b)); let top = null; let passed = 0;
    for (let i = 0; i < all.length; i++) { await wait(190); if (demoStop) throw new Error('Stopped'); const r = judge(all[i]); if (r.pass) { passed++; top ??= all[i]; } emit({ type: 'mixing', i: i + 1, of: all.length, pick: all[i], suites: r.suites, pass: r.pass }); }
    return { pick: top, ...judge(top), passed, tried: all.length, total: all.length };
  },
});

export function playDemo({ cables, rounds }, emit) {
  const p = plan(cables, { rounds }); let dead = false; const timers = new Set();
  const id = 'demo'; const say = (e) => { if (!dead) emit({ run: id, at: Date.now(), ...e }); };
  const nap = (ms) => new Promise((ok) => { const t = setTimeout(() => { timers.delete(t); ok(); }, ms); timers.add(t); });
  const work = async (agent, lane, verb) => {
    say({ type: 'begin', agent, lane, verb }); await nap(500); say({ type: 'agent', agent, lane, kind: 'text', text: TALK[verb] });
    for (const [tool, target] of WORK[verb]) { await nap(330 + Math.random() * 700); say({ type: 'agent', agent, lane, kind: 'tool', tool, target }); }
    await nap(500); say({ type: 'agent', agent, lane, kind: 'end', ok: true, tokens: { input: 5200 + Math.floor(Math.random() * 4000), cached: 21000, output: 700 + Math.floor(Math.random() * 900) } });
    say({ type: 'finish', agent, lane, verb, ok: true });
  };
  const VERB = { build: 'builds', fuse: 'merges', learn: 'compares', finish: 'finishes' };
  const step = async (s) => {
    if (s.op === 'loop') {
      for (let i = 1; i <= s.max; i++) {
        await work(s.agent, s.lane, 'reviews'); const ok = i === Math.min(2, s.max);
        say({ type: 'verdict', agent: s.agent, round: i, max: s.max, verdict: ok ? 'APPROVED' : 'CHANGES', text: ok ? 'The key now covers shared addresses and the counter resets after a good login. Nothing left to fix.' : NOTE });
        if (ok) return; await work(s.builder, s.lane, 'fixes');
      }
    } else if (s.op === 'test') {
      const t = async (pass) => { say({ type: 'begin', agent: 'test', verb: 'tests' }); await nap(2200); say({ type: 'finish', agent: 'test', verb: 'tests', ok: pass }); say({ type: 'tested', lane: s.lane, pass, output: pass ? '14 passed' : '1 failed: returns 429 after five attempts' }); };
      if (s.back) { await t(false); await work(s.agent, s.lane, 'fixes'); } await t(true); tested = true;
    } else await work(s.agent, s.lane, VERB[s.op]);
  };
  let tested = false;
  (async () => {
    say({ type: 'run', mode: p.mode, say: p.say });
    for (const g of p.groups) { await Promise.all(g.map(step)); if (dead) return; await nap(350); }
    const one = p.finals.length === 1;
    const side = (l) => stat(textOf(defaults(STEMS, l === 'claude' ? 0 : 1)).replace(TESTS[l === 'claude' ? 'codex' : 'claude'], ''));
    say({ type: 'done', stems: one ? null : STEMS, lanes: p.finals.map((l) => ({ lane: l, ...(one ? stat(DIFF.claude) : side(l)), tests: tested ? 'pass' : null })) });
  })();
  return { id, stop() { say({ type: 'failed', stopped: true, error: 'Stopped' }); dead = true; timers.forEach(clearTimeout); } };
}

export function demoUsage() {
  const r = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(77); const now = Date.now(); const key = (t) => new Date(t).toLocaleDateString('sv');
  const P = [['shop-api', ['Add rate limiting to login', 'Fix the currency rounding bug', 'Split the checkout service']], ['portfolio', ['New project page', 'Compress images on build']], ['synth-lab', ['Euclidean sequencer', 'WAV export', 'MIDI clock drift']], ['dotfiles', ['Clean zsh startup']]];
  const sessions = P.flatMap(([cwd, ts], i) => ts.flatMap((title, j) => ['claude', 'codex'].filter((_, k) => (i + j + k) % 3 || j === 0).map((agent) => {
    const days = {}; let tokens = 0; const start = 2 + Math.floor(r() * 24); for (let d = 0; d < 5; d++) { const n = Math.floor(2e5 + r() * 2.6e6); days[key(now - Math.max(0, start - d) * 864e5)] = n; tokens += n; }
    return { agent, id: `demo-${agent}-${i}-${j}`, cwd: `/demo/${cwd}`, title, last: now - Math.max(0, start - 4) * 864e5, days, tokens, models: { [agent === 'claude' ? 'Claude model' : 'Codex model']: { input: tokens * 0.14, cached: tokens * 0.8, output: tokens * 0.06 } } };
  })));
  return { days: 30, sessions: sessions.sort((a, b) => b.last - a.last) };
}

// Stands in for the bridge in preload.cjs when there is no desktop app.
const PARTS = [['The base of the shop, with its tests', 2, 1], ['Products, with photos and prices', 2, 1], ['The cart', 2], ['Paying, and the order by email', 3], ['Search and filters', 2], ['The panel to manage orders', 3], ['Sign in and password reset', 2], ['Ready for phones', 1]];
let lot = null; const lay = (name) => ({ id: 'demo', name, state: 'going', parts: [], cmd: '', tokens: 0, ms: 0, why: '', branch: null });
let spot = 'folder'; const chosen = { claude: null, codex: null }; let dark = false; const night = () => ({ going: dark, elsewhere: null, own: ['CLAUDE.md', 'AGENTS.md'], plan: lot && { ...lot, percent: percent(lot), parts: lot.parts.map((x) => ({ ...x })) } });
export function webApi() {
  const on = { run: () => {}, term: () => {} }; let n = 0; const held = new Map();
  const go = () => {
    dark = true; lot.state = 'going'; const p = lot; const at = { claude: ['read CLAUDE.md', 'edit cart.js', 'run npm test'], codex: ['read cart.js', 'run npm test', 'edit cart.test.js'] }; const off = () => !dark || lot !== p; const tell = () => on.queue(night());
    (async () => {
      if (!p.parts.length) { p.now = `Claude is reading ${p.name}`; tell(); await wait(2600); if (off()) return; p.now = ''; if (!p.told && /short/i.test(p.name)) { p.ask = { why: 'It says what you want, but not who it is for or what it has to do first.', list: [{ q: 'Who is going to use it?', options: ['Customers, from their phone', 'Only my team', 'Anyone, without an account'] }, { q: 'What does it need to do on the first day?', options: ['Show the products and take orders', 'Only show the products'] }, { q: 'How will people pay?', options: ['With a card, on the site', 'By bank transfer', 'In person'] }] }; p.state = 'waiting'; dark = false; tell(); return; } p.parts = PARTS.map(([title, size, was], i) => ({ id: `p${i}`, title, size, what: 'What it has to include, and what must work at the end.', state: was ? 'done' : 'waiting', was: !!was })); tell(); await wait(900); }
      for (let x; !off() && (x = p.parts.find((y) => y.state === 'waiting'));) {
        const t0 = Date.now(); for (let k = 0; k < 6; k++) { Object.assign(x, { state: 'going', at: t0, acts: k * 14, step: k < 4 ? 0 : 2, tokens: 9000 * (k + 1), now: k < 4 ? 'Codex is building it' : 'Claude is checking it', team: k < 4 ? { codex: { is: 'on', at: at.codex[k % 3] } } : { claude: { is: 'on', at: 'reads what changed' } } }); tell(); await wait(650); if (off()) return; }
        Object.assign(x, { state: 'done', now: '', note: 'Built by Codex, checked by Claude. Every test passes.', tip: x.id, step: null, team: null, ms: Date.now() - t0 }); p.tokens += x.tokens; p.branch = 'sadnji/project-demo'; tell(); await wait(250);
      } if (off()) return; p.state = 'done'; dark = false; tell();
    })(); return night();
  };
  let baking = null; const pods = [{ name: 'bank-api', distro: 'warlock', on: true, mem: 214_000_000 }, { name: 'lab', distro: 'redhat', on: false, mem: null }, { name: 'shop', distro: 'ubuntu', on: true, mem: 96_000_000 }];
  return {
    web: true, ...demoMix((e) => on.run(e)), info: async () => ({ platform: 'web', agents: { claude: { found: true }, codex: { found: true } } }),
    onRun: (f) => { on.run = f; }, onTerm: (f) => { on.term = f; }, usage: async () => demoUsage(),
    agentGet: async () => ({}), modelOn: async () => ({ ...chosen }), modelPick: async (a, id) => { chosen[a] = id; return { ...chosen }; }, modelList: async (a) => (a === 'claude' ? [{ id: 'fable', name: 'Fable', about: 'The hardest and longest tasks' }, { id: 'opus', name: 'Opus', about: 'Complex work' }, { id: 'sonnet', name: 'Sonnet', about: 'Everyday coding' }, { id: 'haiku', name: 'Haiku', about: 'Quick and simple tasks' }] : [{ id: 'gpt-6.3-astra', name: 'GPT-6.3-Astra', about: 'The most capable' }, { id: 'gpt-6.2-sol', name: 'GPT-6.2-Sol', about: 'Fast, for coding and everyday work' }, { id: 'gpt-6-luna', name: 'GPT-6-Luna', about: 'Fast and affordable, for easier tasks' }]), accList: async () => people, accPick: async (a, id) => { people[a].on = id; return people; }, accAdd: async (a, name) => { people[a].list.push({ id: `.${a}-${name}`, name, user: '' }); people[a].on = `.${a}-${name}`; return people; },
    fileTake: async (f) => (held.set(++n, f.name), { id: n, name: f.name, size: f.size, image: f.type.startsWith('image/'), path: `/Users/you/${f.name}` }),
    onInstall: (f) => { on.install = f; }, onDuo: (f) => { on.duo = f; }, hubAbout: async () => '', duoStop: () => { on.halt = true; }, duoMerge: async () => 'main', duoPlace: async (w) => (w ? (spot = w) : spot), duoUndo: async () => ({ left: 0 }),
    termAway: async () => [], termOutside: async () => [], onProject: () => {}, onWhere: () => {}, onShell: () => {},
    duoUnlink: async () => true,
    duoLink: async (id) => { const t = SHELF.find((x) => x.id === id); for (const line of [...(t?.get && !got[id] ? ['Installing it', 'Checking the files'] : []), 'Reading what it does', 'Telling Claude and Codex']) { on.install?.({ id, line }); await wait(650); } got[id] = true; return true; },
    duoSend: async (text, ids, how) => { // a preview: nobody is really there, and it says so
      on.halt = false; if (how?.lead && !/^\s*@/.test(text)) {
        const boss = how.lead; const man = boss === 'claude' ? 'codex' : 'claude'; const go = async (e, ms = 1300) => { if (on.halt) throw 0; on.duo(e); await wait(ms); };
        try {
          await go({ type: 'begin', agent: boss, verb: 'decides' }, 1500); await go({ type: 'plan', agent: boss, worker: man, text: 'This is a preview, so I am not really here. I would keep it to one new file and cover it with tests before touching the login.', tasks: ['Count the attempts in limiter.js', 'Use it in the login', 'Tests for the limit and for the reset'] }, 500);
          for (const [i, add, del, notes] of [[0, 23, 0], [1, 9, 1, 'login.js: a good login has to clear the count'], [2, 41, 0]]) { await go({ type: 'task', i, state: 'going' }, 100); await go({ type: 'agent', agent: man, kind: 'tool', tool: 'edit', target: ['limiter.js', 'login.js', 'login.test.js'][i] }); await go({ type: 'begin', agent: boss, verb: 'checks' }); if (notes) { await go({ type: 'task', i, state: 'again', text: notes }, 300); await go({ type: 'agent', agent: man, kind: 'tool', tool: 'edit', target: 'login.js' }); await go({ type: 'begin', agent: boss, verb: 'checks' }); } await go({ type: 'task', i, state: 'done', add, del, by: man, pass: true }, 100); }
          on.duo({ type: 'turn', agent: boss, text: 'Five wrong tries now pause that person for 15 minutes, and a good login clears the count. Every test passes.', files: [{ file: 'limiter.js' }, { file: 'login.js' }, { file: 'login.test.js' }], add: 73, del: 1 }); on.duo({ type: 'idle', ...(spot === 'copy' ? { branch: 'sadnji/together-preview' } : { undo: 1 }) });
        } catch { on.duo({ type: 'idle', stopped: true }); } return;
      } const only = text.match(/^\s*@(claude|codex)/i)?.[1].toLowerCase(); const play = { claude: [['read', 'README.md'], ['edit', 'login.js'], 'This is a preview, so I am not really here. In the app I would read your project, make the change and tell you what I did.', [{ file: 'login.js' }]], codex: [['read', 'login.js'], ['run', 'npm test'], 'I would go next: check that change, run your tests and fix what does not hold. You write once and we take turns on the same copy.', []] };
      for (const a of only ? [only] : ['claude', 'codex']) { const [x, y, say, files] = play[a]; on.duo({ type: 'begin', agent: a }); for (const [tool, target] of [x, y]) { await wait(900); if (on.halt) { on.duo({ type: 'idle', stopped: true }); return; } on.duo({ type: 'agent', agent: a, kind: 'tool', tool, target }); } await wait(900); on.duo({ type: 'turn', agent: a, text: say, files, add: files.length ? 12 : 0, del: files.length ? 3 : 0 }); }
      on.duo({ type: 'idle', ...(only === 'codex' ? {} : spot === 'copy' ? { branch: 'sadnji/together-preview' } : { undo: 1 }) });
    },
    hubList: async () => ({ at: null, info: {}, rising: [] }), hubSearch: async (q) => { const w = q.toLowerCase().split(/\s+/); return SHELF.filter((t) => w.some((x) => `${t.name} ${t.does} ${t.in} ${t.repo}`.toLowerCase().includes(x))).sort((a, b) => b.stars - a.stars); },
    termOpen: async ({ kind, tool }) => { const id = `t${++n}`; setTimeout(() => on.term({ id, data: `\x1b[1m${tool ?? kind}\x1b[0m\r\n\x1b[90mThis is the web preview. In the app, a real terminal opens here.\x1b[0m\r\n\r\n$ ${kind === 'tool' ? commandFor(tool) : ''}` }), 60); return id; },
    machState: async () => ({ stage: 'ready', on: { id: 'x', name: 'warlock', status: 'started' }, list: [{ id: 'x', name: 'warlock' }], user: 'you', making: baking, mem: { used: 1843, all: 7941 }, pods: [...pods] }), machUse: async () => {}, machList: async () => [{ id: 'x', name: 'warlock' }], machForge: async () => { throw new Error('This is the web preview, so there is no machine behind it.'); }, machForget: async () => {}, machAgain: async () => {}, machBring: async () => {}, machAllow: async () => {}, onForging: () => {}, machPower: async () => { throw new Error('This is the web preview, so there is no machine behind it.'); }, machCheck: async (n) => { if (!/^[a-z][a-z0-9-]*$/.test(n)) throw new Error('Use lowercase letters, numbers and dashes, starting with a letter.'); if (pods.some((p) => p.name === n)) throw new Error(`There is already a pod called ${n}.`); },
    machMake: async ({ name, distro }) => { for (const step of ['Making the pod', 'Preparing it with Ansible']) { baking = { name, distro, step }; on.making?.(baking); await wait(1600); } baking = null; pods.push({ name, distro, on: true, mem: 11_000_000 }); pods.sort((a, b) => a.name.localeCompare(b.name)); }, machPod: async (op, name) => { await wait(500); const i = pods.findIndex((p) => p.name === name); if (op === 'remove') pods.splice(i, 1); else pods[i] = { ...pods[i], on: op === 'start', mem: op === 'start' ? 11_000_000 : null }; },
    machScreen: async () => ({ demo: '<p class="nodesk">In the app, the desktop of your Linux is here, live.</p>' }), onMaking: (f) => { on.making = f; }, clip: async () => '',
    onQueue: (f) => { on.queue = f; }, qList: async () => night(), qWhere: async () => ({ name: 'this project', bare: true }), qOpen: async (f) => { lot = lay(typeof f === 'string' ? f : f.map((x) => held.get(x)).join(' and ')); return go(); }, qStart: async () => go(), qStop: async () => { dark = false; lot.state = 'waiting'; for (const x of lot.parts) if (x.state === 'going') Object.assign(x, { state: 'waiting', step: null, team: null }); return night(); },
    qAnswer: async () => { lot.ask = null; lot.told = true; return go(); }, qClear: async () => { lot = null; return night(); }, qAccept: async () => night(), qDiff: async () => DIFF.claude, qSave: async () => { throw new Error('This is the web preview. In the app, it would be in your folder now.'); },
    termWrite: (id, d) => on.term({ id, data: d === '\r' ? '\r\n$ ' : d === '\x7f' ? '\b \b' : d }), termResize() {}, termClose() {},
  };
}
