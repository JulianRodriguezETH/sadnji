import { read, chip, forShell, numbers, shown, catchDrops } from './drop.js';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import './style.css';
import { plan, PATCHES, NAMES, canPlug } from '../core/plan.js';
import { defaults, options } from '../core/fader.js';
import { Cables } from './cables.js';
import { Machine } from './sound.js';
import { glass, hang, rehang } from './glass.js';
import { Figure } from './figure.js';
import { Nerves } from './nerves.js';
import { SHELF } from '../core/tools.js';
import { ICON, LOUD, MUTED } from './icons.js';
// Glass is drawn with light: a see-through body, a bright edge up left and a softer one down right
const GLASS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${[['gw', '#ffffff', '#d5e0ff', 1.3, 17, 10], ['gr', '#fff1ee', '#ff8a7a', 1.9, 42, 26]].map(([id, key, rim, k, sharp, soft]) => `<filter id="${id}" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB"><feGaussianBlur in="SourceAlpha" stdDeviation=".75" result="b"/><feSpecularLighting in="b" surfaceScale="3.4" specularConstant="${k}" specularExponent="${sharp}" lighting-color="${key}" result="k"><feDistantLight azimuth="230" elevation="40"/></feSpecularLighting><feComposite in="k" in2="SourceAlpha" operator="in" result="a"/><feSpecularLighting in="b" surfaceScale="3" specularConstant=".95" specularExponent="${soft}" lighting-color="${rim}" result="r"><feDistantLight azimuth="48" elevation="32"/></feSpecularLighting><feComposite in="r" in2="SourceAlpha" operator="in" result="c"/><feMerge><feMergeNode in="c"/><feMergeNode in="a"/></feMerge></filter>`).join('')}</defs></svg>`;
document.body.insertAdjacentHTML('beforeend', GLASS);
const icon = (k) => `<svg class="rg" viewBox="0 0 24 24" aria-hidden="true"><path class="body" fill-rule="evenodd" d="${ICON[k]}"/><path filter="url(#gr)" fill-rule="evenodd" d="${ICON[k]}"/></svg>`;
import { playDemo, webApi } from './demo.js';
import { queueHtml, queueView } from './queue.js';
import { machinesHtml, machinesView } from './machines.js';
import { sign } from './sign.js';

const NAME = 'sadnji';
const api = window.bridge ?? webApi();
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(`${NAME}.${k}`)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`${NAME}.${k}`, JSON.stringify(v)); } catch { /* private window */ } },
};
const num = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));
const same = (a, b) => a.length === b.length && a.every((x) => b.some((y) => x[0] === y[0] && x[1] === y[1]));
const copyPatch = (p) => p.cables.map((c) => [...c]);

const saved = store.get('cables', null);
const S = { cables: Array.isArray(saved) && saved.length < 20 && saved.every((x) => Array.isArray(x) && canPlug(x[0], x[1])) ? saved : copyPatch(PATCHES[0]), rounds: store.get('rounds', 2), run: null, blocks: [], project: null, notes: [], lanes: null, brain: {} };

// ---------- page ----------
const jack = (m, d) => `<button class="jack" data-mod="${m}" data-dir="${d}" title="${d === 'in' ? 'In' : 'Out'}" aria-label="${NAMES[m]} ${d === 'in' ? 'input' : 'output'}"></button>`;
const agent = (a) => `<section class="mod glass in-up" data-mod="${a}"><h3>${NAMES[a]}<small></small></h3><p class="now"></p><p class="tok"></p><div class="jacks">${jack(a, 'in')}${jack(a, 'out')}</div></section>`;
const shape = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`; const PLAY = icon('run'); const STOP = shape('<path d="M5 5h14v14H5z"/>');
// The speaker is a solid block of clear glass seen at an angle (art/icons.py works out its walls)
const walls = (m, k) => m.map(([o, d]) => `<path d="${d}" opacity="${Math.min(1, o * k).toFixed(2)}"/>`).join('');
const block = (b) => `<svg class="g3" viewBox="0 0 24 24" aria-hidden="true"><path class="edge far" d="${b.back}"/>${walls(b.far, 0.45)}${walls(b.near, 0.95)}<path d="${b.front}" opacity=".10"/><path filter="url(#gw)" d="${b.front}"/><path class="edge" d="${b.front}"/></svg>`;
const EAR = block(LOUD); const DEAF = block(MUTED);

$('#app').innerHTML = `
<div class="bg"></div><div id="nerves" aria-hidden="true"></div><div id="scene" hidden><div class="plane"><div></div><div class="low"><p>Use Claude Code or Codex<br>in any folder and it will<br>show up here.</p></div></div></div><canvas id="fig" aria-hidden="true"></canvas>
<div id="intro"><h1 aria-label="${NAME}">${NAME}</h1><button id="enter" aria-label="Enter"><span class="halo"><canvas></canvas><b>E</b></span><b>nter</b></button></div>
<div id="grab"></div><div class="top"><div class="brand">${NAME}</div>
  <nav class="seg px"><i class="blob"></i>${[['terms', 'Terminal'], ['machines', 'Machine'], ['rack', 'Mixer'], ['dash', 'Dashboard'], ['sec', 'Security'], ['usage', 'Usage']].map(([id, n]) => `<button data-view="${id}">${n}</button>`).join('')}</nav>
  <div class="right"><button id="pick" class="key soft">Open a folder</button><div class="sound px"><button id="mute" aria-label="Sound"></button><input id="vol" type="range" min="0" max="1" step="0.01" aria-label="Volume"></div></div></div>
<main>
  <div class="view" id="v-dash" hidden><form class="lead" id="seek"><p class="say"></p><p class="key1" id="when"></p><input type="search" id="find" aria-label="Search GitHub" placeholder="Search GitHub" spellcheck="false"></form>
    <section class="one glass in-up"><div class="duo"><ol class="hub"></ol><i class="tongue" hidden></i><aside class="px card"></aside></div></section></div>
  <div class="view" id="v-rack" hidden>
    <p class="say" aria-live="polite"></p>
    <div class="stage"><div class="rack">
      <section class="mod in glass in-up" data-mod="in"><textarea id="prompt" aria-label="Prompt" placeholder="What should they build?"></textarea><button class="run" id="run"></button><div class="jacks">${jack('in', 'out')}</div></section>
      ${agent('claude')}${agent('codex')}
      <section class="mod glass in-up" data-mod="test"><h3>Test<button class="x" id="rmtest" aria-label="Remove test">×</button></h3><input type="text" id="cmd" aria-label="Test command" placeholder="npm test" spellcheck="false"><div class="msg"></div><div class="jacks">${jack('test', 'in')}${jack('test', 'out')}</div></section>
      <section class="mod out glass in-up" data-mod="out"><h3>Result</h3><div class="msg"></div><div class="jacks">${jack('out', 'in')}</div></section>
    </div><canvas aria-hidden="true"></canvas></div>
    <div class="dock"><div class="arr in-up" hidden></div><div><label class="tests"><span>How do you run your tests?</span><input type="text" id="tests" placeholder="npm test" title="The command that runs your tests. With it, the best mix is found for you." spellcheck="false"></label><div class="seg px" id="ways" role="group" aria-label="Ways to work together" hidden><i class="blob"></i>${PATCHES.map((p) => `<button data-patch="${p.id}" title="${p.hint}">${p.name}</button>`).join('')}</div><button id="more" class="key soft">Other ways</button><button id="addtest" class="key soft">Add test</button></div></div>
  </div>
  <div class="view" id="v-terms" hidden><p class="band"><span></span><span></span></p><div class="field"><section class="term pair glass in-up"><header><button class="who1 claude" data-acc="claude" aria-haspopup="true" title="Change the Claude account"><b>Claude</b><small></small></button><button class="who1 codex" data-acc="codex" aria-haspopup="true" title="Change the Codex account"><b>Codex</b><small></small></button><span class="links"></span><em class="branch"></em><button class="key soft" id="undo" hidden>Undo</button><button class="key" id="merge" hidden>Save to my folder</button><button class="x" id="apart" aria-label="Close the shared terminal" title="Close it and use one alone">×</button></header>${queueHtml}<div class="talk" aria-live="polite" tabindex="0"></div><div class="tray" hidden></div><form id="ask"><i>&gt;</i><textarea rows="1" aria-label="Message for Claude and Codex" placeholder="Write to both" spellcheck="false"></textarea><button class="key soft" type="button" id="lead"></button><button class="key soft" id="go" hidden>Stop</button></form><i class="grip"></i></section></div><div class="dock"><div><button class="btn" id="fetch" hidden></button><div class="seg px"><button id="both" hidden>Both</button><button data-term="claude">Claude alone</button><button data-term="codex">Codex alone</button><button data-term="shell">Shell</button></div><button class="key soft" id="tidy" hidden>Tidy</button></div></div></div>
  ${machinesHtml}
  <div class="view" id="v-sec" hidden><p class="say" aria-live="polite"></p><div class="secs"><section class="glass finds in-up"><ul></ul></section></div><div class="dock"><form class="px pent in-up" hidden><b>Shannon</b><span>It attacks your running app for real. A full run takes over an hour and spends API credit.</span><input type="text" id="target" aria-label="Address of your app" placeholder="http://localhost:3000" spellcheck="false"><label><input type="checkbox" id="own"> This app is mine, and it is not production.</label><div><button class="key" id="attack">Start</button><button class="key soft" type="button" id="pentset">Set up</button><button class="key soft" type="button" id="pentx">Close</button></div></form><div class="row"><button class="key" id="scan">Scan the project</button><button class="key soft" id="pent">Pentest my app</button></div></div></div>
  <div class="view" id="v-usage" hidden></div>
  <div class="view" id="v-mix" hidden><p class="say"></p><div class="deck"><div class="stems px in-up"></div><div class="code glass in-up"><pre tabindex="0"></pre><div class="pairs" hidden></div><label class="cmdline"><i>Tested with</i><input type="text" id="mixcmd" aria-label="Test command" placeholder="the command that runs your tests" spellcheck="false"></label></div></div>
    <div class="dock"><div class="fader in-up"><div class="end" data-s="claude"><i class="lamp"></i><b>Claude</b><small></small></div><div class="track" role="slider" tabindex="0" aria-label="Blend between Claude and Codex" aria-valuemin="0" aria-valuemax="100"><i class="cap"></i></div><div class="end" data-s="codex"><i class="lamp"></i><b>Codex</b><small></small></div></div>
      <div class="row acts2"><button class="key" id="best" title="Tries the combinations and keeps the smallest one that passes every test">Best mix</button><button class="key" id="clash" aria-pressed="false" title="The tests where one of them proves the other wrong">Clash</button><button class="key" id="blind" title="Choose without knowing who wrote it">Blind pick</button><i></i><button class="key soft" id="mixsave">Save to my folder</button><button class="key soft" id="mixtoss">Discard</button></div></div></div>
  <div class="sheet glass" hidden></div>
</main>`;
$$('.rack .mod').forEach((m, i) => m.style.setProperty('--i', i));

// ---------- motion ----------
const calm = matchMedia('(prefers-reduced-motion:reduce)');
const replay = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
const put = (el, text) => { if (el.textContent !== text) { el.textContent = text; replay(el, 'swap'); } };
function blobs() { // the light that slides under the chosen item
  for (const seg of $$('.seg')) { const b = $('.blob', seg); const on = $('[aria-current],[aria-pressed=true]', seg); if (!b || !seg.offsetWidth) continue; b.style.opacity = on ? 1 : 0; if (on) { b.style.setProperty('--x', `${on.offsetLeft}px`); b.style.setProperty('--w', `${on.offsetWidth}px`); } }
}
addEventListener('resize', () => { blobs(); if (S.view === 'terms') tidy(); });
const bg = $('.bg');
const CAM = { machines: 'scale(1.42) translate(-9%,-6%)', dash: 'scale(1.16) translate(0,4%)', mix: 'scale(1.3) translate(8%,-1%)', sec: 'scale(1.55) translate(0,-9%)', rack: 'scale(1.02)', terms: 'scale(1.5) translate(-13%,7%)', map: 'scale(1.3) translate(0,-5%)', usage: 'scale(1.42) translate(9%,-11%)' }; // where the camera goes for each view
let drift = 0; addEventListener('pointermove', (e) => { // only on the first screen: elsewhere the picture stays still and the glass is free
  if (S.view || drift || calm.matches || e.pointerType === 'touch') return;
  drift = requestAnimationFrame(() => { drift = 0; bg.style.setProperty('--px', `${(0.5 - e.clientX / innerWidth) * 22}px`); bg.style.setProperty('--py', `${(0.5 - e.clientY / innerHeight) * 14}px`); });
}, { passive: true });

// The ring behind the E of Enter is the figure's halo: letters on a grid, flickering, faster under the pointer
function halo(box) {
  const c = $('canvas', box); const W = 88, H = 90, d = Math.max(2, devicePixelRatio || 1); c.width = W * d; c.height = H * d; const g = c.getContext('2d'); g.scale(d, d); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 6.9px JBMono, Menlo, monospace';
  const cells = []; for (let y = 0; y < H / 6; y++) for (let x = 0; x < W / 4; x++) { const u = x * 4 + 2 - W / 2, v = y * 6 + 3 - H / 2, r = Math.hypot(u, v), a = Math.atan2(v, u); const ring = Math.exp(-(((r - 27) / 2.4) ** 2)), dash = Math.sin(a * 14) > 0 ? 0.4 * Math.exp(-(((r - 34.5) / 1.9) ** 2)) : 0; const b = Math.max(ring, dash); if (b > 0.16) cells.push({ x: x * 4 + 2, y: y * 6 + 3.2, b, a, n: Math.random() }); }
  const ramp = ['.,`', ':-~', '+=c', '7x?', 'vz1', 'XZO', '8$&', '0#B']; let last = 0;
  const draw = (t) => {
    const hot = $('#enter').matches(':hover,:focus-visible'); g.clearRect(0, 0, W, H);
    for (const k of cells) { const run = Math.max(0, Math.cos(k.a - t * (hot ? 4 : 0.9))) ** 6; const b = Math.min(1, k.b * (0.9 + run * 0.5 + (hot ? 0.2 : 0))); const s = ramp[Math.min(7, Math.floor(b ** 0.7 * 8))]; g.fillStyle = `rgba(255,${232 + run * 20 | 0},${170 + run * 70 | 0},${Math.min(1, b * 1.7)})`; g.fillText(s[Math.floor(k.n * 97 + (k.n > 0.6 ? t * (hot ? 12 : 4) : 0)) % 3], k.x, k.y); }
  };
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches; const loop = (ms) => { if (!c.isConnected || $('#intro').hidden || $('#intro').classList.contains('bye')) return; if (ms - last > 60) { last = ms; draw(ms / 1000); } requestAnimationFrame(loop); };
  document.fonts.load('700 8px JBMono').catch(() => {}).then(() => { draw(0); if (!still) requestAnimationFrame(loop); });
}
halo($('.halo'));

