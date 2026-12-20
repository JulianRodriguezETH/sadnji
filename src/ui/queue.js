// The queue view. Empty, it tells what it is for; with tasks in it, the same four steps show where the work is.
const LIMITS = [[3, '3'], [5, '5'], [10, '10'], [50, 'All']]; const HOURS = [[0, 'No'], [2, '2 h'], [8, '8 h']]; const WHO = [['both', 'Both'], ['claude', 'Claude'], ['codex', 'Codex']];
const MARK = { waiting: 'Waiting', going: 'Working', done: 'Ready', check: 'Look at it', failed: 'Failed' }; const NAMES = { claude: 'Claude', codex: 'Codex' };
const TRY = ['Add tests for the parts that have none', 'Fix the TODO comments', 'Explain in the README how to run it'];

// Each step is drawn as what it does to the code: an empty list, two versions, one made of both, and the one you keep
const rows = (x, w, c, at = [0, 1, 2, 3]) => at.map((i) => `<rect class="${c}" x="${x}" y="${5 + i * 11}" width="${w - [0, 12, 5, 18][i]}" height="4"/>`).join('');
const ART = [
  [0, 1, 2, 3].map((i) => `<rect class="o" x=".5" y="${3.5 + i * 11}" width="7" height="7"/><rect class="w" x="15" y="${5 + i * 11}" width="${[46, 34, 41, 24][i]}" height="4"/>`).join(''),
  `${rows(0, 40, 'a')}${rows(48, 40, 'b')}`,
  `${rows(0, 48, 'a', [0, 3])}${rows(0, 48, 'b', [1, 2])}<rect class="scan" x="0" y="0" width="52" height="2"/>`,
  `${rows(0, 48, 'w')}<path class="ok" d="M58 24l9 9 17-20"/>`,
].map((d) => `<svg viewBox="0 0 100 48" aria-hidden="true">${d}</svg>`);
const STEPS = [['You leave tasks', 'One at a time, or paste a whole list. Then press Start.'], ['They build each one', 'Claude and Codex, each in a copy of the project. Your folder is not touched.'], ['The mix is tested', 'It takes the best of both until your tests pass. Where they disagree, one is ruled out.'], ['You choose', 'Every result waits on its own branch. Save it to your folder or discard it.']];
const ALONE = (n) => [STEPS[0], [`${n} builds each one`, 'In a copy of the project. Your folder is not touched.'], ['It is tested', 'With your own tests, before you see it.'], STEPS[3]];
const opts = (id, label, list) => `<div class="opt" role="group" aria-label="${label}" data-opt="${id}"><span>${label}</span>${list.map(([v, t]) => `<button type="button" data-v="${v}">${t}</button>`).join('')}</div>`;

export const queueHtml = `<div class="view" id="v-queue" hidden><p class="say" aria-live="polite"></p>
  <ol class="flow in-up">${STEPS.map(([t, d], i) => `<li data-step="${i}">${ART[i]}<div><b>${t}</b><p>${d}</p></div></li>`).join('')}</ol>
  <div class="tries in-up"><span>Start with one of these</span>${TRY.map((t) => `<button class="key soft">${t}</button>`).join('')}</div>
  <div class="track2 in-up" hidden><div class="cells" role="img"></div><p></p></div>
  <section class="qs glass in-up" hidden><ol class="jobs"></ol><article class="job" tabindex="0"></article></section>
  <div class="dock"><form class="glass in-up" id="qadd"><textarea rows="1" aria-label="Task" placeholder="What should they build? Paste a list to add several" spellcheck="false"></textarea><button class="key soft">Add</button></form>
    <div class="row qset">${opts('who', 'Built by', WHO)}${opts('max', 'Stop after', LIMITS)}${opts('hours', 'Time limit', HOURS)}<label class="opt"><span>Tested with</span><input type="text" id="qcmd" aria-label="Test command" placeholder="npm test" spellcheck="false"></label><button class="key" id="qgo">Start</button></div></div></div>`;

