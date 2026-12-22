// The Machine view: the desktop of the Linux machine, live, and next to it its pods.
import RFB from '@novnc/novnc';

const NAMES = { warlock: 'Warlock', fedora: 'Fedora', redhat: 'Red Hat', ubuntu: 'Ubuntu', debian: 'Debian', alma: 'AlmaLinux' };
export const machinesHtml = `<div class="view" id="v-machines" hidden><div class="mach">
  <section class="desk glass in-up"><header><span class="mname"></span><small></small><button class="key soft" id="mbig" aria-pressed="false" title="Give the desktop all the room">Bigger</button><button class="key soft" id="moff">Turn off</button></header><div class="glassed"><div class="live"></div><div class="mwait" aria-live="polite"><p></p><div></div></div></div></section>
  <aside class="pods glass in-up"><header><span>Pods</span><small></small></header><ul></ul>
    <form class="npod" hidden><label><span>Name</span><input type="text" id="podname" placeholder="bank-api" maxlength="30" autocomplete="off" spellcheck="false"></label><fieldset><legend>Linux</legend>${Object.entries(NAMES).map(([k, n], i) => `<label><input type="radio" name="distro" value="${k}"${i ? '' : ' checked'}><span>${n}</span></label>`).join('')}</fieldset><div><button class="key">Make it</button><button class="key soft" type="button" id="podx">Cancel</button></div></form>
    <button class="key" id="podnew">New pod</button></aside></div></div>`;

/** noVNC wants a WebSocket. This is one that goes through the app instead of the network. */
class Pipe {
  constructor(port) {
    Object.assign(this, { port, readyState: 0, binaryType: 'arraybuffer', protocol: '', onopen: null, onmessage: null, onclose: null, onerror: null });
    port.onmessage = ({ data }) => { if (data.open) { this.readyState = 1; this.onopen?.({}); } else if (data.bytes) this.onmessage?.({ data: data.bytes.buffer }); else if (this.readyState !== 3) { this.why = data.why; this.readyState = 3; this.onclose?.({ code: 1000, reason: '', wasClean: true }); } };
  }
  send(x) { this.port.postMessage({ bytes: new Uint8Array(x) }); }
  close() { if (this.readyState === 3) return; this.port.postMessage({ close: true }); this.readyState = 3; setTimeout(() => { this.port.close(); this.onclose?.({ code: 1000, reason: '', wasClean: true }); }, 0); } // noVNC expects the end to come later, not inside the call
}

/** Asks for the desktop and waits for the port it comes through. */
async function screenOf(api, scale) {
  let got; const port = new Promise((ok) => { got = (e) => { if (e.source === window && e.data === 'sadnji:screen' && e.ports[0]) ok(e.ports[0]); }; window.addEventListener('message', got); });
  try { return await api.machScreen(scale) ?? await port; } finally { window.removeEventListener('message', got); }
}