// ---------- the figure ----------
// One character for the whole app. It walks between views, and the wind in its
// capes is how busy things are: green for Claude, yellow for Codex.
const fig = (() => { try { return new Figure($('#fig')); } catch { return { go() {}, away() {}, stir() {}, burst() {}, want: [0, 0, 0] }; } })();
function stand(id, jump) {
  const w = innerWidth; const h = innerHeight; const small = w < 980;
  if (id === 'intro') fig.go(w * (small ? 0.42 : 0.5), h * (small ? 0.70 : 0.80), Math.min(h * 0.74, w * (small ? 0.92 : 0.7)), { cell: small ? [4, 6] : [5, 8], ground: 1, jump });
  else if (id === 'rack' && !small && h > 700) fig.go(w * 0.135, h - 74, Math.min(h * 0.36, w * 0.25), { cell: [4, 6], jump });
  else if (id === 'mix' && !small && h > 700) fig.go(Math.max(150, w / 2 - 440), h - 206, Math.min(h * 0.34, 330), { cell: [4, 6], jump });
  else if (id === 'terms' && h >= 600) fig.go(w * 0.48, 66 + h * 0.24, h * 0.225, { cell: [4, 6], ground: 1, jump }); else if (id === 'usage' && S.bare) fig.go(w * (small ? 0.56 : 0.655), h * (small ? 0.86 : 0.865), Math.min(h * (small ? 0.4 : 0.6), w * 0.9), { cell: small ? [4, 6] : [5, 8], ground: 1, jump }); else fig.away();
  $('#scene').hidden = !(id === 'usage' && S.bare); $('.plane').style.setProperty('--k', Math.min((w / 1440) * 0.9, (h / 900) * 1.05).toFixed(3));
}
addEventListener('resize', () => stand(S.view ?? 'intro', true));
const nerves = new Nerves($('#nerves'));
const busy = () => { nerves.want = ['claude', 'codex'].map((a) => (S.blocks.some((b) => !b.end && b.agent === a) ? 1 : 0)); fig.want = [S.blocks.some((b) => !b.end && b.agent === 'claude') ? 1 : 0, S.blocks.some((b) => !b.end && b.agent === 'codex') ? 1 : 0, 0]; };

// ---------- sound ----------
let M = null; let muted = store.get('muted', false);
const vol = $('#vol'); vol.value = store.get('vol', 0.65);
const gain = () => (muted ? 0 : Number(vol.value) ** 1.6);
function sound() { M ??= new Machine(new AudioContext({ latencyHint: 'interactive' }), { volume: gain() }); if (M.ctx.state === 'suspended') M.ctx.resume(); return M; }
function setVol() {
  if (M) M.master.gain.setTargetAtTime(gain(), M.ctx.currentTime, 0.02);
  $('#mute').innerHTML = muted ? DEAF : EAR;
  $('#mute').setAttribute('aria-pressed', String(!muted)); store.set('vol', Number(vol.value)); store.set('muted', muted);
}
vol.oninput = setVol; $('#mute').onclick = () => { muted = !muted; setVol(); }; setVol();
const fx = (k) => { try { sound()[k](); } catch { /* no audio device */ } };


// ---------- patch ----------
const stage = $('.stage');
const ropes = new Cables($('.stage canvas'), stage, { onChange: (c) => setCables(c), onPlug: () => fx('plug'), onUnplug: () => fx('unplug') }); ropes.fits = canPlug;
const mod = (m) => $(`.mod[data-mod="${m}"]`);
const glow = (m, on) => mod(m).classList.toggle('live', !!on);
const demo = () => api.web || !S.project;

function showTest(on) { S.showTest = on; mod('test').hidden = !on; $('.rack').classList.toggle('t', on); ways(); }
function ways(open = S.ways) { const cmd = $('#cmd'); const tests = $('#tests'); S.ways = open; const mix = !S.plan || S.plan.mode === 'mix'; const w = open || !mix; $('#ways').hidden = !w; $('#more').hidden = w; $('#addtest').hidden = !w || mix || S.showTest; $('.tests').hidden = !mix || S.showTest || (!!cmd.value.trim() && document.activeElement !== tests); } // it is only asked when the project does not say
function setCables(c) { S.cables = c; store.set('cables', c); showTest(S.showTest || c.some((x) => x.includes('test'))); ropes.set(c); refresh(); }

const NOISE = '0123456789ABCDEF<>/\\#+=';
function decode(el, text, delay = 0) { // letters arrive as green noise and settle into words
  el.textContent = text; if (calm.matches) return; const w = el.getBoundingClientRect().width; el.style.width = `${w}px`; el.classList.add('noise'); const t0 = performance.now() + delay; const n = text.length;
  const tick = (t) => { if (!el.isConnected) return; const k = Math.max(0, (t - t0) / 26); if (k >= n + 7) { el.textContent = text; el.style.width = ''; el.classList.remove('noise'); return; } el.textContent = [...text].map((c, i) => (c === ' ' || i < k - 7 ? c : i < k + 2 ? NOISE[(Math.random() * NOISE.length) | 0] : ' ')).join(''); requestAnimationFrame(tick); }; requestAnimationFrame(tick);
}
function speak(text, bad, say = $('#v-rack .say')) { // the sentence rewrites itself word by word
  const key = `${text}${!!S.run}`; if (say.dataset.k === key) return; say.dataset.k = key; say.replaceChildren(); let at = 0;
  text.split(/(?<= )/).forEach((w) => {
    const s = document.createElement('span'); const n = !bad && !S.run && say.closest('#v-rack') && S.plan.mode === 'relay' && w.match(/^(\d) $/); say.append(s);
    if (n) { const b = document.createElement('button'); b.id = 'rounds'; b.textContent = n[1]; b.title = 'Change how many rounds'; b.setAttribute('aria-label', `${n[1]} rounds, press to change`); s.append(b, ' '); } else decode(s, w, at); at += w.length * 11;
  }); say.setAttribute('aria-label', text);
}
function setRounds(v) { if (S.run) return; S.rounds = ((v + 4) % 5) + 1; store.set('rounds', S.rounds); fx('click'); refresh(); $('#rounds')?.focus({ preventScroll: true }); }
$('#v-rack .say').onclick = (e) => { if (e.target.id === 'rounds') setRounds(S.rounds + 1); };
$('#v-rack .say').onkeydown = (e) => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d && e.target.id === 'rounds') { e.preventDefault(); setRounds(S.rounds + d); } };

function refresh() {
  const p = plan(S.cables, { rounds: S.rounds }); S.plan = p;
  for (const b of $$('[data-patch]')) b.setAttribute('aria-pressed', String(same(PATCHES.find((x) => x.id === b.dataset.patch).cables, S.cables)));
  ways(); blobs(); speak(p.ok ? (p.mode === 'mix' && cmd.value.trim() ? 'Both build it apart. Then the best mix is found.' : p.say) : p.error, !p.ok);
  const b = $('#run'); const label = S.run ? 'Stop' : demo() ? 'Play the demo' : 'Run'; b.innerHTML = S.run ? STOP : PLAY; b.title = label; b.setAttribute('aria-label', label); b.disabled = !S.run && !p.ok;
  if (!S.run && !S.lanes && !S.error) $('.msg', mod('out')).textContent = api.web ? 'A preview. The agents are invented.' : demo() ? 'Open a folder to run this for real.' : '';
}
$$('[data-patch]').forEach((b) => { b.onclick = () => { if (S.run) return; fx('plug'); if (!S.lanes || demo()) reset(); S.showTest = false; setCables(copyPatch(PATCHES.find((p) => p.id === b.dataset.patch))); }; });
$('#addtest').onclick = () => {
  if (S.run) return; fx('plug'); const c = S.cables.map(([a, b]) => [a, b === 'out' ? 'test' : b]); if (c.some((x) => x[1] === 'test')) c.push(['test', 'out']);
  S.showTest = true; setCables(c); replay(mod('test'), 'in-up'); glass(mod('test')); ropes.follow(900); $('#cmd').focus({ preventScroll: true });
};
$('#rmtest').onclick = () => { if (S.run) return; fx('unplug'); S.showTest = false; setCables(S.cables.filter((x) => x[0] !== 'test').map(([a, b]) => [a, b === 'test' ? 'out' : b])); ropes.follow(600); };

const prompt = $('#prompt'); const cmd = $('#cmd');
prompt.value = store.get('prompt', api.web ? 'Add rate limiting to the login endpoint' : ''); cmd.value = store.get('cmd', api.web ? 'npm test' : ''); const tests = $('#tests'); tests.value = cmd.value; tests.onblur = () => ways();
const keepCmd = (v, from) => { for (const i of [cmd, tests, $('#mixcmd')]) if (i !== from) i.value = v; store.set(S.project ? `cmd:${S.project.root}` : 'cmd', v); };
tests.oninput = () => { keepCmd(tests.value, tests); refresh(); }; tests.onkeydown = (e) => { if (e.key === 'Enter') $('#run').click(); }; $('#more').onclick = () => { fx('click'); ways(true); blobs(); glass($('.dock', $('#v-rack'))); };
prompt.oninput = () => store.set('prompt', prompt.value); cmd.oninput = () => keepCmd(cmd.value, cmd);
prompt.onkeydown = (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('#run').click(); } };

function reset() {
  S.court = null;
  Object.assign(S, { sought: false, blocks: [], lanes: null, stems: null, pick: null, notes: [], error: null, saved: 0, tok: { claude: [0, 0], codex: [0, 0] }, lastTest: null }); $('.sheet').hidden = true; $('.arr').hidden = true; $('.arr').dataset.r = '';
  for (const a of ['claude', 'codex']) { $('.now', mod(a)).textContent = ''; $('.tok', mod(a)).textContent = ''; } for (const a of ['claude', 'codex', 'test']) glow(a);
  $('.msg', mod('test')).textContent = ''; $('.msg', mod('out')).textContent = '';
}
const clean = (e) => String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
$('#run').onclick = async () => {
  if (S.run) { S.run.stop(); return; }
  const text = prompt.value.trim(); if (!S.plan.ok) return;
  if (!demo() && !text) { prompt.focus(); toast('Write what they should build first.'); return; }
  if (S.lanes && !demo()) { toast('Keep or discard the last result first.'); look(); return; }
  reset(); S.t0 = Date.now(); ropes.locked = true; $('.arr').hidden = false; replay($('.arr'), 'in-up');
  if (demo()) S.run = playDemo({ cables: S.cables, rounds: S.rounds }, onRun);
  else { S.run = { stop: () => api.stop() }; try { await api.run({ prompt: text, cables: S.cables, rounds: S.rounds, testCmd: cmd.value }); } catch (e) { onRun({ type: 'failed', error: clean(e) }); } }
  refresh(); clearInterval(S.clock); if (S.run) S.clock = setInterval(drawBlocks, 250);
};

const other = (a) => (a === 'claude' ? 'codex' : 'claude');
const source = (a, verb) => (verb === 'builds' ? 'in' : verb === 'fixes' && S.lastTest === false ? 'test' : other(a));
function live() {
  busy();
  const on = S.blocks.filter((b) => !b.end); ropes.live = new Set(on.filter((b) => b.agent !== 'test').map((b) => `${source(b.agent, b.verb)}>${b.agent}`));
  if (on.some((b) => b.agent === 'test')) for (const [a, b] of S.cables) if (b === 'test') ropes.live.add(`${a}>test`); ropes.wake();
}
const now = (a, text) => put($('.now', mod(a)), text);
const VERB = { edit: 'Editing', run: 'Running', read: 'Reading', search: 'Looking for', other: 'Using' };
const DOING = { builds: 'Building', reviews: 'Reviewing', fixes: 'Fixing', merges: 'Merging both', finishes: 'Finishing', compares: 'Comparing' };
const DID = { builds: 'Built', reviews: 'Reviewed', fixes: 'Fixed', merges: 'Merged', finishes: 'Finished', compares: 'Improved' };

function onRun(e) {
  if (e.type === 'begin') {
    S.blocks.push({ agent: e.agent, verb: e.verb, t: Date.now() - S.t0 }); glow(e.agent, true);
    if (e.agent === 'test') put($('.msg', mod('test')), 'Running'); else now(e.agent, DOING[e.verb] ?? e.verb); live(); drawBlocks();
  } else if (e.type === 'finish') {
    const b = S.blocks.findLast((x) => x.agent === e.agent && !x.end); if (b) { b.end = Date.now() - S.t0; b.ok = e.ok; } glow(e.agent);
    if (e.agent !== 'test') now(e.agent, e.ok ? DID[e.verb] ?? '' : 'Stopped'); live();
  } else if (e.type === 'agent') {
    if (e.kind === 'tool') { now(e.agent, `${VERB[e.tool] ?? 'Using'} ${e.target}`); fig.stir(0.16); }
    if (e.kind === 'text' && !/VERDICT:/i.test(e.text)) now(e.agent, e.text.replace(/\s+/g, ' ').slice(0, 220));
    if (e.tokens) { const t = S.tok[e.agent]; t[0] += e.tokens.input + e.tokens.output; t[1] += e.tokens.cached; const el = $('.tok', mod(e.agent)); el.textContent = `${num(t[0])} tokens`; el.title = `${num(t[1])} more came from cache`; }
  } else if (e.type === 'verdict') {
    const ok = e.verdict === 'APPROVED'; S.notes.push(`${NAMES[e.agent]}, round ${e.round}: ${e.text.replace(/\W*VERDICT:.*$/im, '').trim()}`); now(e.agent, ok ? 'Approved' : 'Sent back with notes'); if (ok) fig.burst();
  } else if (e.type === 'tested') {
    S.lastTest = e.pass; const m = $('.msg', mod('test')); m.innerHTML = `<b>${e.pass ? 'Pass' : 'Fail'}</b>${esc(e.output.trim().split('\n').pop().slice(0, 80))}`; replay(m, 'swap'); if (e.pass) fig.burst();
  } else if (e.type === 'mixing') mixing(e); else if (e.type === 'court') courting(e); else if (e.type === 'note') { S.notes.push(e.text); toast(esc(e.text), 6000); } else if (e.type === 'done') { S.lanes = e.lanes; S.stems = e.stems ?? null; S.saved = e.saved ?? 0; finish(true); outCard(); if (S.stems && S.view === 'rack') setTimeout(() => S.stems && S.view === 'rack' && go('mix'), 1300); } else if (e.type === 'failed') { S.error = e.error; finish(false); put($('.msg', mod('out')), e.error); }
}
function finish(good) {
  for (const b of S.blocks) if (!b.end) { b.end = Date.now() - S.t0; b.ok = false; }
  S.run = null; ropes.locked = false; clearInterval(S.clock); drawBlocks(); live(); for (const a of ['claude', 'codex', 'test']) glow(a); refresh();
}
const size = (l) => `${l.files.length} ${l.files.length === 1 ? 'file' : 'files'}, +${l.add} −${l.del}`;
function outCard() {
  const n = S.lanes.length; const m = $('.msg', mod('out')); m.innerHTML = `<b>${n === 1 ? 'Ready' : 'Two versions'}</b>${n === 1 ? size(S.lanes[0]) : ''}<button class="btn">${S.stems ? 'Mix them' : n > 1 ? 'Compare' : 'Look'}</button>`; replay(m, 'swap'); $('button', m).onclick = look;
}
function drawBlocks() { // a thin score of who worked when
  const arr = $('.arr'); const at = S.run ? Date.now() - S.t0 : Math.max(1, ...S.blocks.map((b) => b.end ?? 0)); const span = S.run ? Math.max(14000, at * 1.08) : at;
  const rows = ['claude', 'codex', 'test'].filter((a) => S.blocks.some((b) => b.agent === a));
  if (arr.dataset.r !== rows.join()) { arr.dataset.r = rows.join(); arr.innerHTML = rows.map((r) => `<span class="${r}">${NAMES[r]}</span><div class="lane" data-r="${r}"></div>`).join(''); }
  for (const b of S.blocks) {
    if (!b.el?.isConnected) { b.el = document.createElement('i'); b.el.title = b.verb; $(`[data-r="${b.agent}"]`, arr).append(b.el); }
    b.el.className = `blk ${b.agent}${b.end && b.ok === false ? ' no' : ''}${S.run && !b.end ? ' on' : ''}`; b.el.style.left = `${(b.t / span) * 100}%`; b.el.style.width = `max(13px,${(((b.end ?? at) - b.t) / span) * 100}%)`;
  }
}

