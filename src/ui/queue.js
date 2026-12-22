// A whole project, built from the file that says what it is. It lives in the shared terminal: a bar of lava fills up as it gets done.
import { lava } from './lava.js';
const MARK = { waiting: 'Waiting', going: 'Building', done: 'Done', check: 'Look at it', failed: 'Failed' }; const NAMES = { claude: 'Claude', codex: 'Codex' };
export const queueHtml = `<section class="work" hidden>
    <div class="bar" role="progressbar" aria-label="How much of the project is done" aria-valuemin="0" aria-valuemax="100"><canvas></canvas><div class="marks"></div><b class="pct"></b><span class="sum"></span><button type="button" class="see" aria-expanded="false" aria-label="See the parts" title="See the parts"></button></div>
    <div class="qset"><p class="now" aria-live="polite"></p><button class="key soft" id="qclear"></button><button class="key" id="qsave">Save to my folder</button><button class="key" id="qgo"></button></div>
    <form class="asks" hidden><div class="list"></div><div class="row"><button class="key">Build it with these answers</button></div></form>
    <div class="qs" hidden><ol class="jobs"></ol><article class="job" tabindex="0"></article></div></section>`;

export function queueView({ api, $, $$, esc, clean, toast, fx, getCmd, getLead, calm, fresh, saved, changed }) {
  const view = $('.work'); const pair = view.closest('.pair'); const say = $('.now', view); const box = $('.qs', view); const list = $('.jobs', view); const one = $('.job', view); const go = $('#qgo'); const bar = $('.bar', view); const pct = $('.pct', view); const sum = $('.sum', view); const marks = $('.marks', view); const keep = $('#qsave'); const wipe = $('#qclear'); const see = $('.see', view); let wide = false; let put = null;
  const melt = lava($('canvas', bar), calm); let q = { going: false, plan: null }; let on = null; let held = false; let shown = ''; let busy = false; let sure = 0; const texts = new Map(); const how = () => ({ cmd: getCmd(), lead: getLead() });
  const hour = (t) => new Date(t).toLocaleString('en', { ...(new Date(t).toDateString() === new Date().toDateString() ? {} : { weekday: 'short' }), hour: 'numeric', minute: '2-digit' });
  const long = (ms) => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 5_400_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 3_600_000).toFixed(1)} h`);
  const now = () => q.plan?.parts.find((x) => x.state === 'going');

  function title() {
    const p = q.plan; const x = now(); if (!p) return q.elsewhere ? `They are building ${q.elsewhere}. Go to that project to see it.` : '';
    if (q.going) { const until = x?.until ?? p.until; if (until) return `${x?.now ?? 'It is out of usage'} until ${hour(until)}. It carries on by itself.`; if (x) return `${x.now}: ${x.title}`; return p.now ? `${p.now}.` : 'Getting ready.'; }
    if (p.ask) return `${p.name} needs a little more to start.`; if (p.state === 'done') return p.saved ? 'Finished, and in your folder.' : p.branch ? 'Finished. Save it to your folder.' : 'All of it is already there.'; return p.why || (p.parts.length ? 'It is waiting.' : `Ready to read ${p.name}.`);
  }
  function draw() {
    const p = q.plan; view.hidden = !p && !q.elsewhere; bar.hidden = !p; const t = title(); if (say.textContent !== t) say.textContent = say.title = t; say.classList.toggle('bad', !!p?.why && !q.going);
    const open = !!p && (!!p.ask || (wide && p.parts.length > 0)); box.hidden = !open || !!p?.ask; pair.classList.toggle('peeking', open); see.setAttribute('aria-expanded', open); see.hidden = !p?.parts.length || !!p.ask;
    const f = p?.percent ?? 0; pct.textContent = `${f}%`; bar.setAttribute('aria-valuenow', f); bar.style.setProperty('--f', f / 100); melt.set(p ? Math.max(0.012, f / 100) : 0.02, q.going); bar.classList.toggle('hot', q.going);
    const all = p?.parts.reduce((n, x) => n + x.size, 0) || 1; let at = 0; const m = p?.parts.slice(0, -1).map((x) => { at += x.size; return `<i style="left:${((at / all) * 100).toFixed(2)}%"></i>`; }).join('') ?? ''; if (marks.dataset.k !== m) { marks.dataset.k = m; marks.innerHTML = m; }
    go.textContent = q.going ? 'Stop' : p?.parts.some((x) => x.tip) ? 'Continue' : 'Build it'; go.hidden = !p || !!p.ask || p.state === 'done'; questions(); go.disabled = busy;
    keep.hidden = !p?.branch || q.going; keep.disabled = busy; keep.classList.toggle('soft', p?.state !== 'done'); wipe.hidden = !p || q.going; wipe.textContent = Date.now() < sure ? 'Discard all of it?' : p?.branch ? 'Discard' : 'Close';
    const parts = p?.parts ?? []; if (!held || !parts.some((x) => x.id === on)) { held = false; on = (now() ?? parts.find((x) => ['check', 'failed'].includes(x.state)) ?? (q.going || p?.state !== 'done' ? parts.find((x) => x.state === 'waiting') : null) ?? parts.findLast((x) => x.tip) ?? parts[0])?.id ?? null; }
    const html = parts.map((x) => `<li><button data-job="${x.id}" class="${x.state}${x.was ? ' was' : ''}" aria-pressed="${x.id === on}"><i></i><span>${esc(x.title)}</span><small>${x.was ? 'There already' : MARK[x.state]}</small></button></li>`).join(''); if (list.dataset.k !== html) { const top = list.scrollTop; list.dataset.k = html; list.innerHTML = html; list.scrollTop = top; $$('[data-job]', list).forEach((b) => { b.onclick = () => { fx('click'); on = b.dataset.job; held = on !== now()?.id; draw(); }; }); if (!held) { const b = $('[aria-pressed=true]', list); if (b && (b.offsetTop < list.scrollTop || b.offsetTop + 44 > list.scrollTop + list.clientHeight)) list.scrollTop = b.offsetTop - list.clientHeight / 2; } }
    tick(); if (open) detail(); seen(); changed(q);
  }
  const seen = () => { const v = !view.hidden && !bar.hidden && !pair.hidden && !$('#v-terms').hidden; melt.show(v); return v; };
  see.onclick = () => { wide = !wide; fx('click'); draw(); };
  // The file was not enough: what is missing is asked here, with an answer already chosen for each one
  const form = $('.asks', view);
  function questions() {
    const a = q.plan?.ask; form.hidden = !a; $('.asks button.key', view).disabled = busy; const k = a ? JSON.stringify(a) : ''; if (form.dataset.k === k) return; form.dataset.k = k; if (!a) return;
    $('.list', form).innerHTML = `<p>${esc(a.why)}</p>${a.list.map((x, i) => `<fieldset><legend>${esc(x.q)}</legend>${x.options.map((o, j) => `<label><input type="radio" name="a${i}" value="${esc(o)}"${j ? '' : ' checked'}><span>${esc(o)}</span></label>`).join('')}<input type="text" data-own="${i}" aria-label="Your own answer" placeholder="${x.options.length ? 'Or write your own answer' : 'Write your answer'}" maxlength="2000"></fieldset>`).join('')}`;
    $$('[data-own]', form).forEach((t) => { t.oninput = () => t.parentElement.classList.toggle('mine', !!t.value.trim()); }); $$('input[type=radio]', form).forEach((r) => { r.onchange = () => { const t = $('[data-own]', r.closest('fieldset')); t.value = ''; t.oninput(); fx('click'); }; });
  }
  form.onsubmit = (e) => { e.preventDefault(); const list = $$('fieldset', form).map((f) => $('[data-own]', f).value.trim() || $('input[type=radio]:checked', f)?.value || ''); act(() => api.qAnswer(list, how())); };
  function tick() { // the clock, and how much is left judging by the parts before
    const p = q.plan; if (!p) return; const x = now(); const past = p.parts.filter((y) => y.state === 'done' && y.ms); const size = past.reduce((a, y) => a + y.size, 0); const each = size ? past.reduce((a, y) => a + y.ms, 0) / size : 0; const run = x?.at ? Date.now() - x.at : 0;
    const left = q.going && each ? p.parts.filter((y) => y.state === 'waiting').reduce((a, y) => a + y.size, 0) * each + (x ? Math.max(each * x.size * 0.15, each * x.size - run) : 0) : 0; const done = p.parts.filter((y) => y.state === 'done').length;
    const t = [p.parts.length ? `${done} of ${p.parts.length} parts` : p.name, left && !x?.until && `about ${long(left)} left`].filter(Boolean).join(', '); if (sum.dataset.k !== t + p.why) { sum.dataset.k = t + p.why; sum.textContent = t; }
  }
  setInterval(() => { if (q.going && !document.hidden && seen()) tick(); if (sure && Date.now() > sure) { sure = 0; draw(); } }, 1000);
  const IS = { on: 'Working', done: 'Finished', out: 'Dropped out', rest: 'Out of usage, it waits' };
  function detail() {
    const x = q.plan?.parts.find((y) => y.id === on); if (!x) { one.innerHTML = ''; shown = ''; return; } const diff = texts.get(x.tip); const key = JSON.stringify([{ ...x, tokens: 0, acts: 0 }, diff?.length, busy, q.going]); if (shown === key) return; const same = shown.includes(`"${x.id}"`); const top = one.scrollTop; shown = key;
    one.innerHTML = `<h3>${esc(x.title)}</h3>${x.state === 'going' ? '' : x.note ? `<p>${esc(x.note)}</p>` : ''}
      ${x.state === 'going' && x.team ? `<ul class="team">${Object.entries(x.team).map(([a, t]) => `<li class="${a} ${t.is}"><i></i><b>${NAMES[a]}</b><span>${esc(t.is === 'on' && t.at ? t.at : x.step > 0 && t.is === 'on' ? IS.done : IS[t.is] ?? '')}</span></li>`).join('')}</ul>` : ''}
      ${!q.going && x.state === 'check' ? `<div class="row"><button class="key" data-q="again"${busy ? ' disabled' : ''}>Try again</button><button class="key soft" data-q="accept"${busy ? ' disabled' : ''}>Use it as it is</button></div>` : ''}
      ${x.what ? `<p class="brief">${esc(x.what)}</p>` : ''}${x.tip && x.state !== 'going' ? (diff ? `<pre>${paint(diff)}</pre>` : '<button class="code1" data-code>See the code</button>') : ''}`;
    one.scrollTop = same ? top : 0; $$('[data-q]', one).forEach((b) => { b.onclick = () => act(() => (b.dataset.q === 'again' ? api.qStart(how()) : api.qAccept(how()))); }); tick();
const c = $('[data-code]', one); if (c) c.onclick = () => { fx('click'); api.qDiff(x.id).then((t) => { texts.set(x.tip, t); detail(); }).catch((e) => toast(esc(clean(e)))); };
  }
  const paint = (t) => t.split('\n').slice(0, 3000).map((r) => { if (/^(index |--- |\+\+\+ |new file|deleted file|similarity)/.test(r)) return ''; if (r.startsWith('diff --git')) return `<span class="f">${esc(r.replace(/^.* b\//, ''))}</span>`; if (r.startsWith('@@')) return '<span> </span>'; return `<span class="${r[0] === '+' ? 'in' : r[0] === '-' ? 'cut' : ''}">${esc(r) || ' '}</span>`; }).join('');
  async function act(f, sound = 'plug') { if (busy) return false; busy = true; draw(); let ok = true; try { const x = await f(); if (x?.fresh) { fresh(x.fresh); ok = null; } else if (x) q = x; held = false; fx(sound); } catch (e) { ok = false; toast(esc(clean(e)), 8000); } busy = false; draw(); return ok; }
  /** Builds what these files say, from nothing. True when it began, null when the folder needs a starting point first. */
  const open = (ids) => act(async () => { wide = false; return api.qOpen(ids, how()); });
  async function show() { try { q = await api.qList(); } catch { /* it is drawn with what there was */ } draw(); }

  go.onclick = () => act(() => (q.going ? api.qStop() : api.qStart(how())));
  keep.onclick = () => act(async () => { const at = await api.qSave(); saved(); toast(`Saved to your folder, on ${esc(at)}.`, 8000); return api.qList(); });
  wipe.onclick = () => { if (q.plan?.branch && Date.now() >= sure) { sure = Date.now() + 3500; draw(); return; } sure = 0; act(() => api.qClear(), 'click'); };
  for (const x of [pair, $('#v-terms')]) new MutationObserver(seen).observe(x, { attributes: true, attributeFilter: ['hidden'] });
  api.onQueue((x) => { q = x; draw(); });
  return { show, open, warm: () => melt.warm(), hide: () => { put = q.plan?.id ?? null; }, holds: () => !!q.plan && (q.going || !!q.plan.ask || (!q.plan.saved && put !== q.plan.id)), busy: () => q.going || !!q.plan?.ask, unsaved: () => !!q.plan?.branch };
}