export function machinesView({ api, $, $$, esc, clean, toast, fx, term, seen }) {
  const v = $('#v-machines'); const live = $('.live', v); const wait = $('.mwait', v); const list = $('.pods ul', v); const form = $('.npod', v); let st = null; let rfb = null; let timer = 0; let linking = false; let shown = false; let sure = null; let busy = null; let key = ''; let fails = 0; let drawn = false;
  const say = (text, html = '') => { const k = text + html; if (wait.dataset.k !== k) { wait.dataset.k = k; $('p', wait).textContent = text; $('div', wait).innerHTML = html; } wait.hidden = !text; };
  const tell = (e) => toast(esc(clean(e)), 7000);
  const size = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
  const MEM = (m) => (m ? `${(m.used / 1024).toFixed(1)} of ${Math.round(m.all / 1024)} GB in use` : '');

  function row(p) {
    const b = busy === p.name; if (sure === p.name) return `<li class="sure"><p>Remove <b>${esc(p.name)}</b> and all that is in it?</p><div><button class="btn" data-yes="${p.name}">Remove</button><button class="btn soft" data-no>Keep it</button></div></li>`;
    return `<li class="${p.on ? 'on' : ''}"><i></i><div><b>${esc(p.name)}</b><span>${b ? 'One moment' : `${NAMES[p.distro]}, ${p.on ? (p.mem ? size(p.mem) : 'on') : 'off'}`}</span></div><div class="podacts"><button data-op="${p.on ? 'stop' : 'start'}" data-pod="${p.name}"${b ? ' disabled' : ''}>${p.on ? 'Stop' : 'Start'}</button><button data-ask="${p.name}"${b ? ' disabled' : ''}>Remove</button></div><button class="btn" data-open="${p.name}"${b ? ' disabled' : ''}>Open</button></li>`;
  }
  function draw() {
    if (!st) { say('Looking for your machine'); return; } const on = st.stage === 'ready'; const name = st.on?.name ?? 'Machine'; $('.mname', v).textContent = name; $('.desk small', v).textContent = on ? MEM(st.mem) : ''; $('#moff').hidden = !['ready', 'locked'].includes(st.stage); $('#mbig').hidden = !on; $('.pods', v).hidden = !on || v.classList.contains('big');
    if (st.stage === 'none') say('Machine runs a whole Linux on your Mac, with its desktop, using UTM. UTM is free.', '<button class="key" data-get>Get UTM</button>');
    else if (st.stage === 'choose') say(st.list.length ? 'Which one do you want to use?' : 'UTM has no machines yet. Make one there and it shows up here.', st.list.map((m) => `<button class="key soft" data-use="${m.id}">${esc(m.name)}</button>`).join(''));
    else if (st.stage === 'off') say(`${name} is off.`, `<button class="key" data-on>Turn it on</button>${st.list.length > 1 ? '<button class="key soft" data-other>Use another</button>' : ''}`);
    else if (st.stage === 'starting') say(`${name} is starting.`);
    else if (st.stage === 'locked') say(`sadnji needs a key to get into ${name}. You type your password for that machine once, in a terminal.`, `<label>Your user there <input type="text" id="muser" value="${esc(st.user)}" spellcheck="false" autocomplete="off"></label><button class="key" data-key>Give it the key</button>`);
    else if (!drawn) say(linking || rfb ? 'Turning its desktop on.' : wait.dataset.stay ?? '', wait.dataset.stay && !linking && !rfb ? '<button class="key" data-again>Try again</button>' : ''); else say('');
    if (!on) return; const pods = st.pods ?? []; const making = st.making && !pods.some((p) => p.name === st.making.name && p.on && st.making.step === 'Ready') ? st.making : null; const k = JSON.stringify([pods, making, sure, busy, st.why]);
    if (k !== key) { key = k; const f = document.activeElement?.closest?.('.pods li') && document.activeElement.dataset; list.innerHTML = (making ? `<li class="making"><i></i><div><b>${esc(making.name)}</b><span>${esc(making.step)}</span></div></li>` : '') + pods.filter((p) => p.name !== making?.name).map(row).join('') || `<li class="none"><p>${st.why ? esc(st.why) : 'A pod is a small Linux of its own for one project. What breaks in it stays in it.'}</p></li>`; if (f) $$('.pods button', v).find((b) => ['op', 'pod', 'ask', 'open', 'yes'].every((d) => b.dataset[d] === f[d]))?.focus(); }
    $('.pods small', v).textContent = pods.length ? `${pods.filter((p) => p.on).length} on` : ''; $('#podnew').hidden = !form.hidden || !!making;
  }
  async function look() {
    clearTimeout(timer); const turn = (look.n = (look.n ?? 0) + 1); try { const s = await api.machState(); if (turn !== look.n) return; st = s; } catch (e) { if (!st) say(clean(e)); } if (!shown) return; draw();
    if (st?.stage === 'ready' && !rfb && !linking && !wait.dataset.stay) connect(); if (st && st.stage !== 'ready' && rfb) hang(); timer = setTimeout(look, st?.stage === 'starting' ? 1500 : 5000);
  }
  const dpr = () => (devicePixelRatio >= 1.5 ? 2 : 1);
  function hang() { const r = rfb; rfb = null; drawn = false; try { r?.disconnect(); } catch { /* it was gone */ } live.innerHTML = ''; }
  async function connect() {
    linking = true; drawn = false; delete wait.dataset.stay; draw(); let port; try { port = await screenOf(api, dpr()); } catch (e) { linking = false; wait.dataset.stay = clean(e); draw(); return; } linking = false; if (!shown || !port) { port?.postMessage({ close: true }); return; }
    if (port.demo) { live.innerHTML = port.demo; drawn = true; draw(); return; } const k = dpr(); const pipe = new Pipe(port); const r = new RFB(live, pipe, {}); rfb = r;
    // Two dots for each point on a Retina screen, so letters are as sharp as the rest of the app
    r._screenSize = () => { const b = r._screen.getBoundingClientRect(); return { w: Math.round(b.width * k), h: Math.round(b.height * k) }; }; r._updateScale = () => { r._display.scale = 1 / k; r._fixScrollbars(); };
    r.background = 'transparent'; r.resizeSession = true; r.qualityLevel = 8; r.compressionLevel = 1; r.showDotCursor = false;
    r.addEventListener('connect', () => { fails = 0; r._updateScale(); r._requestRemoteResize(); setTimeout(() => { if (rfb !== r) return; drawn = true; draw(); r.focus({ preventScroll: true }); seen?.(); }, 900); });
    r.addEventListener('clipboard', (e) => api.clip(e.detail.text)); r.addEventListener('disconnect', () => { if (rfb !== r) return; rfb = null; drawn = false; live.innerHTML = ''; fails++; if (fails > 2 || pipe.why) wait.dataset.stay = pipe.why || 'The desktop closed.'; draw(); if (shown && !wait.dataset.stay) timer = setTimeout(look, 800); }); draw();
  }
  // On a Mac you copy and paste with Command; Linux understands Insert everywhere, in its terminal too
  live.addEventListener('keydown', async (e) => {
    if (!rfb) return; if (e.metaKey && /^[1-6]$/.test(e.key)) { e.stopPropagation(); e.preventDefault(); window.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, metaKey: true })); return; } if (!e.metaKey || e.ctrlKey || e.altKey) return; const what = { c: 'c', v: 'v', x: 'x', a: 'a', z: 'z', s: 's', f: 'f', t: 't', w: 'w' }[e.key.toLowerCase()]; if (!what) return; e.stopPropagation(); e.preventDefault();
    const r = rfb; const press = (mod, name, sym, code) => { r.sendKey(0xffeb, 'MetaLeft', false); r.sendKey(...mod, true); r.sendKey(sym, code); r.sendKey(...mod, false); }; const ctrl = [0xffe3, 'ControlLeft']; const shift = [0xffe1, 'ShiftLeft'];
    if (what === 'v') { const t = await api.clip().catch(() => ''); if (t) r.clipboardPasteFrom(t); setTimeout(() => press(shift, '', 0xff63, 'Insert'), 60); } else if (what === 'c') press(ctrl, '', 0xff63, 'Insert'); else press(ctrl, '', what.charCodeAt(0), `Key${what.toUpperCase()}`);
  }, true);

  const act = async (name, f) => { busy = name; key = ''; draw(); try { await f(); } catch (e) { tell(e); } busy = null; key = ''; await look(); };
  v.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if ('get' in d) window.open('https://mac.getutm.app'); else if (d.use) { try { await api.machUse(d.use); } catch (x) { tell(x); } st = null; draw(); look(); } else if ('other' in d) { st = { ...st, stage: 'choose' }; clearTimeout(timer); draw(); }
    else if ('on' in d) { fx('plug'); b.disabled = true; try { await api.machPower(true); } catch (x) { tell(x); } st = { ...st, stage: 'starting' }; draw(); look(); } else if ('again' in d) { delete wait.dataset.stay; fails = 0; look(); }
    else if ('key' in d) { const user = $('#muser').value.trim(); try { await api.machUse(st.on.id, user); term('unlock'); } catch (x) { tell(x); } } else if (d.open) { fx('click'); term('pod', d.open); } else if (d.op) act(d.pod, () => api.machPod(d.op, d.pod));
    else if (d.ask) { sure = d.ask; draw(); $('[data-no]', list)?.focus(); } else if ('no' in d) { sure = null; draw(); } else if (d.yes) { sure = null; act(d.yes, () => api.machPod('remove', d.yes)); }
  });
  $('#moff').onclick = async () => { const b = $('#moff'); if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Turn it off?'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Turn off'; }, 4000); return; } b.dataset.sure = ''; b.textContent = 'Turn off'; hang(); try { await api.machPower(false); toast('It is shutting down. What was running in its pods stops too.'); } catch (e) { tell(e); } st = null; draw(); setTimeout(look, 1500); };
  $('#mbig').onclick = () => { const big = v.classList.toggle('big'); $('#mbig').setAttribute('aria-pressed', String(big)); $('#mbig').textContent = big ? 'Show pods' : 'Bigger'; draw(); };
  $('#podnew').onclick = () => { form.hidden = false; draw(); $('#podname').focus(); }; $('#podx').onclick = () => { form.hidden = true; draw(); };
  form.onsubmit = async (e) => { e.preventDefault(); const name = $('#podname').value.trim(); if (!name) { $('#podname').focus(); return; } const distro = $('input[name=distro]:checked', form).value; try { await api.machCheck(name); } catch (x) { tell(x); return; } $('.toast')?.remove(); form.hidden = true; form.reset(); st = { ...st, making: { name, distro, step: 'Starting' } }; draw(); try { await api.machMake({ name, distro }); toast(`${esc(name)} is ready.`); fx('plug'); } catch (x) { tell(x); } look(); };
  api.onMaking((m) => { if (st) { st = { ...st, making: m }; if (shown) draw(); } });
  return { show() { shown = true; fails = 0; delete wait.dataset.stay; draw(); look(); }, hide() { shown = false; clearTimeout(timer); hang(); sure = null; }, get on() { return shown; } };
}