// ---------- results ----------
function diffHtml(t) {
  const all = t.split('\n');
  const out = all.slice(0, 4000).map((l) => {
    if (/^(index |--- |\+\+\+ |new file|deleted file|similarity)/.test(l)) return '';
    const k = l.startsWith('diff --git') ? 'f' : l.startsWith('@@') ? 'h' : l[0] === '+' ? 'a' : l[0] === '-' ? 'd' : ''; return k === 'h' ? '<span class="h"> </span>' : `<span class="${k}">${esc(k === 'f' ? l.replace(/^.* b\//, '') : l) || ' '}</span>`;
  }).join('');
  return out + (all.length > 4000 ? '<span class="h">Long change. Keep it as a branch to read the rest.</span>' : '');
}
const look = () => (S.stems ? go('mix') : sheet());
function sheet() {
  const s = $('.sheet'); const o = mod('out').getBoundingClientRect(); s.style.setProperty('--ox', `${o.left + o.width / 2}px`); s.style.setProperty('--oy', `${o.top + o.height / 2}px`);
  const n = S.lanes.length; const real = !demo(); const notes = [...S.notes, ...(S.saved > 500 ? [`About ${num(S.saved)} tokens were left out of what the agents had to read.`] : [])];
  s.innerHTML = `<header><h1>${n > 1 ? 'Pick one' : 'The result'}</h1>${real ? '<button class="btn soft" id="toss">Discard</button>' : ''}<button class="btn soft" id="shut">Close</button></header>${notes.length ? `<div class="notes">${esc(notes.join('\n'))}</div>` : ''}<div class="cols">${S.lanes.map((l) => `<section class="col"><div><h2>${n > 1 ? NAMES[l.lane] : 'Changes'}</h2><span class="n">${size(l)}${l.tests ? (l.tests === 'pass' ? ', tests pass' : ', tests fail') : ''}</span>${real && l.files.length ? `<button class="btn" data-keep="${l.lane}">Keep as branch</button>` : ''}</div><pre tabindex="0">${l.text.trim() ? diffHtml(l.text) : '<span>No files changed.</span>'}</pre></section>`).join('')}</div>`;
  s.hidden = false; glass(s); $('#shut').onclick = shut; $('#shut').focus();
  if ($('#toss')) $('#toss').onclick = async () => { await api.discard(); shut(); reset(); refresh(); toast('Discarded'); };
  $$('[data-keep]').forEach((b) => { b.onclick = async () => { b.disabled = true; try { const br = await api.keep(b.dataset.keep); shut(); reset(); refresh(); fx('plug'); toast(`Saved. Bring it in with <code>git merge ${esc(br)}</code>`, 12000); } catch (e) { b.disabled = false; toast(esc(clean(e))); } }; });
}
function shut() { const s = $('.sheet'); if (s.hidden) return; if (calm.matches) { s.hidden = true; return; } s.classList.add('bye'); setTimeout(() => { s.hidden = true; s.classList.remove('bye'); }, 210); }
let tt;
function toast(html, ms = 4200) { $('.toast')?.remove(); clearTimeout(tt); const t = document.createElement('div'); t.className = 'toast in-up'; t.setAttribute('role', 'status'); t.innerHTML = html; document.body.append(t); tt = setTimeout(() => t.remove(), ms); }

