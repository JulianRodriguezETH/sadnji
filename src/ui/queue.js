// The queue view: what is waiting, what is being built, and what was ready in the morning.
const LIMITS = [3, 5, 10, 50];
const MARK = { waiting: 'Waiting', going: 'Working', done: 'Ready', check: 'Look at it', failed: 'Failed' };

export const queueHtml = `<div class="view" id="v-queue" hidden><p class="say" aria-live="polite"></p><section class="qs glass in-up" hidden><ol class="jobs"></ol><article class="job" tabindex="0"></article></section>
  <div class="dock"><form class="glass in-up" id="qadd"><textarea rows="1" aria-label="Task" placeholder="What should they build? Paste a list to add several" spellcheck="false"></textarea><button class="key soft">Add</button></form>
    <div class="row"><button class="key" id="qgo">Start</button><button class="key soft" id="qmax" title="How many tasks to do before it stops"></button><label class="tests"><span>Tested with</span><input type="text" id="qcmd" aria-label="Test command" placeholder="npm test" spellcheck="false"></label></div></div></div>`;

export function queueView({ api, $, $$, esc, clean, toast, speak, fx, kilo, store, getCmd, setCmd, has, saved }) {
  const view = $('#v-queue'); const say = $('.say', view); const box = $('.qs', view); const list = $('.jobs', view); const one = $('.job', view); const text = $('#qadd textarea'); const go = $('#qgo'); const max = $('#qmax'); const cmd = $('#qcmd');
  let q = { going: false, items: [] }; let on = null; let shown = ''; let n = store.get('night', 5); if (!LIMITS.includes(n)) n = 5; let busy = false; const texts = new Map();
  const hour = (t) => new Date(t).toLocaleString('en', { ...(new Date(t).toDateString() === new Date().toDateString() ? {} : { weekday: 'short' }), hour: 'numeric', minute: '2-digit' });
  const long = (ms) => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 5_400_000 ? `${Math.round(ms / 60_000)} min` : `${(ms / 3_600_000).toFixed(1)} h`); const count = (s) => q.items.filter((x) => x.state === s).length;

  function title() {
    const w = count('waiting'); const d = count('done'); const c = count('check') + count('failed'); const now = q.items.find((x) => x.state === 'going');
    if (q.elsewhere) return 'The queue is working on another project.'; if (now) return now.until ? `${now.now} until ${hour(now.until)}. It carries on by itself.` : `${now.now}.${w ? ` ${w} more to go.` : ''}`;
    if (q.why) return 'It stopped: two tasks failed the same way.'; if (d || c) return [d && `${d} ready.`, c && `${c} to look at.`, w && `${w} waiting.`].filter(Boolean).join(' '); return w ? `${w} waiting. Start them and leave.` : 'Leave them work for the night.';
  }
  function draw() {
    speak(title(), false, say); box.hidden = !q.items.length; go.textContent = q.going ? 'Stop' : 'Start'; go.disabled = busy || (!q.going && !count('waiting')); max.textContent = n === 50 ? 'All of them' : `Up to ${n}`; max.hidden = cmd.parentElement.hidden = q.going;
    if (!q.items.some((x) => x.id === on)) on = (q.items.find((x) => x.state === 'going') ?? q.items.find((x) => ['done', 'check', 'failed'].includes(x.state)) ?? q.items[0])?.id ?? null;
    const rows = q.items.map((x) => `<li><button data-job="${x.id}" class="${x.state}" aria-pressed="${x.id === on}"><i></i><span>${esc(x.title)}</span><small>${MARK[x.state]}</small></button></li>`).join(''); if (list.dataset.k !== rows) { const top = list.scrollTop; list.dataset.k = rows; list.innerHTML = rows; list.scrollTop = top; $$('[data-job]', list).forEach((b) => { b.onclick = () => { fx('click'); on = b.dataset.job; draw(); }; }); }
    detail();
  }
  function detail() {
    const x = q.items.find((y) => y.id === on); if (!x) { one.innerHTML = ''; shown = ''; return; } const diff = texts.get(x.id); const key = JSON.stringify([x, diff?.length, busy]); if (shown === key) return; const same = shown.includes(`"${x.id}"`); const top = one.scrollTop; shown = key;
    const facts = [x.ms && ['done', 'check', 'failed'].includes(x.state) && long(x.ms), x.tokens && `${kilo(x.tokens)} tokens`, x.branch].filter(Boolean).join(', ');
    one.innerHTML = `<h3>${esc(x.text)}</h3>${x.note || x.now ? `<p>${esc(x.note || x.now)}</p>` : ''}${x.state === 'failed' && q.why ? '<p>Fix that and start it again.</p>' : ''}${facts ? `<p class="facts">${esc(facts)}</p>` : ''}
      <div class="row">${x.branch ? `<button class="key" data-q="save"${busy ? ' disabled' : ''}>Save to my folder</button>` : ''}${x.state === 'failed' || x.state === 'check' ? '<button class="key soft" data-q="again">Try again</button>' : ''}${x.state !== 'going' ? `<button class="key soft" data-q="remove">${x.branch ? 'Discard' : 'Remove'}</button>` : ''}</div>
      ${x.rulings?.length ? `<ul class="laws">${x.rulings.map((r) => `<li class="${r.judge}"><b class="${r.keep ? '' : 'out'}">${r.keep ? 'Counts' : 'Dropped'}</b>${esc(r.name)}${r.why ? `<em>${esc(r.why)}</em>` : ''}</li>`).join('')}</ul>` : ''}${diff ? `<pre>${paint(diff)}</pre>` : ''}`;
    one.scrollTop = same ? top : 0; $$('[data-q]', one).forEach((b) => { b.onclick = () => act(b.dataset.q, x); });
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
  max.onclick = () => { n = LIMITS[(LIMITS.indexOf(n) + 1) % LIMITS.length]; store.set('night', n); fx('click'); draw(); }; cmd.oninput = () => setCmd(cmd.value, cmd);
  go.onclick = async () => {
    if (busy) return; if (!q.going && !cmd.value.trim()) { cmd.focus(); toast('Type the command that runs your tests.'); return; } busy = true; draw(); try { q = await (q.going ? api.qStop() : api.qStart(cmd.value, n)); fx('plug'); } catch (e) { toast(esc(clean(e))); } busy = false; draw();
  };
  api.onQueue((x) => { q = x; if (!view.hidden) draw(); }); return { show, focus: () => text.focus({ preventScroll: true }) };
}