export function queueView({ api, $, $$, esc, clean, toast, speak, fx, kilo, store, getCmd, setCmd, has, saved }) {
  const view = $('#v-queue'); const say = $('.say', view); const box = $('.qs', view); const list = $('.jobs', view); const one = $('.job', view); const text = $('#qadd textarea'); const go = $('#qgo'); const cmd = $('#qcmd'); const flow = $('.flow', view); const tries = $('.tries', view); const track = $('.track2', view);
  let q = { going: false, items: [] }; let on = null; let shown = ''; let busy = false; const texts = new Map(); const pick = (k, l, d) => { const v = store.get(k, d); return l.some(([x]) => x === v) ? v : d; };
  const set = { who: pick('nightWho', WHO, 'both'), max: pick('night', LIMITS, 5), hours: pick('nightHours', HOURS, 0) }; const KEYS = { who: 'nightWho', max: 'night', hours: 'nightHours' };
  const hour = (t) => new Date(t).toLocaleString('en', { ...(new Date(t).toDateString() === new Date().toDateString() ? {} : { weekday: 'short' }), hour: 'numeric', minute: '2-digit' });
  const long = (ms) => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 5_400_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 3_600_000).toFixed(1)} h`); const count = (s) => q.items.filter((x) => x.state === s).length; const over = (x) => ['done', 'check', 'failed'].includes(x.state);

  function title() {
    const w = count('waiting'); const d = count('done'); const c = count('check') + count('failed'); const now = q.items.find((x) => x.state === 'going');
    if (q.elsewhere) return 'The queue is working on another project.'; if (now) return now.until ? `${now.now} until ${hour(now.until)}. It carries on by itself.` : `${now.now}.${w ? ` ${w} more to go.` : ''}`;
    if (q.why) return 'It stopped: two tasks failed the same way.'; if (d || c) return [q.late && w && 'Time was up.', d && `${d} ready.`, c && `${c} to look at.`, w && `${w} waiting.`].filter(Boolean).join(' '); return w ? `${w} waiting. Start them and leave.` : 'Leave them work for the night.';
  }
  function draw() {
    const some = q.items.length > 0; const w = count('waiting'); const first = some && view.classList.contains('blank'); view.classList.toggle('blank', !some); view.classList.toggle('going', q.going); speak(title(), false, say); box.hidden = track.hidden = !some; tries.hidden = some; if (first) [box, track].forEach((e) => { e.classList.remove('in-up'); void e.offsetWidth; e.classList.add('in-up'); });
    const n = Math.min(w, set.max); go.textContent = q.going ? 'Stop' : w ? `Start ${n === 1 ? '1 task' : `${n} tasks`}` : 'Start'; go.disabled = busy || (!q.going && !w); $$('[data-opt],label.opt', view).forEach((e) => { e.hidden = q.going; });
    for (const [k, v] of Object.entries(set)) $$(`[data-opt=${k}] button`, view).forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === String(v)));
    if (!q.items.some((x) => x.id === on)) on = (q.items.find((x) => x.state === 'going') ?? q.items.find(over) ?? q.items[0])?.id ?? null;
    if (flow.dataset.who !== set.who) { flow.dataset.who = set.who; const t = set.who === 'both' ? STEPS : ALONE(NAMES[set.who]); $$('li>div', flow).forEach((e, i) => { e.innerHTML = `<b>${t[i][0]}</b><p>${t[i][1]}</p>`; }); }
    const html = q.items.map((x) => `<li><button data-job="${x.id}" class="${x.state}" aria-pressed="${x.id === on}"><i></i><span>${esc(x.title)}</span><small>${MARK[x.state]}</small></button></li>`).join(''); if (list.dataset.k !== html) { const top = list.scrollTop; list.dataset.k = html; list.innerHTML = html; list.scrollTop = top; $$('[data-job]', list).forEach((b) => { b.onclick = () => { fx('click'); on = b.dataset.job; draw(); }; }); }
    steps(); progress(); detail();
  }
  // where the chosen task is: the steps before are lit, the one it is in moves
  function steps() {
    const x = q.items.find((y) => y.state === 'going') ?? q.items.find((y) => y.id === on); const at = !x ? -1 : x.state === 'going' ? [1, 2, 2][x.step ?? 0] : x.state === 'waiting' ? 0 : 3;
    $$('li', flow).forEach((e, i) => { e.className = at < 0 ? '' : i < at ? 's-past' : i === at ? (x.state === 'going' ? 's-now' : 's-here') : 's-next'; });
  }
  function progress() {
    if (!q.items.length) return; const cells = $('.cells', track); const key = q.items.map((x) => x.state).join(); if (cells.dataset.k !== key) { cells.dataset.k = key; cells.innerHTML = q.items.map((x) => `<i class="${x.state}"></i>`).join(''); } tick();
  }
  function tick() { // the clock of what is going, and how much is left judging by the ones before
    const past = q.items.filter((x) => over(x) && x.ms); const now = q.items.find((x) => x.state === 'going'); const spent = past.reduce((a, x) => a + x.ms, 0) + (now?.at ? Date.now() - now.at : 0); const used = q.items.reduce((a, x) => a + (x.tokens || 0), 0); const each = past.length ? past.reduce((a, x) => a + x.ms, 0) / past.length : 0; const left = q.going && each ? each * Math.min(count('waiting'), set.max) + Math.max(each * 0.15, each - (now?.at ? Date.now() - now.at : 0)) : 0; const ended = q.items.filter(over).length;
    const t = [`${ended} of ${q.items.length} finished`, spent > 999 && `${long(spent)} of work`, used && `${kilo(used)} tokens`, left && !now?.until && `about ${long(left)} left`].filter(Boolean).join(', '); const p = $('p', track); if (p.textContent !== t) p.textContent = t; $('.cells', track).setAttribute('aria-label', t); const c = $('.clock', one); if (c && now?.at) c.textContent = long(Date.now() - now.at);
  }
  setInterval(() => { if (q.going && !view.hidden && !document.hidden) tick(); }, 1000);
  const IS = { on: 'Working', done: 'Finished', out: 'Dropped out', rest: 'Out of usage, it waits' };
  function detail() {
    const x = q.items.find((y) => y.id === on); if (!x) { one.innerHTML = ''; shown = ''; return; } const diff = texts.get(x.id); const key = JSON.stringify([{ ...x, tokens: x.state === 'going' ? 0 : x.tokens }, diff?.length, busy]); if (shown === key) return; const same = shown.includes(`"${x.id}"`); const top = one.scrollTop; shown = key;
    const facts = [x.ms && over(x) && long(x.ms), x.tokens && over(x) && `${kilo(x.tokens)} tokens`, x.branch].filter(Boolean).join(', ');
    one.innerHTML = `<h3>${esc(x.text)}</h3>${x.note || x.now ? `<p>${esc(x.note || x.now)}${x.state === 'going' ? ' <span class="clock"></span>' : ''}</p>` : ''}${x.state === 'waiting' && !q.going ? '<p>It has not started. It goes in the order of the list.</p>' : ''}${x.state === 'failed' && q.why ? '<p>Fix that and start it again.</p>' : ''}${facts ? `<p class="facts">${esc(facts)}</p>` : ''}
      ${x.state === 'going' && x.team ? `<ul class="team">${Object.entries(x.team).map(([a, t]) => `<li class="${a} ${t.is}"><i></i><b>${NAMES[a]}</b><span>${esc(t.is === 'on' && t.at ? t.at : x.step > 0 && t.is === 'on' ? IS.done : IS[t.is] ?? '')}</span></li>`).join('')}</ul>` : ''}
      <div class="row">${x.branch ? `<button class="key" data-q="save"${busy ? ' disabled' : ''}>Save to my folder</button>` : ''}${x.state === 'failed' || x.state === 'check' ? '<button class="key soft" data-q="again">Try again</button>' : ''}${x.state !== 'going' ? `<button class="key soft" data-q="remove">${x.branch ? 'Discard' : 'Remove'}</button>` : ''}</div>
      ${x.rulings?.length ? `<ul class="laws">${x.rulings.map((r) => `<li class="${r.judge}"><b class="${r.keep ? '' : 'out'}">${r.keep ? 'Counts' : 'Dropped'}</b>${esc(r.name)}${r.why ? `<em>${esc(r.why)}</em>` : ''}</li>`).join('')}</ul>` : ''}${diff ? `<pre>${paint(diff)}</pre>` : ''}`;
    one.scrollTop = same ? top : 0; $$('[data-q]', one).forEach((b) => { b.onclick = () => act(b.dataset.q, x); }); tick();
    if (x.branch && diff === undefined) { texts.set(x.id, ''); api.qDiff(x.id).then((t) => { texts.set(x.id, t); detail(); }).catch((e) => { texts.set(x.id, ''); toast(esc(clean(e))); }); }
  }
  const paint = (t) => t.split('\n').slice(0, 3000).map((r) => { if (/^(index |--- |\+\+\+ |new file|deleted file|similarity)/.test(r)) return ''; if (r.startsWith('diff --git')) return `<span class="f">${esc(r.replace(/^.* b\//, ''))}</span>`; if (r.startsWith('@@')) return '<span> </span>'; return `<span class="${r[0] === '+' ? 'in' : r[0] === '-' ? 'cut' : ''}">${esc(r) || ' '}</span>`; }).join('');
  async function act(what, x) {
    if (busy) return; busy = true; draw(); try { if (what === 'save') { const at = await api.qSave(x.id); fx('plug'); saved(); toast(`Saved to your folder, on ${esc(at)}.`, 8000); } else q = await (what === 'again' ? api.qAgain(x.id) : api.qRemove(x.id)); texts.delete(x.id); } catch (e) { toast(esc(clean(e)), 12000); } busy = false; await show();
  }
  async function show() { try { q = await api.qList(); } catch { /* it is drawn with what there was */ } cmd.value = getCmd(); draw(); }

  const size = () => { text.style.height = 'auto'; text.style.height = `${Math.min(150, text.scrollHeight)}px`; };
  $('#qadd').onsubmit = async (e) => { e.preventDefault(); const t = text.value; if (!t.trim()) { text.focus(); return; } if (!has()) { toast('Open a folder first.'); return; } try { q = await api.qAdd(t); text.value = ''; size(); fx('click'); draw(); } catch (x) { toast(esc(clean(x))); } };
  text.oninput = size; text.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#qadd').requestSubmit(); } };
  $$('button', tries).forEach((b) => { b.onclick = () => { text.value = b.textContent; size(); fx('click'); text.focus(); }; });
  $$('[data-opt] button', view).forEach((b) => { b.onclick = () => { const k = b.closest('[data-opt]').dataset.opt; set[k] = k === 'who' ? b.dataset.v : Number(b.dataset.v); store.set(KEYS[k], set[k]); fx('click'); draw(); }; }); cmd.oninput = () => setCmd(cmd.value, cmd);
  go.onclick = async () => {
    if (busy) return; if (!q.going && !cmd.value.trim()) { cmd.focus(); toast('Type the command that runs your tests.'); return; } busy = true; draw(); try { q = await (q.going ? api.qStop() : api.qStart(cmd.value, set.max, set.hours, set.who)); on = q.items.find((x) => x.state === 'going')?.id ?? on; fx('plug'); } catch (e) { toast(esc(clean(e))); } busy = false; draw();
  };
  api.onQueue((x) => { q = x; if (!view.hidden) draw(); }); return { show, draw, focus: () => text.focus({ preventScroll: true }) };
}