// ---------- mixer ----------
// Two versions, one fader. The bass is Claude, the metal is Codex, and the kick
// only comes in while the mix passes the tests.
const track = $('.track'); const mixSay = $('#v-mix .say'); const code = () => S.stems.filter((s) => !s.test); let asked = 0; let wait;
const sideOn = (s, p = S.pick) => (s.by === 'both' ? p[s.file] : p[s.file] === s.by);
function position(p) { // where the fader sits for any set of choices
  const cs = code(); const cx = cs.filter((s) => s.by !== 'claude'); const cl = cs.filter((s) => s.by !== 'codex'); const part = (l, f) => (l.length ? l.filter(f).length / l.length : null);
  const a = part(cx, (s) => p[s.file] !== 'claude'); const b = part(cl, (s) => p[s.file] === 'codex'); return a === null ? (b ?? 0) : b === null ? a : (a + b) / 2;
}
function setFader(x) { S.x = x; fig.want = [1 - x, x, 0]; fig.stir(0.06); track.style.setProperty('--f', x); track.setAttribute('aria-valuenow', Math.round(x * 100)); track.setAttribute('aria-valuetext', x < 0.02 ? 'All Claude' : x > 0.98 ? 'All Codex' : `${Math.round(x * 100)} percent toward Codex`); bg.style.setProperty('--cam', `scale(1.3) translate(${(0.5 - x) * 17}%,-1%)`); }
function lamps(state) { if (state?.project !== undefined) state = { claude: state.project, codex: state.project, own: true }; for (const a of ['claude', 'codex']) { const e = $(`.end[data-s=${a}]`); const v = state === 'wait' ? 'wait' : state?.[a] === undefined ? '' : state[a] ? 'pass' : 'fail'; $('.lamp', e).className = `lamp ${v}`; $('small', e).textContent = v === 'wait' ? 'testing' : v ? `${state.own ? '' : 'its '}tests ${v}` : ''; } }
// What the big panel shows: the mix, where they clash, or a blind choice
function face(k) { S.face = k; $('.code pre').hidden = k !== 'mix'; $('.pairs').hidden = k === 'mix'; $('#clash').setAttribute('aria-pressed', String(k === 'clash')); $('#v-mix').classList.toggle('hush', k === 'blind'); $('#blind').textContent = k === 'blind' ? 'Leave' : 'Blind pick'; }
async function clash() { // each version against the other's tests, so you see what they disagree about
  if (S.face === 'clash') { face('mix'); blend(); return; } if (S.seek) return; const c = $('#mixcmd').value.trim(); if (!c) { $('.cmdline').hidden = false; $('#mixcmd').focus(); toast('Type the command that runs your tests.'); return; }
  asked++; face('clash'); const box = $('.pairs'); box.innerHTML = ''; if (S.court) { rulings(); return; } speak('Looking for where they disagree.', false, mixSay); const my = asked; let r; try { r = await api.mixClash(c); } catch (e) { if (my === asked) { face('mix'); toast(esc(clean(e))); } return; } if (my !== asked || S.face !== 'clash') return;
  const n = r.reduce((t, x) => t + Math.max(1, x.fails.length), 0); speak(n ? `They clash on ${n} ${n === 1 ? 'point' : 'points'}.` : 'No clash. Each version passes the other’s tests.', false, mixSay);
  box.innerHTML = r.map((x) => `<section class="vs ${x.judge}"><h3><b class="${x.judge}">${NAMES[x.judge]}</b> proves <b class="${x.who}">${NAMES[x.who]}</b> wrong</h3>${x.fails.map((f) => `<article><h4>${esc(f.name)}</h4>${f.code ? `<pre>${esc(f.code)}</pre>` : ''}</article>`).join('') || `<article><pre>${esc(x.output)}</pre></article>`}</section>`).join('');
}
const splitFiles = (t) => Object.fromEntries(t.split(/^(?=diff --git )/m).filter((x) => x.trim()).map((x) => [x.split('\n')[0].replace(/^.* b\//, ''), x]));
const plainDiff = (t) => t.split('\n').filter((l) => !/^(diff --git|index |--- |\+\+\+ |new file|deleted file|similarity|@@|\\ No)/.test(l)).map((l) => `<span class="${l[0] === '+' ? 'n' : l[0] === '-' ? 'm' : ''}">${esc(l) || ' '}</span>`).join('');
function blind() { // the names come off, and you find out at the end whose work you like
  if (S.face === 'blind') { face('mix'); blend(); return; } if (S.seek || S.lanes?.length !== 2) return; const by = Object.fromEntries(S.lanes.map((l) => [l.lane, splitFiles(l.text)])); const shared = code().filter((s) => s.by === 'both' && by.claude[s.file] && by.codex[s.file]).map((s) => s.file);
  const join = (a) => code().filter((s) => by[a][s.file]).map((s) => `${nameOf(s.file)}\n${by[a][s.file]}`).join('\n'); const rounds = shared.length ? shared.map((f) => ({ f, claude: by.claude[f], codex: by.codex[f] })) : [{ f: null, claude: join('claude'), codex: join('codex') }]; const got = []; asked++; face('blind');
  const ask = () => {
    const r = rounds[got.length]; const order = Math.random() < 0.5 ? ['claude', 'codex'] : ['codex', 'claude']; speak(`${r.f ? nameOf(r.f) : 'The whole change'}. Which one do you prefer?`, false, mixSay);
    $('.pairs').innerHTML = `<div class="two">${order.map((a, i) => `<div><button class="key" data-a="${i}">${'AB'[i]}</button><pre tabindex="0">${plainDiff(r[a])}</pre></div>`).join('')}</div>`; $$('[data-a]').forEach((b) => { b.onclick = () => { fx('click'); got.push([r.f, order[b.dataset.a]]); if (got.length < rounds.length) ask(); else done(); }; }); $('[data-a]').focus({ preventScroll: true });
  };
  const done = () => {
    const all = store.get('taste', { claude: 0, codex: 0 }); const now = { claude: 0, codex: 0 }; for (const [, a] of got) { now[a]++; all[a]++; } store.set('taste', all); const next = { ...S.pick }; if (shared.length) for (const [f, a] of got) next[f] = a; else for (const s of code()) next[s.file] = got[0][1]; S.pick = next; face('mix'); fig.burst();
    toast(`${now.claude && now.codex ? `You took ${now.claude} from Claude and ${now.codex} from Codex.` : `It was ${now.claude ? 'Claude' : 'Codex'}.`} So far: Claude ${all.claude}, Codex ${all.codex}.`, 9000); blend();
  };
  ask();
}
$('#clash').onclick = clash; $('#blind').onclick = blind;
function drawStems() {
  const box = $('.stems'); const cs = code(); if (box.dataset.k !== cs.map((s) => s.file).join('|')) {
    box.dataset.k = cs.map((s) => s.file).join('|'); box.innerHTML = cs.map((s, i) => `<button class="stem" data-i="${i}" style="--k:var(--${s.by === 'both' ? 'codex' : s.by})" title="${esc(s.file)}"><span>${esc(nameOf(s.file))}</span><i></i></button>`).join('');
    $$('.stem', box).forEach((b) => { b.onclick = () => { if (S.seek) return; const s = cs[b.dataset.i]; const o = options(s); S.pick = { ...S.pick, [s.file]: o[(o.indexOf(S.pick[s.file]) + 1) % o.length] }; fx('click'); blend(); }; });
  }
  $$('.stem', box).forEach((b) => { const s = cs[b.dataset.i]; const v = S.pick[s.file]; const on = s.by === 'both' ? v === 'codex' : v === s.by; b.classList.toggle('on', on); b.classList.toggle('mid', v === 'both'); b.classList.toggle('l', s.by === 'both' && v === 'claude'); b.setAttribute('aria-label', `${s.file}, ${s.by === 'both' ? `from ${v === 'both' ? 'both' : NAMES[v]}` : `${NAMES[s.by]}’s, ${on ? 'in' : 'out'}`}`); });
}
function origins() { // who wrote each changed line
  const by = {}; for (const l of S.lanes) { let f = ''; for (const r of l.text.split('\n')) { if (r.startsWith('diff --git')) f = r.replace(/^.* b\//, ''); else if (/^[+-](?!\+\+|--)/.test(r)) ((by[f] ??= {})[l.lane] ??= new Set()).add(r); } } return by;
}
function drawCode(text) {
  const by = (S.by ??= origins()); let f = ''; const own = Object.fromEntries(S.stems.map((s) => [s.file, s.by])); const rows = text.split('\n');
  $('.code pre').innerHTML = rows.slice(0, 4000).map((r) => {
    if (/^(index |--- |\+\+\+ |new file|deleted file|similarity)/.test(r)) return ''; if (r.startsWith('diff --git')) { f = r.replace(/^.* b\//, ''); return `<span class="f" data-f="${esc(f)}">${esc(f)}</span>`; } if (r.startsWith('@@')) return '<span class="h"> </span>';
    const c = r[0] === '+' || r[0] === '-'; const a = by[f]?.claude?.has(r); const b = by[f]?.codex?.has(r); return `<span class="${!c ? '' : own[f] === 'claude' ? 'oc' : own[f] === 'codex' ? 'ox' : a && !b ? 'oc' : b && !a ? 'ox' : 'ob'}">${esc(r) || ' '}</span>`;
  }).join('') || '<span>This mix changes nothing.</span>';
}
async function blend({ keepFader, text } = {}) { // after any change: redraw, then test
  const my = ++asked; drawStems(); if (!keepFader) setFader(position(S.pick)); bg.classList.remove('sun'); const ask = !!$('#mixcmd').value.trim(); lamps(ask ? 'wait' : null); clearTimeout(wait); if (!text) speak(ask ? 'Testing this mix.' : 'Add a test command to find out if it holds.', false, mixSay);
  try {
    const t = await api.mixLook(S.pick); if (my !== asked) return; const was = S.shown ?? {}; const moved = code().find((s) => was[s.file] && was[s.file] !== S.pick[s.file] && (s.by === 'both' || S.pick[s.file] === s.by)); S.shown = { ...S.pick }; drawCode(t);
    if (moved) { const h = $$('.code .f').find((x) => x.dataset.f === moved.file); if (h) $('.code pre').scrollTo({ top: h.offsetTop - 6, behavior: calm.matches ? 'auto' : 'smooth' }); } // show what just came in
    if (!ask) return;
    await new Promise((ok) => { wait = setTimeout(ok, S.settle ?? 260); }); if (my !== asked) return; const r = await api.mixCheck(S.pick, $('#mixcmd').value.trim()); if (my === asked) { verdict(r, text); if (r.pass) audit(my); }
  } catch (e) { if (my === asked) { lamps(null); speak(clean(e), true, mixSay); } }
}
function verdict(r, text) {
  lamps(r.suites); const { claude, codex, project } = r.suites; bg.classList.toggle('sun', r.pass); if (r.pass) fig.burst();
  speak(text ?? (r.pass ? (project ? 'This mix passes your tests.' : 'This mix passes every test.') : project === false ? 'This mix fails your tests.' : claude ? 'Passes Claude’s tests, fails Codex’s.' : codex ? 'Passes Codex’s tests, fails Claude’s.' : 'This mix fails.'), false, mixSay); mixSay.title = r.pass ? '' : r.output ?? '';
}
async function audit(my) { // tests say it works, the scanners say whether it opens a hole
  let r; try { r = await api.mixAudit(S.pick); } catch { return; } if (!r || my !== asked || !r.ran.length) return; const n = r.added.length; const was = $('#v-mix .say').getAttribute('aria-label').replace(/ It adds.*| No new security.*/, '');
  if (!n) { speak(`${was} No new security findings.`, false, mixSay); return; } bg.classList.remove('sun'); speak(`${was} It adds ${n} security ${n === 1 ? 'finding' : 'findings'}.`, true, mixSay); S.finds = r.added; mixSay.title = r.added.map((f) => `${f.file}: ${f.title}`).join('\n'); toast(`${esc(r.added[0].title)} <code>${esc(r.added[0].file)}</code>`, 9000);
}
function mixing(e) { if (!S.trying) return; S.pick = e.pick; // one that arrives after the answer must not change it
  drawStems(); setFader(position(S.pick)); lamps(e.suites); speak(`Mix ${e.i} of ${e.of}`, false, mixSay); }
// No mix passes, so the tests contradict each other. Both rule on them without names, one puts it together, and the tests run again.
function courting(e) { const k = e.n === 1 ? 'one point' : `${e.n} points`; fig.want = e.step === 'judge' ? [1, 1, 0] : e.step === 'fix' ? [e.who === 'claude' ? 1 : 0.2, e.who === 'codex' ? 1 : 0.2, 0] : [0.4, 0.4, 0]; speak(e.step === 'judge' ? `They disagree on ${k}. Both are ruling, without names.` : e.step === 'fix' ? `Ruled. ${NAMES[e.who]} is putting it together.` : 'Testing the result.', false, mixSay); }
async function settle(c, forced) {
  let r; try { r = await api.mixSettle(c, forced); } catch (e) { const t = clean(e); if (t !== 'Stopped') toast(`They could not rule on it. ${esc(t)}`, 8000); return false; } if (!r) return false;
  S.court = { ...r, forced: forced ?? {} }; S.pick = r.pick; S.seek = false; S.settle = 0; const n = r.points.length; const k = n === 1 ? 'one point' : `${n} points`; face('mix'); await blend({ text: r.pass ? `They disagreed on ${k}. Settled, and every test passes.` : `They disagreed on ${k}. It is ruled, but a test still fails.` }); return true;
}
function rulings() { // what was decided and why, and a way to overrule it
  const { points, pass, known } = S.court; const n = points.filter((p) => p.keep).length; speak(pass ? `${points.length} ${points.length === 1 ? 'ruling' : 'rulings'}, made without names.` : 'This is how they ruled.', false, mixSay);
  $('.pairs').innerHTML = `${points.map((p, i) => `<section class="vs ruling ${p.judge}"><article><h4>${esc(p.name)}</h4><p><b class="${p.keep ? 'in' : 'out'}">${p.keep ? 'Counts' : 'Dropped'}</b> ${esc(p.why)}</p>${p.code ? `<pre>${esc(p.code)}</pre>` : ''}<button class="key soft" data-flip="${i}">${p.keep ? 'Drop it' : 'Make it count'}</button></article></section>`).join('')}${known ? `<p class="law">${known} earlier ${known === 1 ? 'ruling is' : 'rulings are'} remembered for this project. <button class="key soft" id="forget">Forget them</button></p>` : ''}`;
  $$('[data-flip]').forEach((b) => { b.onclick = async () => { if (S.seek) return; const p = points[b.dataset.flip]; const c = $('#mixcmd').value.trim(); const was = S.court; seeking(true); face('mix'); if (!await settle(c, { ...was.forced, [p.id]: !p.keep })) { S.court = was; blend(); } seeking(false); }; });
  if ($('#forget')) $('#forget').onclick = async () => { await api.mixForget(); S.court.known = 0; rulings(); toast('Forgotten.'); };
}
function seeking(on) { S.seek = on; if (on) { asked++; bg.classList.remove('sun'); } else S.settle = undefined; $('#best').textContent = on ? 'Stop' : 'Best mix'; $('#mixsave').disabled = on; }
async function seek() {
  if (S.seek) { api.mixStop(); return; } const c = $('#mixcmd').value.trim(); if (!c) { $('.cmdline').hidden = false; $('#mixcmd').focus(); toast('Type the command that runs your tests.'); return; }
  seeking(true); face('mix');
  S.court = null;
  try {
    S.trying = true; const r = await api.mixBest(c).finally(() => { S.trying = false; }); S.pick = r.pick; if (!r.pass && r.suites.claude !== undefined && r.suites.codex !== undefined && await settle(c)) return; S.seek = false; S.settle = 0; if (!r.passed) $('.cmdline').hidden = false; const n = `${r.passed} of ${r.tried} mixes ${r.passed === 1 ? 'passes' : 'pass'} every test.`; await blend({ text: r.pass ? `${n} ${r.suites.project !== undefined ? 'Neither of them wrote new ones.' : r.passed === 1 ? 'This one.' : 'This is the smallest.'}` : 'No mix passes every test. This one comes closest.' });
  } catch (e) { S.seek = false; toast(esc(clean(e))); blend(); } finally { seeking(false); }
}
function openMix() {
  const c = $('#mixcmd'); c.value = cmd.value || (api.web ? 'npm test' : ''); $('.cmdline').hidden = !!c.value.trim(); S.by = null; S.shown = null; S.pick ??= defaults(S.stems, 0); $('#mixsave').hidden = !!api.web || demo(); $('#mixtoss').textContent = demo() ? 'Start over' : 'Discard'; face('mix');
  if (c.value.trim() && !S.sought) { S.sought = true; drawStems(); setFader(position(S.pick)); api.mixLook(S.pick).then(drawCode).catch(() => {}); seek(); } else blend();
}
function closeMix() { asked++; if (S.seek) api.mixStop(); bg.classList.remove('sun'); }
{ // the fader itself
  const at = (e) => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  const to = (x) => { setFader(x); const p = defaults(S.stems, x); if (JSON.stringify(code().map((s) => p[s.file])) !== JSON.stringify(code().map((s) => S.pick[s.file]))) { S.pick = p; fx('click'); blend({ keepFader: true }); } };
  track.onpointerdown = (e) => { if (S.seek) return; track.setPointerCapture(e.pointerId); track.classList.add('held'); to(at(e)); }; track.onpointermove = (e) => { if (track.classList.contains('held')) to(at(e)); };
  track.onpointerup = track.onpointercancel = () => { track.classList.remove('held'); }; track.onkeydown = (e) => { const d = { ArrowRight: 0.125, ArrowUp: 0.125, ArrowLeft: -0.125, ArrowDown: -0.125 }[e.key]; if (d && !S.seek) { e.preventDefault(); to(Math.max(0, Math.min(1, S.x + d))); } };
}
$('#best').onclick = seek; $('#mixcmd').oninput = () => keepCmd($('#mixcmd').value, $('#mixcmd')); $('#mixcmd').onkeydown = (e) => { if (e.key === 'Enter') blend(); };
$('#mixsave').onclick = async () => { const b = $('#mixsave'); b.disabled = true; try { const at = await api.mixSave(S.pick); go('rack'); reset(); refresh(); fx('plug'); fig.burst(); toast(`Saved to your folder, on ${esc(at)}.`, 8000); } catch (e) { if (/safe on/.test(clean(e))) { go('rack'); reset(); refresh(); } toast(esc(clean(e)), 12000); } b.disabled = false; };
$('#mixtoss').onclick = async () => { if (!demo()) await api.discard(); go('rack'); reset(); refresh(); if (!demo()) toast('Discarded'); };

// ---------- terminals ----------
const terms = new Map(); let z = 1; const field = $('.field');
const duoEl = $('.pair'); const pairEl = duoEl; const talk = $('.talk'); const askBox = $('#ask textarea'); S.duo = { links: [], busy: null, now: null };
// The shared terminal: one line to write on, both of them in one log
function line(cls, html) { const d = document.createElement('div'); d.className = `ln ${cls} in-up`; d.innerHTML = html; const low = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 90; if (S.duo.now && cls !== 'live') talk.insertBefore(d, S.duo.now); else talk.append(d); if (low || cls === 'you') talk.scrollTop = talk.scrollHeight; return d; }
const rich = (t) => esc(t.trim()).split(/```[^\n]*\n?/).map((x, i) => (i % 2 ? `<pre>${x.replace(/\n$/, '')}</pre>` : x.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/`([^`\n]+)`/g, '<code>$1</code>'))).join('');
function working(who, what) { if (!who) { S.duo.now?.remove(); S.duo.now = null; } else { S.duo.now ??= line('live', ''); S.duo.now.className = `ln live ${who}`; S.duo.now.innerHTML = `<b>${NAMES[who] ?? ''}</b><span>${esc(what)}</span>`; talk.scrollTop = talk.scrollHeight; } S.duo.busy = who; for (const a of ['claude', 'codex']) $(`.pair [data-acc=${a}]`).classList.toggle('on', who === a); band(); }
// Who is in charge: one decides and checks while the other works, or both side by side
const LEADS = ['claude', 'codex', '']; S.lead = store.get('chief', 'claude'); if (!LEADS.includes(S.lead)) S.lead = 'claude';
const ways2 = () => (S.lead ? `Say what you want: ${NAMES[S.lead]} decides, splits the work and checks it, and ${NAMES[other(S.lead)]} does it.` : 'Write once: Claude goes first, Codex sees what it did and carries on.');
const ways3 = () => (S.place === 'copy' ? 'They work in a copy, and nothing reaches your folder until you save it.' : 'They work in your folder, and you can undo what they do.');
function leads() { $('#lead').textContent = S.lead ? `${NAMES[S.lead]} leads` : 'Side by side'; $('#lead').title = ways2(); askBox.placeholder = S.lead ? `Tell ${NAMES[S.lead]} what you need` : 'Write to both'; askBox.title = 'You can drop or paste pictures and files here'; $$('.pair .who1').forEach((b) => b.classList.toggle('chief', b.dataset.acc === S.lead)); if ($('.hi', talk) && !S.fresh) hello(); }
$('#lead').onclick = () => { if (S.duo.going) { toast('Wait until they finish.'); return; } S.lead = LEADS[(LEADS.indexOf(S.lead) + 1) % LEADS.length]; store.set('chief', S.lead); fx('click'); leads(); if (!$('.hi', talk)) toast(ways2()); askBox.focus(); };
$('#undo').onclick = async () => { const b = $('#undo'); b.disabled = true; try { const r = await api.duoUndo(); b.hidden = !r.left; line('ok', 'Undone. Your folder is as it was before that message.'); } catch (e) { line('bad', esc(clean(e))); } b.disabled = false; };
function plan1(e) { // the tasks, as the one in charge wrote them down
  if (!e.again || !S.duo.plan) { const d = line(e.agent, `<b>${NAMES[e.agent]}</b><div>${rich(e.text || 'This is how it will be done.')}<ol class="todo"></ol></div>`); S.duo.plan = $('.todo', d); }
  const was = $$('li', S.duo.plan); S.duo.plan.replaceChildren(...e.tasks.map((t, i) => { const li = was[i] ?? document.createElement('li'); if (!was[i] || !li.classList.contains('done')) li.innerHTML = `<i></i><span>${esc(t)}</span><small></small>`; return li; })); talk.scrollTop = talk.scrollHeight;
}
function task1(e) {
  const li = S.duo.plan && $$('li', S.duo.plan)[e.i]; if (!li) return; li.className = e.state === 'again' || e.state === 'taken' ? 'going' : e.state; const s = $('small', li);
  if (e.state === 'again') { s.textContent = 'sent back'; $('p', li)?.remove(); li.insertAdjacentHTML('beforeend', `<p>${esc(e.text.split('\n').filter(Boolean).slice(0, 2).join(' ').slice(0, 220))}</p>`); } else if (e.state === 'taken') s.textContent = `${NAMES[S.lead] || 'The boss'} takes over`;
  else if (e.state === 'done') { $('p', li)?.remove(); s.innerHTML = `${e.by && e.by !== other(S.lead) ? `by ${NAMES[e.by]} ` : ''}<u class="in">+${e.add}</u> <u>-${e.del}</u>${e.pass === false ? ' tests fail' : ''}`; fx('plug'); }
}
function hello() {
  pairs();
  if (S.fresh) { // a folder with no history: one press and it has a starting point
    talk.innerHTML = ''; const r = line('hi', `${esc(S.fresh)} has no history yet. It needs a starting point, so you can always go back. Your files stay where they are.<br><button class="key">Start it here</button> <button class="key soft">Not now</button>`); const [yes, no] = $$('button', r); no.onclick = () => { S.fresh = null; hello(); };
    yes.onclick = async () => { yes.disabled = no.disabled = true; try { const p = await api.beginProject(); S.fresh = null; reset(); setProject(p); move(); hello(); offer(); fx('plug'); if (p.heavy.length) toast(`Too big for the history, so they will not see it: ${esc(p.heavy.slice(0, 3).join(', '))}${p.heavy.length > 3 ? ' and more' : ''}.`, 9000); askBox.focus({ preventScroll: true }); } catch (e) { toast(esc(clean(e)), 9000); yes.disabled = no.disabled = false; } }; return;
  }
  if (talk.childElementCount && !$('.hi', talk)) return; talk.innerHTML = ''; const gone = ['claude', 'codex'].filter((a) => S.agents && !S.agents[a].found && !api.web);
  line('hi', api.web || S.project ? `Both are here${S.project ? `, in ${esc(nameOf(S.project.root))}` : ''}. ${ways2()} ${ways3()} Start with @claude or @codex to talk to one. Drop a CLAUDE.md or an AGENTS.md and they build what it says.` : 'Choose the project they will work on.<br><button class="key" id="where">Open a folder</button>'); for (const g of gone) { const r = line('hi bad', `${NAMES[g]} is not installed on this computer.<br><button class="key">Install it</button><span class="step"></span>`); $('button', r).onclick = (e) => fetchAgent(g, r, e.currentTarget); }
  const w = $('#where'); if (w) w.onclick = () => $('#pick').click(); ready();
}
// Accounts: pick any Claude or Codex login of this computer, or add one
leads();
function names1() { for (const a of ['claude', 'codex']) { const p = S.acc?.[a]; const on = p?.list.find((x) => x.id === p.on); const m = S.brain?.[a] ?? ''; $(`[data-acc=${a}] small`).textContent = [on && (p.list.length > 1 || on.id !== 'default') ? on.name : '', m].filter(Boolean).join(', '); $(`[data-mod=${a}] h3 small`).textContent = m; } }
const noMenu = () => $('.accs')?.remove();
async function menu(agent) {
  const was = $('.accs')?.dataset.a; noMenu(); if (was === agent) return; S.acc = await api.accList(); names1(); const { on, list } = S.acc[agent]; const m = document.createElement('div'); m.className = `accs ${agent}`; m.dataset.a = agent;
  m.innerHTML = `<h4>Model</h4><div class="brains"><button data-m="" aria-pressed="${!S.brain[agent]}"><b>Default</b><span>the one ${NAMES[agent]} uses by itself</span></button></div><form class="own"><input type="text" aria-label="Name of another model" placeholder="Another: write its name" maxlength="80" spellcheck="false"></form><h4>Account</h4>${list.map((x) => `<button data-id="${esc(x.id)}" aria-pressed="${x.id === on}"><b>${esc(x.name)}</b><span>${esc(x.user || (x.id === 'default' ? `the one you get by typing ${agent}` : x.id))}</span></button>`).join('')}<form class="new"><input type="text" aria-label="Name of the new account" placeholder="Add another: write a name" maxlength="20" spellcheck="false"></form>`; pairEl.append(m); const at = $(`[data-acc=${agent}]`); m.style.left = `${Math.min(at.offsetLeft, pairEl.clientWidth - m.offsetWidth - 10)}px`; m.style.top = `${at.offsetTop + at.offsetHeight + 8}px`;
  const set = async (f) => { try { S.acc = await f(); names1(); noMenu(); const n = S.acc[agent]; line('ok', `${NAMES[agent]} now uses ${esc(n.list.find((x) => x.id === n.on)?.name ?? 'the new account')}.`); return true; } catch (e) { toast(esc(clean(e))); return false; } };
  $$('[data-id]', m).forEach((b) => { b.onclick = () => { if (b.dataset.id === on) noMenu(); else set(() => api.accPick(agent, b.dataset.id)); }; });
  const use = async (id) => { if ((S.brain[agent] ?? '') === id) { noMenu(); return; } try { S.brain = await api.modelPick(agent, id || null); names1(); noMenu(); fx('click'); if (talk.childElementCount && !$('.hi', talk)) line('ok', `${NAMES[agent]} now uses ${id ? esc(id) : 'its own default model'}.`); else toast(`${NAMES[agent]} now uses ${id ? esc(id) : 'its own default model'}.`); } catch (e) { toast(esc(clean(e))); } };
  const box = $('.brains', m); const wire = () => $$('[data-m]', box).forEach((b) => { b.onclick = () => use(b.dataset.m); }); wire(); $('.own', m).onsubmit = (e) => { e.preventDefault(); const n = $('.own input', m).value.trim(); if (n) use(n); };
  api.modelList(agent).then((all) => { if (!m.isConnected) return; const now = S.brain[agent]; const more = now && !all.some((x) => x.id === now) ? [{ id: now, name: now, about: '' }, ...all] : all; box.insertAdjacentHTML('beforeend', more.map((x) => `<button data-m="${esc(x.id)}" aria-pressed="${x.id === now}"><b>${esc(x.name)}</b><span>${esc(x.about)}</span></button>`).join('')); wire(); $('[aria-pressed=true]', box)?.scrollIntoView({ block: 'nearest' }); }).catch(() => {});
  $('.new', m).onsubmit = async (e) => { e.preventDefault(); const n = $('.new input', m).value.trim(); if (n && await set(() => api.accAdd(agent, n))) { $$('.hi', talk).forEach((x) => x.remove()); line('ok', `Sign in to ${esc(n)} in the window that just opened. You only do it once.`); openTerm(agent); } };
}
$$('[data-acc]').forEach((b) => { b.onclick = () => menu(b.dataset.acc); }); addEventListener('pointerdown', (e) => { if (!e.target.closest('.accs,[data-acc]')) noMenu(); }); addEventListener('keydown', (e) => { if (e.key === 'Escape') noMenu(); });
async function fetchAgent(g, row, b) { // one click: install the program, then open it once so it can ask for the login
  b.disabled = true; b.textContent = 'Installing'; S.duo.linking = { id: g, row }; try { S.agents = await api.agentGet(g); S.duo.linking = null; if (!S.agents[g].found) throw new Error('It was installed, but this app cannot find it yet. Open the app again.'); row.className = 'ln ok'; row.innerHTML = `${NAMES[g]} is installed. Sign in once in the window that just opened.`; openTerm(g); } catch (e) { S.duo.linking = null; b.disabled = false; b.textContent = 'Try again'; $('.step', row).textContent = clean(e); }
}
const grow = () => { askBox.style.height = 'auto'; askBox.style.height = `${Math.min(150, askBox.scrollHeight)}px`; };
askBox.oninput = grow; askBox.onkeydown = (e) => { if (e.key === 'Escape' && S.duo.going) { e.preventDefault(); api.duoStop(); } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#ask').requestSubmit(); } };
const sending = (on) => { $('#go').hidden = !on; };
// Pictures and files: drop them or paste them, see them, and they go with the next message
const tray = $('.tray'); S.duo.files = [];
const lay = (x) => { const b = chip(x, () => { S.duo.files = S.duo.files.filter((y) => y !== x); b.remove(); tray.hidden = !S.duo.files.length; askBox.focus(); offer(); }); tray.append(b); tray.hidden = false; tray.scrollLeft = 1e6; };
async function attach(files) { for (const f of files) { if (S.duo.files.length >= 10) { toast('Ten files at a time.'); break; } try { const x = await read(f, api); S.duo.files.push(x); lay(x); fx('plug'); } catch (e) { toast(esc(clean(e))); } } askBox.focus(); offer(); }
async function hand(T, files) { // a terminal of its own: the path is typed for you, and the picture stays in sight
  for (const f of files) try { const x = await read(f, api); const b = chip(x, () => { T.files = T.files.filter((y) => y !== x); b.remove(); bar.hidden = !bar.childElementCount; T.t.focus(); }); const bar = $('.tray', T.el); b.classList.add('next'); bar.append(b); bar.hidden = false; bar.scrollLeft = 1e6; x.el = b; x.old = numbers(T.t); T.files.push(x); T.t.paste(`${forShell(x.path, S.platform === 'win32')} `); fx('plug'); if (x.url) await new Promise((ok) => { x.ok = ok; setTimeout(ok, 1500); }); } catch (e) { toast(esc(clean(e))); }
  T.t.focus();
}
catchDrops({ where: (t) => (S.view !== 'terms' ? null : t.closest?.('.term') ?? (duoEl.hidden ? [...terms.values()].at(-1)?.el ?? null : pairEl)), give: (el, files) => { const T = [...terms.values()].find((x) => x.el === el); if (T) hand(T, files); else attach(files); } });
$('#ask').onsubmit = async (e) => {
  e.preventDefault(); if (S.duo.going) { if (e.submitter) api.duoStop(); return; } const text = askBox.value.trim(); const files = S.duo.files; if (!text && !files.length) return; if (!api.web && !S.project) { $('#pick').click(); return; }
  if (S.later?.busy()) { toast('They are building a project here. Stop it first, or open Claude or Codex alone.', 6000); return; } if (!text && $('.ln.which', talk)) { $('.ln.which .key', talk).focus(); return; } askBox.value = ''; grow(); await tell(text, files, { lead: S.lead });
};
const empty = () => { S.duo.files = []; tray.innerHTML = ''; tray.hidden = true; };
async function tell(text, files, { lead, shows = text }) {
  $$('.hi,.which', talk).forEach((x) => x.remove()); const said = line('you', esc(shows)); if (files.length) { const p = document.createElement('div'); p.className = 'shots'; p.append(...files.map((x) => chip(x))); said.append(p); talk.scrollTop = talk.scrollHeight; } empty(); S.duo.going = true; sending(true); fx('click'); try { S.duo.plan = null; await api.duoSend(text, files.map((x) => x.id), { lead, cmd: cmd.value }); } catch (err) { if (!/Nobody could/.test(clean(err))) line('bad', esc(clean(err))); } S.duo.going = false; working(null); sending(false);
}
// A file such as CLAUDE.md, dropped without a word, can be two things: a project from nothing, which gets the bar, or something for the one that is open
const SPEC = /\.(md|markdown|mdx)$/i; const ADD = 'Add to this project what the attached file describes. Look first at what is already there, keep what works, and change only what this needs. Answer in the language of the file.';
async function offer() {
  const files = S.duo.files; const key = () => S.duo.files.map((x) => x.id).join(); const was = key(); const drop = () => { const r = $('.ln.which', talk); if (r) { r.remove(); if (!talk.childElementCount) hello(); } };
  if (!files.length || files.length > 3 || !files.every((x) => SPEC.test(x.name)) || askBox.value.trim() || S.duo.going || S.later?.busy()) { drop(); return; }
  const at = await api.qWhere(files.map((x) => x.id)).catch(() => null); if (key() !== was || askBox.value.trim()) return; drop(); if (!at?.name) return; $$('.hi', talk).forEach((x) => x.remove());
  const here = S.project ? nameOf(S.project.root) : api.web ? 'this project' : ''; const add = here ? `<button class="key${at.bare ? ' soft' : ''}" data-add>Add it to ${esc(here)}</button>` : ''; const all = `<button class="key${at.bare || !add ? '' : ' soft'}" data-new>New project${at.name === here ? '' : `, in ${esc(at.name)}`}</button>`;
  const r = line('which', `Is it a new project${add ? `, or something to add to ${esc(here)}` : ''}?<small>New: they build all of it, part by part, and a bar shows how much is done.${add ? ' Add: they work on what is there, and you can undo it.' : ''} To only have it read, write a message.</small>${at.bare || !add ? all + add : add + all}`); talk.scrollTop = talk.scrollHeight;
  $('[data-new]', r).onclick = async () => { if (S.later.unsaved()) { toast('There is a project here you have not saved. Save it or discard it first.', 6000); return; } const ok = await later.open(files.map((x) => x.id)); if (ok) { empty(); drop(); askBox.focus({ preventScroll: true }); } };
  const b = $('[data-add]', r); if (b) b.onclick = () => tell(ADD, files, { lead: S.lead || 'claude', shows: `Add this to ${here}` });
}
// The folder has nothing but its CLAUDE.md: they can start with that one
async function ready() {
  $('.ln.begin', talk)?.remove(); const q = S.q; if (!q || q.plan || !q.own?.length || S.fresh || !$('.hi', talk)) return; const at = await api.qWhere([]).catch(() => null); if (!at?.bare || S.q !== q || !$('.hi', talk) || $('.ln.begin', talk)) return;
  const r = line('hi begin', `This folder has a plan and nothing built yet.<br>${q.own.map((f) => `<button class="key">Build ${esc(f.split('/').pop())}</button>`).join(' ')}`); $$('button', r).forEach((b, i) => { b.onclick = async () => { if (await later.open(q.own[i])) r.remove(); }; });
}
api.onDuo((e) => {
  if (e.type === 'plan') { working(null); plan1(e); } else if (e.type === 'task') task1(e); else if (e.type === 'finish') { /* what it did comes in its own message */ }
  else if (e.type === 'begin') working(e.agent, { decides: 'Deciding how to do it', checks: 'Checking the work', tests: 'Running your tests' }[e.verb] ?? 'Reading'); else if (e.type === 'agent') { fig.stir(0.12); if (e.kind === 'tool') working(e.agent, `${{ edit: 'Editing', run: 'Running', read: 'Reading', search: 'Searching' }[e.tool] ?? 'Using'} ${e.target}`); else if (e.kind === 'text') working(e.agent, e.text.replace(/\s+/g, ' ').slice(0, 140)); }
  else if (e.type === 'turn') { working(null); line(e.agent, `<b>${NAMES[e.agent]}</b><div>${rich(e.text || 'Done.')}${e.files.length ? `<p class="did">${e.files.slice(0, 6).map((f) => esc(f.file)).join(', ')}${e.files.length > 6 ? ` and ${e.files.length - 6} more` : ''} <i>+${e.add}</i> <u>-${e.del}</u></p>` : ''}</div>`); fx('plug'); }
  else if (e.type === 'trouble') { working(null); if (e.out) signedOut(e.agent); else line('bad', esc(e.text)); } else if (e.type === 'note') line('ok', esc(e.text));
  else if (e.type === 'idle') { working(null); if (e.stopped) line('ok', 'Stopped. What they finished is saved.'); $('.branch').textContent = e.branch ?? ''; $('#merge').hidden = !e.branch; $('#undo').hidden = !e.undo; }
});
async function signedOut(agent) { // sign in, or use another of your accounts, and the same message goes again
  const { on, list } = await api.accList().then((x) => (S.acc = x)[agent]); const me = list.find((x) => x.id === on); const others = list.filter((x) => x.id !== on).slice(0, 3);
  const r = line('bad out', `${NAMES[agent]}${list.length > 1 ? `, ${esc(me?.name ?? 'main')},` : ''} is not signed in on this computer.<br><button class="key" data-in>Sign in</button>${others.map((x) => `<button class="key" data-use="${esc(x.id)}">Use ${esc(x.name)}</button>`).join('')}`);
  const retry = async () => { r.remove(); S.duo.going = true; sending(true); try { await api.duoAgain(agent); } catch (e) { if (!/Nobody could/.test(clean(e))) line('bad', esc(clean(e))); } S.duo.going = false; working(null); sending(false); };
  $('[data-in]', r).onclick = (e) => { openTerm(agent); e.currentTarget.textContent = 'Signed in, ask again'; e.currentTarget.onclick = () => !S.duo.going && retry(); };
  $$('[data-use]', r).forEach((b) => { b.onclick = async () => { if (S.duo.going) return; try { S.acc = await api.accPick(agent, b.dataset.use); names1(); retry(); } catch (e) { toast(esc(clean(e))); } }; });
}
$('#merge').onclick = async () => { try { const b = await api.duoMerge(); $('#merge').hidden = true; $('.branch').textContent = ''; line('ok', `Saved to your folder, on ${esc(b)}.`); } catch (e) { line('bad', esc(clean(e))); } };
const inside = (id) => SHELF.find((x) => x.id === id)?.get?.skills; // its skills are files of the project, so there is nothing to unlink
function chips() {
  locks(); $$('.links').forEach((box) => { box.innerHTML = S.duo.links.map((l) => `<i>${esc(l.name)}${inside(l.id) ? '' : `<button data-off="${esc(l.id)}" aria-label="Unlink ${esc(l.name)}" title="Unlink it">×</button>`}</i>`).join(''); $$('[data-off]', box).forEach((b) => { b.onclick = () => unlink(b.dataset.off); }); });
}
const keepLinks = () => S.project && store.set(`links:${S.project.root}`, JSON.stringify(S.duo.links.filter((l) => !inside(l.id)).map((l) => l.id)));
async function unlink(id) { try { await api.duoUnlink(id); S.duo.links = S.duo.links.filter((l) => l.id !== id); chips(); keepLinks(); fx('click'); } catch (e) { toast(esc(clean(e))); } }
async function link(t, again) { // a project from the list, known to both from here on
  const id = t.id ?? t.repo; if (S.duo.links.some((l) => l.id === id)) return; if (S.duo.linking || S.duo.going) { toast('Wait until they finish.'); return; } if (!api.web && !S.project) { toast('Open a folder first.'); return; }
  $$('.hi', talk).forEach((x) => x.remove()); S.duo.linking = { id, row: again ? null : line('ok', `Linking ${esc(t.name)}<span class="step"></span>`) }; const row = S.duo.linking.row;
  try { await api.duoLink(id, !!again); S.duo.links.push({ id, name: t.name }); chips(); if (row) { row.innerHTML = `${esc(t.name)} is linked. Claude and Codex know it from your next message on.`; askBox.focus(); if (duoEl.hidden) toast(`${esc(t.name)} is linked. Name it in any window and they read about it.`, 6000); } fx('plug'); learnTools(); if (!again && !t.get?.skills) keepLinks(); } catch (e) { if (row) { row.className = 'ln bad'; row.innerHTML = `${esc(t.name)} was not linked. ${esc(clean(e))}`; if (duoEl.hidden) toast(row.innerHTML, 6000); } }
  S.duo.linking = null; hello();
}
api.onInstall((e) => { const s = S.duo.linking?.id === e.id && S.duo.linking.row && $('.step', S.duo.linking.row); if (s) s.textContent = e.line; });
async function again() { let l = []; try { l = JSON.parse(store.get(`links:${S.project.root}`, '[]')); } catch { /* none */ } for (const id of l) { await link(SHELF.find((x) => x.id === id) ?? { repo: id, name: id.split('/')[1] ?? id }, true); } }

const INK = { // each one writes in its own colour
  claude: { foreground: '#19ff5f', white: '#19ff5f', brightWhite: '#9dffb6', brightBlack: '#12b545', green: '#19ff5f', brightGreen: '#8bff9f', yellow: '#ffe27a', cursor: '#19ff5f', selectionBackground: '#0e7a31' },
  codex: { foreground: '#ffd21f', white: '#ffd21f', brightWhite: '#fff0a0', brightBlack: '#b8930f', green: '#8bff9f', brightGreen: '#b9ffc5', yellow: '#ffd21f', cursor: '#ffd21f', selectionBackground: '#6b5200' },
};
// Any window moves by its header and grows by its corner. Where you put it is where it stays, until Tidy
function movable(el, t) {
  const hold = (h, f) => { h.onpointerdown = (e) => { if (e.button || e.target.closest('button,input,textarea')) return; e.preventDefault(); h.setPointerCapture(e.pointerId); el.style.zIndex = ++z; const o = [e.clientX, e.clientY, el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]; h.onpointermove = (m) => { const [x, y] = [m.clientX - o[0], m.clientY - o[1]]; if (!el.dataset.free && Math.hypot(x, y) < 4) return; if (!el.dataset.free && h.tagName === 'HEADER' && o[4] > field.clientWidth * 0.8) { const w = Math.round(field.clientWidth * 0.62); o[2] = Math.round(o[0] - (o[0] - o[2]) * (w / o[4])); o[4] = w; el.style.width = `${w}px`; el.style.height = `${Math.max(200, Math.round(o[5] * 0.8))}px`; } el.dataset.free = '1'; el.classList.remove('glide'); $('#tidy').hidden = false; f(x, y, o); hang(el); }; h.onpointerup = h.onpointercancel = () => { h.onpointermove = null; (t ?? askBox).focus(); }; }; };
  hold($('header', el), (x, y, o) => { el.style.left = `${Math.max(90 - o[4], Math.min(field.clientWidth - 90, o[2] + x))}px`; el.style.top = `${Math.max(0, Math.min(field.clientHeight - 44, o[3] + y))}px`; });
  hold($('.grip', el), (x, y, o) => { el.style.width = `${Math.max(260, o[4] + x)}px`; el.style.height = `${Math.max(150, o[5] + y)}px`; });
}
// The window says which account it is: claude, claude-b, codex-work. A conversation that came back keeps its title next to it
function named(T, name, title) { T.name = name; const s = $('header > span', T.el); s.textContent = name || T.title; if (name && title) { const m = document.createElement('small'); m.textContent = title; s.append(m); } }
async function openTerm(kind, resume, extra = {}) {
  if (!api.web && !S.project && !resume && !['tool', 'claude', 'codex', 'pod', 'unlock'].includes(kind)) { toast('Open a folder first.'); return; }
  const t = new Terminal({ fontFamily: 'JBMono, Menlo, monospace', fontSize: 13, fontWeight: 400, lineHeight: 1.25, allowTransparency: true, cursorBlink: true, theme: { ...INK[kind === 'codex' ? 'codex' : 'claude'], background: '#00000000', cyan: '#5ec8ff', blue: '#7aa2ff', red: '#ff5a4d', cursorAccent: '#000000' } });
  const fit = new FitAddon(); t.loadAddon(fit); const el = document.createElement('section'); el.className = `term glass in-up${kind === 'codex' ? ' by-codex' : ''}`;
  el.innerHTML = `<header><span>${esc(resume?.title || (NAMES[kind] ?? (kind === 'pod' ? extra.pod : kind === 'unlock' ? 'Key for your machine' : kind === 'shell' ? 'Shell' : kind === 'tool' ? SHELF.find((t) => t.id === extra.tool).name : 'Shannon')))}</span>${['claude', 'codex'].includes(kind) ? `<button class="at" title="Bring it to the folder on screen"></button>${resume ? '' : '<span class="links"></span>'}` : ''}<button class="x" aria-label="Close terminal">×</button></header><div class="screen"></div><div class="tray" hidden></div><i class="grip"></i>`; field.append(el);
  const k = terms.size; const W = Math.min(640, field.clientWidth - 24); Object.assign(el.style, { left: `${Math.max(12, Math.min(30 + k * 54, field.clientWidth - W - 12))}px`, top: `${8 + k * 46}px`, width: `${W}px`, height: `${Math.max(200, Math.min(410, field.clientHeight - 130 - k * 20))}px`, zIndex: ++z });
  glass(el); t.open($('.screen', el)); fit.fit(); let id;
  let who = ''; try { const o = await api.termOpen({ kind, cols: t.cols, rows: t.rows, resume: resume?.id, ...extra }); id = o?.id ?? o; who = o?.name ?? ''; } catch (e) { el.remove(); toast(esc(clean(e))); return; }
  if (!id) { el.remove(); t.dispose(); tidy(); return; } // left where it was
  const T = { t, fit, el, kind, files: [], title: $('header > span', el).textContent, name: '' }; if (who) named(T, who, resume?.title); terms.set(id, T); shown(T); chips(); t.onData((d) => { api.termWrite(id, d); if (d === '\r') $$('.chip.next', el).forEach((c) => c.classList.remove('next')); }); // big while you write about it, small once it is sent
  t.onResize(({ cols, rows }) => api.termResize(id, cols, rows)); new ResizeObserver(() => el.offsetWidth && fit.fit()).observe($('.screen', el)); t.focus(); fx('click'); tidy(); band();
  const at = $('.at', el); if (at) at.onclick = () => bring(id);
  $('.x', el).onclick = () => { api.termClose(id); t.dispose(); el.remove(); terms.delete(id); tidy(); band(); }; el.addEventListener('pointerdown', () => { el.style.zIndex = ++z; });
  movable(el, t);
}
// The shared terminal can be put away, to use one of them alone. It comes back by itself only when there is something to settle in it
S.apart = store.get('apart', '') === 'yes'; S.peek = false;
function pairs() {
  const need = S.peek || S.fresh || S.later?.holds() || (!api.web && !S.project) || (S.agents && !api.web && !S.agents.claude.found); duoEl.hidden = !!S.apart && !need; $('#both').hidden = !duoEl.hidden;
}
const alone = () => { if (duoEl.hidden && !terms.size && S.view === 'terms' && !S.back) openTerm('claude'); };
$('#apart').onclick = () => { if (S.duo.going || S.duo.linking) { toast('Wait until they finish.'); return; } if (S.later?.busy()) { toast('They are building a project here. Stop it first.'); return; } S.later?.hide(); S.peek = false; S.apart = true; store.set('apart', 'yes'); fx('click'); pairs(); alone(); tidy(); [...terms.values()].at(-1)?.t.focus(); };
$('#both').onclick = () => { S.apart = false; store.set('apart', ''); fx('click'); pairs(); replay(duoEl, 'in-up'); hello(); tidy(); askBox.focus({ preventScroll: true }); };
addEventListener('focus', () => { if (S.view === 'terms') strays(); });
// A conversation that Claude Code took to the background is outside this app: one button brings it back
async function strays() {
  const b = $('#fetch'); const l = await api.termOutside().catch(() => []); const x = l[0]; b.hidden = !x; if (!x) return; b.textContent = `Bring back ${x.name ? `“${x.name.length > 34 ? `${x.name.slice(0, 33)}…` : x.name}”` : 'your conversation'}`; b.title = 'It is running outside sadnji';
  b.onclick = async () => { b.disabled = true; S.back = true; try { await openTerm('claude', { id: x.id, title: x.name }); } finally { S.back = false; b.disabled = false; alone(); strays(); } };
}
$$('[data-term]').forEach((b) => { b.onclick = () => openTerm(b.dataset.term); });
function tidy(all) {
  const seen = [duoEl, ...[...terms.values()].map((x) => x.el)].filter((x) => !x.hidden);
  if (all === true) seen.forEach((x) => { delete x.dataset.free; }); else if (seen.some((x) => x.dataset.free)) { // you arranged them: only what is new or out of reach is placed
    $('#tidy').hidden = false; seen.forEach((x, n) => {
      const W1 = field.clientWidth; const H1 = field.clientHeight; if (!x.dataset.free && !x.dataset.set) { x.dataset.set = '1'; Object.assign(x.style, { left: `${30 + (n % 5) * 34}px`, top: `${4 + (n % 5) * 30}px`, width: `${Math.round(Math.min(W1 - 60, Math.max(420, W1 * 0.55)))}px`, height: `${Math.round(Math.max(230, H1 * 0.7))}px`, zIndex: ++z }); }
      x.style.left = `${Math.max(90 - x.offsetWidth, Math.min(W1 - 90, x.offsetLeft))}px`; x.style.top = `${Math.max(0, Math.min(H1 - 44, x.offsetTop))}px`; hang(x);
    }); return;
  }
  const a = [{ el: duoEl }, ...terms.values()].filter((x) => !x.el.hidden); $('#tidy').hidden = !terms.size; const W = field.clientWidth; const c = W < 700 ? 1 : Math.ceil(Math.sqrt(a.length)); const r = Math.max(1, Math.ceil(a.length / c)); const w = (W - 60 - (c - 1) * 16) / c; const h = Math.max(a.length > 1 ? 230 : 0, (field.clientHeight - 12 - (r - 1) * 16) / r);
  a.forEach(({ el }, i) => { el.dataset.set = '1'; el.classList.add('glide'); Object.assign(el.style, { left: `${30 + (i % c) * (w + 16)}px`, top: `${4 + Math.floor(i / c) * (h + 16)}px`, width: `${w}px`, height: `${h}px` }); setTimeout(() => { el.classList.remove('glide'); hang(el); }, 700); });
}
$('#tidy').onclick = () => tidy(true); $('#tidy').title = 'Puts the windows back in order'; movable(duoEl);
function band() { const n = { claude: 0, codex: 0, shell: 0, shannon: 0, tool: 0 }; for (const t of terms.values()) n[(t.as ?? t.kind).split('-')[0]]++; fig.want = [S.duo.busy === 'claude' ? 1 : n.claude ? 0.5 : 0.15, S.duo.busy === 'codex' ? 1 : n.codex ? 0.5 : 0.15, 0]; const [a, b] = $$('.band span'); a.textContent = [...new Set([...terms.values()].map((t) => t.name || (t.kind === 'tool' ? t.title.toLowerCase() : t.kind.split('-')[0])))].join('  ') || (S.duo.busy ? `${S.duo.busy} working` : 'ready'); b.textContent = `wind ${Math.round(Math.min(1, fig.wind ?? 0) * 100)}%`; }
setInterval(() => S.view === 'terms' && band(), 400);
api.onTerm((e) => { if (e.data && terms.has(e.id)) terms.get(e.id).heard = Date.now(); if (e.data) fig.stir(Math.min(0.3, 0.03 + e.data.length / 3000)); const T = terms.get(e.id); if (!T) { if (e.data) setTimeout(() => terms.get(e.id)?.t.write(e.data), 80); } else if (e.exit) { T.t.write('\r\n\x1b[90mClosed\x1b[0m'); T.el.classList.add('off'); } else T.t.write(e.data); });

// ---------- dashboard ----------
// What is going on in your project, and the best of GitHub one click away from it.
const dashSay = $('#v-dash .say'); const kilo = (n) => (n < 1e5 ? `${(n / 1e3).toFixed(1).replace('.0', '')}k` : num(n));
const fresh = (t) => { const h = S.hub?.info[t.repo]; return h ? { ...t, stars: h.stars, week: h.week ?? t.week, license: h.license || t.license, archived: h.archived } : t; };
function tops(list, picked) { // one ranking, best first. When the numbers change, rows travel to their new place
  const hub = $('.hub'); const was = new Map($$('[data-repo]', hub).map((r) => [r.dataset.repo, r.offsetTop])); S.tops = list; 
  hub.innerHTML = list.map((t, i) => `<li data-repo="${esc(t.repo)}"><button data-top="${i}"><i class="rank">${i + 1}</i><span class="who"><b>${esc(t.name)}</b><span>${esc(t.does)}</span></span><em>${kilo(t.stars)}</em><em class="up">${t.week > 0 ? `+${t.week < 1e3 ? t.week : kilo(t.week)}` : ''}</em></button></li>`).join('') || '<li class="none">Nothing with those words. Try fewer.</li>';
  $$('[data-repo]', hub).forEach((r, i) => { const from = was.get(r.dataset.repo); if (from === undefined) r.animate([{ opacity: 0, transform: 'translateX(-14px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: Math.min(i, 14) * 22, fill: 'backwards', easing: 'ease-out' }); else if (from !== r.offsetTop) r.animate([{ transform: `translateY(${from - r.offsetTop}px)` }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.3,.9,.25,1)' }); });
  $$('[data-top]', hub).forEach((b) => { b.onclick = () => { fx('click'); detail(Number(b.dataset.top)); }; }); $('#v-dash .card').hidden = !list.length; if (list.length) detail(Math.max(0, list.findIndex((t) => t.repo === picked)), true); else tongue();
  $('#when').textContent = S.hub?.at ? `Updated ${new Date(S.hub.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Stars from 17 December';
}
function tongue() { // the chosen row and the panel are one piece
  const b = $('.hub [aria-pressed=true]'); const t = $('.tongue'); const hub = $('.hub'); if (!b) { t.hidden = true; return; } const y = b.parentNode.offsetTop - hub.scrollTop; t.hidden = y < -2 || y + b.offsetHeight > hub.clientHeight + 4; t.style.top = `${y}px`; t.style.height = `${b.offsetHeight}px`; t.style.left = `${hub.offsetWidth - 4}px`;
}
$('.hub').onscroll = tongue; new ResizeObserver(tongue).observe($('.hub'));
$('.hub').onkeydown = (e) => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; const at = Number(document.activeElement?.dataset?.top); if (!d || Number.isNaN(at)) return; e.preventDefault(); const n = $(`[data-top="${at + d}"]`); if (n) { n.focus(); detail(at + d); } };
S.about = {};
const alike = (a, b) => { const w = (x) => new Set(x.toLowerCase().match(/[\p{L}\d]{4,}/gu)); const A = w(a); const B = w(b); const n = [...B].filter((x) => A.has(x)).length; return n >= B.size * 0.7; }; // the README only repeats it
function detail(i, quiet) { // what it is, in plain words, and one thing to do
  const t = S.tops[i]; S.repo = t.repo; $$('[data-top]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.top === String(i)))); const has = S.tools?.have?.[t.id]; const c = $('#v-dash .card'); const on = S.duo.links.some((l) => l.id === (t.id ?? t.repo));
  const act = [on ? ['ask', 'Ask them about it'] : ['link', 'Link to both']]; if (t.plug === 'scan' && has) act.push(['scan', 'Scan now']); else if (t.plug === 'pentest') act.push(['pentest', 'Pentest my app']); else if (t.run && (has || !t.get)) act.push(['run', t.id === 'juice-shop' ? 'Open the shop' : 'Run it']);
  const how = `${on ? 'Linked. ' : ''}${t.get && !has && !on ? 'Linking installs it first. ' : ''}${t.id ? t.how ?? '' : 'It climbed here by its stars. Nobody has checked it, so look at it before you use it.'}`.trim();
  const said = S.about[t.repo]; const more = !t.about && t.does && said && !alike(t.does, said) ? said : ''; // what the author wrote on GitHub first, then the README
  c.innerHTML = `<h2>${esc(t.name)}</h2><p class="about">${esc(t.about ?? (t.does || S.about[t.repo] || 'Its authors have not written what it does.'))}</p>${more ? `<p class="about more">${esc(more)}</p>` : ''}${how ? `<p class="how">${esc(how)}</p>` : ''}<div class="acts">${act.map(([k, n], j) => `<button class="key${j ? ' soft' : ''}" data-act="${k}">${icon(k)}${n}</button>`).join('')}</div><p class="lic"><a href="https://github.com/${esc(t.repo)}" target="_blank" rel="noreferrer">See it on GitHub</a>${t.license ? `<span>${esc(t.license)}</span>` : ''}</p>`; if (!quiet) replay(c, 'swap'); tongue();
  $$('[data-act]', c).forEach((b) => { b.onclick = () => act1(t, b.dataset.act); });
  if (!t.about && !(t.repo in S.about) && !api.web) { S.about[t.repo] = undefined; api.hubAbout(t.repo).then((x) => { if (x) { S.about[t.repo] = x; if (S.repo === t.repo) detail(S.tops.findIndex((y) => y.repo === t.repo), true); } }).catch(() => {}); }
}
async function act1(t, k) {
  if (k === 'link') { if (S.apart) { toast(`Linking ${esc(t.name)}`); await link(t); if (S.duo.links.some((l) => l.id === (t.id ?? t.repo))) go('terms'); return; } go('terms'); setTimeout(() => link(t), 420); return; } if (k === 'ask') { const late = S.apart && !terms.size; go('terms'); setTimeout(() => { if (duoEl.hidden) { const [id, T] = [...terms].findLast(([, x]) => x.kind === 'claude' || x.kind === 'codex') ?? []; if (T) { api.termWrite(id, `Use ${t.name} to `); T.t.focus(); } return; } askBox.value = `Use ${t.name} to `; grow(); askBox.focus(); }, late ? 2600 : 420); return; }
  if (k === 'scan') { if (!guarded()) { open1('sec'); return; } go('sec'); setTimeout(() => $('#scan').click(), 300); return; } if (k === 'pentest') { if (!guarded()) { open1('sec'); return; } go('sec'); setTimeout(() => { if (pent.hidden) $('#pent').click(); }, 400); return; }
  if (k === 'run') { if (t.id !== 'juice-shop' && !api.web && !S.project) { toast('Open a folder first.'); return; } go('terms'); setTimeout(() => { openTerm('tool', null, { tool: t.id }); toast('Press Enter to start it.', 5000); }, 260); return; }
}
const board = () => tops((S.only ? GUARDS.map(fresh) : [...SHELF.map(fresh), ...(S.hub?.rising ?? [])]).sort((a, b) => b.stars - a.stars), S.repo);
const title = () => (S.only ? 'Link one of these to open Security.' : S.project ? `The best of GitHub, next to ${nameOf(S.project.root)}.` : 'The best of GitHub, next to your code.');
$('#find').oninput = () => { if (!$('#find').value) { speak(title(), false, dashSay); board(); } };
$('#seek').onsubmit = async (e) => {
  e.preventDefault(); const q = $('#find').value.trim(); if (!q) { board(); return; } speak('Looking on GitHub.', false, dashSay);
  try { const r = await api.hubSearch(q); speak(api.web ? 'A preview. The app searches all of GitHub.' : `${q}, on GitHub.`, false, dashSay); tops(r.map((x) => fresh(SHELF.find((t) => t.repo.toLowerCase() === x.repo.toLowerCase()) ?? x)).sort((a, b) => b.stars - a.stars)); } catch (err) { speak(title(), false, dashSay); toast(esc(clean(err))); board(); }
};
async function showDash() {
  speak(title(), false, dashSay); if (!$('#find').value) board(); const again = () => { if (S.view === 'dash' && !$('#find').value) board(); };
  if (!S.tools) learnTools().then(again); watch(); }
const watch = () => { if (S.view === 'dash' && !document.hidden) api.hubList().then((h) => { const same = JSON.stringify([h.info, h.rising]) === JSON.stringify([S.hub?.info, S.hub?.rising]); S.hub = h; if (same) { if (h.at) $('#when').textContent = `Updated ${new Date(h.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`; } else if (S.view === 'dash' && !$('#find').value) board(); }).catch(() => { /* offline: the saved numbers stay */ }); };
setInterval(watch, 603e3); document.addEventListener("visibilitychange", watch);

// ---------- security ----------
const secSay = $('#v-sec .say'); const place = (f) => `${f.file}${f.line ? `:${f.line}` : ''}`;
function drawFinds() {
  const r = S.scan; const ul = $('.finds ul'); $('.finds').hidden = !r; if (!r) { ul.innerHTML = ''; speak(S.scanning ? 'Reading every file.' : 'Nothing scanned yet.', false, secSay); return; }
  const hi = r.findings.filter((f) => f.sev === 'high').length; const n = r.findings.length; speak(!r.ran.length ? 'No scanner finished.' : !n ? 'Nothing found.' : `${n} ${n === 1 ? 'finding' : 'findings'}. ${hi ? `${hi} ${hi === 1 ? 'is' : 'are'} serious.` : 'None serious.'}`, hi > 0, secSay);
  const bad = Object.entries(r.failed).map(([t, m]) => `<li class="low"><i></i><div><b>${esc(SHELF.find((x) => x.id === t).name)} did not finish</b><span>${esc(m)}</span></div></li>`).join('');
  ul.innerHTML = r.findings.slice(0, 200).map((f, i) => `<li class="${f.sev} in-up" style="--i:${Math.min(i, 10)}"><i title="${f.sev}"></i><div><b>${esc(f.title)}</b><span>${esc(place(f))}, ${esc(SHELF.find((t) => t.id === f.tool).name)}</span></div><button class="btn" data-fix="${i}">Fix</button></li>`).join('') + bad || '<li><div><b>All clear</b><span>The scanners ran and reported nothing. That is a good sign, not a guarantee.</span></div></li>';
  $$('[data-fix]', ul).forEach((b) => { b.onclick = () => fixIt(r.findings[b.dataset.fix]); });
}
function fixIt(f) { // straight into the patch: one fixes, the other checks
  if (S.run) { toast('A run is already going.'); return; } if (S.lanes && !demo()) { toast('Keep or discard the last result first.'); look(); return; }
  prompt.value = `Fix this security finding: ${f.title}\nWhere: ${place(f)}${f.id ? ` (${f.id})` : ''}\nChange only what is needed, and add a test that would have caught it.${f.tool === 'gitleaks' ? ' Read the secret from the environment instead, and say clearly that the old one must be revoked.' : ''}`; store.set('prompt', prompt.value); reset(); S.showTest = false; go('rack'); setCables(copyPatch(PATCHES.find((p) => p.id === 'relay')));
}
async function showSec() { drawFinds(); try { S.tools = await api.secTools(); if (!S.scan && !S.scanning && !api.web && !SHELF.some((t) => t.plug === 'scan' && S.tools.have[t.id])) speak('Install a scanner from the Dashboard first.', false, secSay); } catch { /* the scan itself will say what is missing */ } }
$('#scan').onclick = async () => {
  if (S.scanning) return; if (!api.web && !S.project) { toast('Open a folder first.'); return; } S.scanning = true; S.scan = null; $('#scan').disabled = true; drawFinds(); try { S.scan = await api.secScan(); fx('plug'); } catch (e) { toast(esc(clean(e)), 7000); } S.scanning = false; $('#scan').disabled = false; drawFinds();
};
const pent = $('.pent'); $('#pent').onclick = () => { pent.hidden = !pent.hidden; if (!pent.hidden) { replay(pent, 'in-up'); $('#target').focus({ preventScroll: true }); } }; $('#pentx').onclick = () => { pent.hidden = true; };
$('#pentset').onclick = () => { if (!api.web && !S.project) { toast('Open a folder first.'); return; } go('terms'); setTimeout(() => openTerm('shannon-setup'), 260); };
pent.onsubmit = (e) => { e.preventDefault(); if (!$('#own').checked) { toast('Confirm that the app is yours first.'); return; } const target = $('#target').value.trim(); if (!target) { $('#target').focus(); return; } pent.hidden = true; $('#own').checked = false; go('terms'); setTimeout(() => openTerm('shannon', null, { target, mine: true }), 260); };

// ---------- map and usage ----------
const nameOf = (cwd) => cwd.split(/[\\/]/).filter(Boolean).pop() || 'unknown';
const ago = (t) => { const d = Math.floor((Date.now() - t) / 864e5); return d < 1 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };
const DAY = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });
async function showUsage() { // what was there last time is drawn at once, and it is brought up to date after
  const draw = (u) => { const k = JSON.stringify(u.sessions); if (S.useKey === k && ($('#v-usage .use') || S.bare)) { S.bare = !u.sessions.length; stand('usage'); return; } S.useKey = k; drawUsage(u); glass($('#v-usage')); };
  const v = $('#v-usage'); v.classList.remove('still'); if (S.use) { draw(S.use); } const u = await api.usage(30); const again1 = !!S.use; S.use = u; if (S.view !== 'usage') return; if (again1) v.classList.add('still'); const top = v.scrollTop; draw(u); v.scrollTop = top;
}
function drawUsage(u) {
  const v = $('#v-usage'); S.bare = !u.sessions.length; stand('usage'); if (S.bare) { v.innerHTML = ''; if (!$('#scene canvas')) { sign($('.plane>div'), 'No sessions', calm.matches); sign($('.plane .low'), 'yet', calm.matches); } return; }
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; const days = Array.from({ length: 30 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - 29 + i); return d; }); const sum = { claude: {}, codex: {} };
  for (const s of u.sessions) for (const [d, n] of Object.entries(s.days)) sum[s.agent][d] = (sum[s.agent][d] ?? 0) + n; const last = [...u.sessions].sort((x, y) => y.last - x.last).slice(0, 30);
  const val = (a) => days.map((d) => sum[a][key(d)] ?? 0); const max = Math.max(1, ...val('claude'), ...val('codex')); const lab = (d) => DAY.format(d);
  const chart = (a, i, css) => `<section class="panel glass in-up" style="--i:${i}"><h2>${NAMES[a]}</h2><div class="big">${num(val(a).reduce((x, y) => x + y, 0))}</div><p>tokens in 30 days</p><div class="bars" style="${css}">${val(a).map((n, j) => `<div tabindex="0" data-t="${lab(days[j])}: ${num(n)}" aria-label="${lab(days[j])}: ${num(n)} tokens"><i class="${n ? '' : 'z'}" style="--i:${j};height:${n ? Math.max(4, (n / max) * 100) : 0}%"></i></div>`).join('')}</div><div class="ax"><span>${lab(days[0])}</span><span>${lab(days[29])}</span></div></section>`;
  v.innerHTML = `<div class="use">${chart('claude', 0, '--c:var(--a)')}${chart('codex', 1, '--c:var(--b)')}<section class="glass wide past in-up" style="--i:2"><ul>${last.map((x, i) => `<li><i class="dot ${x.agent}"></i><div><b>${esc(x.title || 'Untitled session')}</b><span>${NAMES[x.agent]} in ${esc(nameOf(x.cwd))}, ${ago(x.last)}</span></div><button class="btn" data-back="${i}">Continue</button></li>`).join('')}</ul></section></div>${api.web ? '<p class="foot">Sample data.</p>' : ''}`;
  $$('[data-back]', v).forEach((b) => { b.onclick = () => { const x = last[b.dataset.back]; S.back = true; go('terms'); setTimeout(() => openTerm(x.agent, x).finally(() => { S.back = false; alone(); }), 260); }; });
  for (const b of $$('.bars', v)) { const tip = (e) => { $('.tip', b)?.remove(); const d = e.type === 'pointerleave' || e.type === 'focusout' ? null : e.target.closest('[data-t]'); if (!d) return; const t = document.createElement('span'); t.className = 'tip'; t.textContent = d.dataset.t; b.append(t); t.style.left = `${Math.max(50, Math.min(b.clientWidth - 50, d.offsetLeft + d.offsetWidth / 2))}px`; }; for (const k of ['pointerover', 'pointerleave', 'focusin', 'focusout']) b.addEventListener(k, tip); }
}

// ---------- moving between views ----------
// Security stays shut until the user links one pentest or defence tool of the list to this project.
// Having one on the computer is not enough: linked, Claude and Codex know it and can use it.
const GUARDS = SHELF.filter((t) => ['pentest', 'defend'].includes(t.in) && t.get); const guarded = () => GUARDS.some((t) => S.duo.links.some((l) => l.id === t.id));
function locks() { const b = $('nav [data-view=sec]'); const shut = !guarded(); b.classList.toggle('shut', shut); $('.rg', b)?.remove(); if (shut) b.insertAdjacentHTML('beforeend', icon('lock')); b.title = shut ? 'Link a pentest or defence tool to open it' : ''; blobs(); if (!shut && S.only) { S.only = false; toast('Security is open.'); } }
const learnTools = async () => { try { S.tools = await api.secTools(); } catch { /* asked again next time */ } };
function open1(id) {
  if (id === 'sec' && !guarded()) { S.only = true; $('#find').value = ''; if (S.view === 'dash') showDash(); else go('dash'); return; }
  if (id === 'dash' && S.only) { S.only = false; if (S.view === 'dash') showDash(); } go(id === 'rack' && S.stems && !S.run ? 'mix' : id); // a mix that is waiting for you comes first
}
function go(id) {
  if (S.view === id) return; $('.toast')?.remove(); const next = $(`#v-${id}`); if (S.view === 'mix') closeMix(); if (S.view === 'machines') mach.hide(); S.view = id; document.body.dataset.view = id; stand(id); nerves.show(id === 'rack'); shut(); document.body.style.setProperty('--cam', CAM[id]); bg.style.setProperty('--px', '0px'); bg.style.setProperty('--py', '0px');
  $$('[data-view]').forEach((b) => (b.dataset.view === (id === 'mix' ? 'rack' : id) ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'))); blobs();
  // It changes in the same frame as the click. Coming out of hidden is what starts each piece's entrance, so nothing has to be measured.
  $$('.view').forEach((v) => { v.hidden = v !== next; }); document.body.classList.add('hop'); clearTimeout(S.hop); S.hop = setTimeout(() => document.body.classList.remove('hop'), 420);
  if (id === 'rack') { busy(); ropes.size(); ropes.settle(); ropes.follow(700); }
  if (id === 'terms') { band(); S.peek = false; hello(); tidy(); alone(); strays(); if (duoEl.hidden) { [...terms.values()].at(-1)?.t.focus(); } else askBox.focus({ preventScroll: true }); terms.forEach((t) => t.fit.fit()); }
  if (id === 'machines') mach.show(); if (id === 'mix') openMix(); if (id === 'dash') showDash(); if (id === 'sec') showSec(); if (id === 'usage') showUsage(); glass(next); rehang(); blobs();
}
$$('[data-view]').forEach((b) => { b.onclick = () => { fx('click'); open1(b.dataset.view); }; });
addEventListener('keydown', (e) => { if (S.view && (e.metaKey || e.ctrlKey) && e.key >= '1' && e.key <= '6') { e.preventDefault(); open1(['terms', 'machines', 'rack', 'dash', 'sec', 'usage'][e.key - 1]); } if (e.key === 'Escape') shut(); });
stage.addEventListener('click', (e) => { const j = e.target.closest('.jack'); if (j?.dataset.dir === 'in' && ropes.armed) ropes.tap(j); });

function setProject(p) { const moved = S.project?.root !== p.root; S.project = p; if (moved) { cmd.value = tests.value = store.get(`cmd:${p.root}`, null) ?? p.test ?? ''; talk.innerHTML = ''; S.duo.links = []; chips(); $('.branch').textContent = ''; $('#merge').hidden = $('#undo').hidden = true; hello(); again().then(alone); } $('#pick').textContent = nameOf(p.root); $('#pick').title = `${p.root}, on ${p.branch}`; refresh(); if (S.view === 'dash') speak(title(), false, dashSay); later.show(); }
// The app follows them: another project, or a folder that is not there any more
function leave() { S.project = null; talk.innerHTML = ''; S.duo.links = []; chips(); $('.branch').textContent = ''; $('#merge').hidden = $('#undo').hidden = true; $('#pick').textContent = 'Open a folder'; $('#pick').title = ''; reset(); hello(); if (S.view === 'terms') tidy(); if (S.view === 'dash') speak(title(), false, dashSay); later.show(); }
api.onProject((e) => {
  if (e.gone) { leave(); toast(`${esc(e.gone)} is not on this computer any more. Choose another folder.`, 7000); return; }
  const key = `links:${e.project.root}`; let l = []; try { l = JSON.parse(store.get(key, '[]')); } catch { /* none */ } store.set(key, JSON.stringify([...new Set([...l, ...e.links])])); // what was linked comes along
  S.fresh = null; reset(); setProject(e.project); if (S.view === 'terms') tidy(); toast(e.own ? `Now in ${esc(nameOf(e.project.root))}, where that file is.` : `Now in ${esc(nameOf(e.project.root))}, where ${e.agent === 'shell' ? 'your shell is' : `${NAMES[e.agent]} is working`}.`, 6000);
});
// You changed the folder: the windows come too. One where nothing was said opens again there, and Claude moves with its conversation
const resting = (T) => { const b = T.t.buffer.active; let s = ''; for (let y = b.baseY; y < b.baseY + T.t.rows; y++) s += `${b.getLine(y)?.translateToString(true) ?? ''}\n`; return Date.now() - (T.heard ?? 0) > 900 && s.includes('❯') && !/esc to (interrupt|cancel|exit)|enter to confirm/i.test(s); };
async function bring(id, quiet) {
  const T = terms.get(id); const x = (await api.termAway().catch(() => [])).find((y) => y.id === id); if (!T || !x || !S.project) return; const here = nameOf(S.project.root);
  if (!x.used && !x.draft) { await openTerm(x.kind); $('.x', T.el).click(); return; }
  if (x.kind !== 'claude') { if (!quiet) toast(`${x.kind === 'codex' ? 'Codex' : 'This window'} cannot move what is open in it. Open another one for ${esc(here)}.`, 6000); return; }
  for (let i = 0; i < 8 && !resting(T); i++) await new Promise((r) => { setTimeout(r, 400); });
  if (x.draft || !resting(T)) { const s = $('.at', T.el); if (s && !s.textContent) s.textContent = `in ${x.at}`; toast(x.draft ? `Claude is still in ${esc(x.at)}, because you have something written there. Send it or clear it, then press "in ${esc(x.at)}".` : `Claude is busy in ${esc(x.at)}. When it finishes, press "in ${esc(x.at)}" on its window and it comes here.`, 9000); return; }
  api.termWrite(id, `\x1b[200~/cd ${S.project.root}\x1b[201~`); setTimeout(() => { api.termWrite(id, '\r'); T.t.focus(); }, 500);
}
async function move() { for (const x of await api.termAway().catch(() => [])) if (terms.has(x.id)) await bring(x.id, true); }
// A plain shell turns into Claude or Codex, with its account, while one of them runs inside it
api.onShell((e) => {
  const T = terms.get(e.id); if (!T) return; T.as = e.agent || null; named(T, e.name ?? '');
  T.el.classList.toggle('by-codex', e.agent === 'codex' || (!e.agent && T.kind === 'codex')); T.t.options.theme = { ...T.t.options.theme, ...INK[e.agent === 'codex' || (!e.agent && T.kind === 'codex') ? 'codex' : 'claude'] }; band();
});
api.onWhere((e) => { const T = terms.get(e.id); if (T) { const s = $('.at', T.el); if (s) s.textContent = e.name ? `in ${e.name}` : ''; } });
$('#pick').onclick = async () => { if (S.run) return; if (S.lanes && !demo()) { toast('Keep or discard the result first.'); look(); return; } try { const p = await api.pickProject(); if (p?.fresh) { S.fresh = p.fresh; go('terms'); hello(); } else if (p) { S.fresh = null; reset(); setProject(p); move(); } } catch (e) { toast(esc(clean(e))); } };

const mach = machinesView({ api, $, $$, esc, clean, toast, fx, term: (kind, pod) => { go('terms'); setTimeout(() => openTerm(kind, null, pod ? { pod } : {}), 260); } });
const later = queueView({ api, $, $$, esc, clean, toast, fx, getCmd: () => cmd.value, getLead: () => S.lead || 'claude', calm, fresh: (n) => { S.fresh = n; go('terms'); hello(); }, saved: () => fig.burst(), changed });
// A project being built shows in the shared terminal, even if it was put away
function changed(q) { const was = S.q; S.q = q; S.later = later; if (S.view === 'terms' && duoEl.hidden && later.holds()) { pairs(); tidy(); } if (!!was?.plan !== !!q.plan || was?.own?.join() !== q.own?.join()) ready(); }
later.show();
api.onRun(onRun); reset(); showTest(S.cables.some((x) => x.includes('test'))); ropes.set(S.cables); refresh();
function enter() { if (S.view) return; $('#intro').classList.add('bye'); setTimeout(() => $('#intro').remove(), 700); fx('plug'); go('terms'); glass(); }
// The first time something is drawn the graphics card has to get ready for it, and that is felt as a jolt. It is done here,
// behind the first screen, one view at a time and too faint to be seen. Whoever comes in sooner stops it.
async function warm() {
  const rest = (ms = 40) => new Promise((r) => { setTimeout(() => requestAnimationFrame(() => r()), ms); }); await document.fonts.ready; await rest(700); if (S.view) return; try { sound(); } catch { /* no audio device */ }
  for (const id of ['terms', 'machines', 'rack', 'dash', 'usage']) {
    await rest(); if (S.view) return; const v = $(`#v-${id}`); v.classList.add('warm'); v.hidden = false; if (id === 'rack') { nerves.show(true); ropes.size(); } if (id === 'terms') later.warm(); glass(v); await rest(80); if (id === 'rack' && S.view !== 'rack') nerves.show(false); v.classList.remove('warm'); if (S.view !== id) v.hidden = true;
  }
}
stand('intro', true); warm(); document.body.dataset.view = 'intro'; document.body.style.setProperty('--cam', 'scale(1.5) translate(0,-7%)'); $('#enter').onclick = enter; $('#intro').onclick = enter; addEventListener('keydown', (e) => { if (!S.view && !e.metaKey && !e.ctrlKey && !e.altKey && e.key !== 'Tab') { e.preventDefault(); enter(); } });
document.fonts.ready.then(() => { const h = $('#intro h1'); if (h) decode(h, NAME, 900); });
document.fonts.ready.then(() => { blobs(); ropes.follow(600); });
(async () => {
  if (api.web) $('#pick').hidden = true;
  const i = await api.info(); S.agents = i.agents; S.platform = i.platform; document.body.classList.toggle('mac', i.platform === 'darwin'); hello(); Promise.all([api.accList(), api.modelOn(), api.duoPlace()]).then(([x, b, p]) => { S.acc = x; S.brain = b; S.place = p; names1(); leads(); }).catch(() => {});
  for (const a of ['claude', 'codex']) { mod(a).title = i.agents[a].version ?? ''; if (!i.agents[a].found) $('.now', mod(a)).textContent = 'Not installed on this computer.'; }
  if (i.project) setProject(i.project); locks(); blobs(); learnTools(); setTimeout(() => { api.usage(30).then((u) => { S.use ??= u; }).catch(() => {}); }, 2500); // read before it is asked for
})();
if (api.web || api.test) window.__t = { fig, S, ropes, onRun };

if (MEASURE) { // npm run measure: frames per second in the corner, with the slowest frame of the last second
  const m = document.createElement('div'); m.style.cssText = 'position:fixed;left:50%;bottom:4px;z-index:99;background:#000;color:#fff;font:14px monospace;padding:4px 8px'; document.body.append(m); let n = 0; let t0 = performance.now(); let last = t0; let worst = 0; const all = [];
  const f = (t) => { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 > 1000) { all.push(Math.round((n * 1000) / (t - t0))); m.textContent = `${S.view ?? 'intro'} ${all.slice(-6).join(' ')} fps, worst ${Math.round(worst)} ms`; n = 0; worst = 0; t0 = t; } requestAnimationFrame(f); }; requestAnimationFrame(f);
}
