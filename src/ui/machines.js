// The Machine view: the desktop of the Linux machine, live, and next to it its pods.
import RFB from '@novnc/novnc';

const NAMES = { warlock: 'Warlock', fedora: 'Fedora', redhat: 'Red Hat', ubuntu: 'Ubuntu', debian: 'Debian', alma: 'AlmaLinux' };
export const machinesHtml = `<div class="view" id="v-machines" hidden><div class="mach">
  <section class="desk glass in-up"><header><button class="mname" title="Your machines"></button><small></small><button class="key soft" id="mbig" aria-pressed="false" title="Give the desktop all the room">Bigger</button><button class="key soft" id="moff">Turn off</button></header><div class="glassed"><div class="live"></div><div class="mwait" aria-live="polite"><p></p><div></div></div></div></section>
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
  const v = $('#v-machines'); const live = $('.live', v); const wait = $('.mwait', v); const list = $('.pods ul', v); const form = $('.npod', v); let st = null; let rfb = null; let timer = 0; let linking = false; let shown = false; let sure = null; let sure2 = null; let busy = null; let key = ''; let fails = 0; let drawn = false; let form2 = null; let slow = 0;
  const say = (text, html = '') => { const k = text + html; if (wait.dataset.k !== k) { wait.dataset.k = k; $('p', wait).textContent = text; $('div', wait).innerHTML = html; } wait.hidden = !text; };
  const tell = (e) => toast(esc(clean(e)), 7000);
  const size = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);
  const MEM = (m) => (m ? `${(m.used / 1024).toFixed(1)} of ${Math.round(m.all / 1024)} GB in use` : '');

  function row(p) {
    const b = busy === p.name; if (sure === p.name) return `<li class="sure"><p>Remove <b>${esc(p.name)}</b> and all that is in it?</p><div><button class="btn" data-yes="${p.name}">Remove</button><button class="btn soft" data-no>Keep it</button></div></li>`;
    return `<li class="${p.on ? 'on' : ''}"><i></i><div><b>${esc(p.name)}</b><span>${b ? 'One moment' : `${NAMES[p.distro]}, ${p.on ? (p.mem ? size(p.mem) : 'on') : 'off'}`}</span></div><div class="podacts"><button data-op="${p.on ? 'stop' : 'start'}" data-pod="${p.name}"${b ? ' disabled' : ''}>${p.on ? 'Stop' : 'Start'}</button><button data-ask="${p.name}"${b ? ' disabled' : ''}>Remove</button></div><button class="btn" data-open="${p.name}"${b ? ' disabled' : ''}>Open</button></li>`;
  }
  /** The questions for a machine of your own: its name, your user and your password. */
  function ask2(what) { form2 = what; if (!what) { wait.classList.remove('form'); wait.dataset.k = ''; draw(); return; } live.hidden = true; wait.classList.add('form'); wait.dataset.k = 'form'; wait.hidden = false; $('p', wait).textContent = what.again ? `Type the password you want in ${what.name}.` : 'A Warlock of your own: a whole Linux made on this Mac, with your user and your password.';
    $('div', wait).innerHTML = `<form class="own">${what.again ? '' : `<label><span>Machine</span><input type="text" name="name" value="${esc(what.name)}" maxlength="30" spellcheck="false" autocomplete="off"></label><label><span>Your user</span><input type="text" name="user" value="${esc(what.user)}" maxlength="31" spellcheck="false" autocomplete="off"></label>`}<label><span>Password</span><input type="password" name="pw" maxlength="128" autocomplete="new-password"></label><label><span>Again</span><input type="password" name="pw2" maxlength="128" autocomplete="new-password"></label><small>${what.again ? 'It goes straight into the machine. sadnji does not keep it.' : 'The password goes straight into the machine, and sadnji does not keep it. It downloads about 3 GB and takes 8 to 15 minutes; you can go on working.'}</small><div><button class="key">Make it</button><button class="key soft" type="button" data-back>Cancel</button></div></form>`; $('input', wait).focus(); }
  function draw() {
    if (form2) return; live.hidden = false; if (!st) { say('Looking for your machine'); return; } const on = st.stage === 'ready'; const name = st.on?.name ?? 'Machine'; $('.mname', v).textContent = name; $('.mname', v).disabled = st.stage === 'forging'; if (st.stage !== 'starting') slow = 0; else slow ||= Date.now(); $('.desk small', v).textContent = on ? MEM(st.mem) : ''; $('#moff').hidden = !['ready', 'locked'].includes(st.stage); $('#mbig').hidden = !on; $('.pods', v).hidden = !on || v.classList.contains('big');
    if (st.stage === 'none') { if (st.shut) say('macOS does not let sadnji look in UTM. If your Warlock is there, turn on UTM under sadnji in Automation.', `<button class="key" data-allow>Open Automation</button>${st.can ? '<button class="key soft" data-make>Make a new one</button>' : ''}`); else if (st.can) say('Warlock is a whole Linux on your Mac, with its desktop. Make your own, with your user and your password.', '<button class="key" data-make>Make my Warlock</button>'); else say(st.apple ? 'This copy of sadnji came without Warlock. The one you download from GitHub brings it.' : 'Warlock needs a Mac with an Apple chip.'); }
    else if (st.stage === 'choose') say(sure2 ? `Remove ${sure2} and all that is in it? It cannot be undone.` : st.list.length === 1 ? 'Your Warlock' : 'Which Warlock do you want to use?', sure2 ? `<button class="key" data-forget="${esc(sure2)}">Remove it</button><button class="key soft" data-back>Keep it</button>` : `<ul class="mlist">${st.list.map((m) => `<li><button class="key soft" data-use="${m.id}">${esc(m.name)}</button>${m.own ? `<button class="lnk" data-drop="${esc(m.name)}">Remove</button>` : '<span>UTM</span>'}</li>`).join('')}</ul>${st.can && !st.list.some((m) => m.own) ? '<button class="key" data-make>Make my Warlock</button>' : ''}`);
    else if (st.stage === 'forging') { say(st.forging.name === 'x' ? '' : `Making ${st.forging.name}`, '<div class="forge"><i></i></div><b></b><small>You can go on working. If you close sadnji, it goes on from here when you come back.</small>'); $('.forge i', wait).style.width = `${Math.round((st.forging.part ?? 0) * 100)}%`; $('.forge', wait).classList.toggle('dim', st.forging.part == null); $('b', wait).textContent = st.forging.step + (st.forging.part == null ? '' : `, ${Math.round(st.forging.part * 100)}%`); }
    else if (st.stage === 'halfway') say(`${name} was left halfway.`, `<button class="key" data-goon="${esc(name)}">Go on</button><button class="key soft" data-drop="${esc(name)}">Remove it</button>`);
    else if (st.stage === 'off') say(`${name} is off.`, `<button class="key" data-on>Turn it on</button>${st.list.length > 1 ? '<button class="key soft" data-other>Use another</button>' : ''}`); // the name above also opens the list
    else if (st.stage === 'starting') { const late = Date.now() - slow > 150_000; say(late ? `${name} is taking too long. It may have hung.` : `${name} is starting.`, late ? '<button class="key" data-power2>Turn it off and on</button>' : ''); }
    else if (st.stage === 'locked') say(`sadnji needs a key to get into ${name}. You type your password for that machine once, in a terminal.`, `<label>Your user there <input type="text" id="muser" value="${esc(st.user)}" spellcheck="false" autocomplete="off"></label><button class="key" data-key>Give it the key</button>`);
    else if (!drawn) say(linking || rfb ? 'Turning its desktop on.' : wait.dataset.stay ?? '', wait.dataset.stay && !linking && !rfb ? '<button class="key" data-again>Try again</button>' : ''); else say('');
    if (!on) return; const pods = st.pods ?? []; const making = st.making && !pods.some((p) => p.name === st.making.name && p.on && st.making.step === 'Ready') ? st.making : null; const k = JSON.stringify([pods, making, sure, busy, st.why]);
    if (k !== key) { key = k; const f = document.activeElement?.closest?.('.pods li') && document.activeElement.dataset; list.innerHTML = (making ? `<li class="making"><i></i><div><b>${esc(making.name)}</b><span>${esc(making.step)}</span></div></li>` : '') + pods.filter((p) => p.name !== making?.name).map(row).join('') || `<li class="none"><p>${st.why ? esc(st.why) : 'A pod is a small Linux of its own for one project. What breaks in it stays in it.'}</p></li>`; if (f) $$('.pods button', v).find((b) => ['op', 'pod', 'ask', 'open', 'yes'].every((d) => b.dataset[d] === f[d]))?.focus(); }
    $('.pods small', v).textContent = pods.length ? `${pods.filter((p) => p.on).length} on` : ''; $('#podnew').hidden = !form.hidden || !!making;
  }
  async function look() {
    clearTimeout(timer); const turn = (look.n = (look.n ?? 0) + 1); try { const s = await api.machState(); if (turn !== look.n) return; st = s; } catch (e) { if (!st) say(clean(e)); } if (!shown || form2) return; draw();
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
  const forge = async (what) => { form2 = null; wait.classList.remove('form'); st = { ...st, stage: 'forging', forging: { name: what.name, step: 'Starting', part: null } }; draw(); clearTimeout(timer); timer = setTimeout(look, 1500); try { await api.machForge(what); toast(`${esc(what.name)} is ready. It is yours.`, 9000); fx('plug'); } catch (e) { if (/Type the password/.test(String(e))) { st = null; await look(); ask2({ name: what.name, again: true }); return; } tell(e); } st = null; if (shown) { draw(); look(); } };
  wait.addEventListener('submit', (e) => { e.preventDefault(); const f = e.target.elements; if (f.pw.value !== f.pw2.value) { toast('The two passwords are not the same.'); f.pw2.focus(); return; } if (f.pw.value.length < 8) { toast('The password needs at least 8 characters.'); f.pw.focus(); return; } forge({ name: form2.again ? form2.name : f.name.value.trim(), user: form2.again ? undefined : f.user.value.trim(), password: f.pw.value }); });
  const choose = async () => { hang(); clearTimeout(timer); look.n = (look.n ?? 0) + 1; delete wait.dataset.stay; try { st = { ...st, stage: 'choose', list: await api.machList() }; } catch (x) { tell(x); } draw(); };
  v.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (b.classList.contains('mname')) { sure2 = null; if (form2) ask2(null); if (st?.stage === 'choose') { st = null; draw(); look(); } else choose(); return; } if ('make' in d) { hang(); ask2({ name: st.list.some((m) => m.name === 'warlock') ? 'warlock-2' : 'warlock', user: st.me ?? 'me' }); return; } if ('back' in d) { sure2 = null; ask2(null); if (!st || st.stage !== 'choose') look(); return; }
    if (d.drop) { sure2 = d.drop; clearTimeout(timer); st = { ...st, stage: 'choose' }; draw(); return; } if (d.forget) { b.disabled = true; sure2 = null; try { await api.machForget(d.forget); } catch (x) { tell(x); } st = null; draw(); look(); return; } if (d.goon) { if (st.needs) ask2({ name: d.goon, again: true }); else forge({ name: d.goon }); return; } if ('power2' in d) { b.disabled = true; slow = Date.now(); try { await api.machAgain(); } catch (x) { tell(x); } draw(); look(); return; }
    if ('allow' in d) { api.machAllow(); return; } if (d.use) { try { await api.machUse(d.use); } catch (x) { tell(x); } st = null; draw(); look(); } else if ('other' in d) choose();
    else if ('on' in d) { fx('plug'); b.disabled = true; try { await api.machPower(true); } catch (x) { tell(x); } st = { ...st, stage: 'starting' }; draw(); look(); } else if ('again' in d) { delete wait.dataset.stay; fails = 0; look(); }
    else if ('key' in d) { const user = $('#muser').value.trim(); try { await api.machUse(st.on.id, user); term('unlock'); } catch (x) { tell(x); } } else if (d.open) { fx('click'); term('pod', d.open); } else if (d.op) act(d.pod, () => api.machPod(d.op, d.pod));
    else if (d.ask) { sure = d.ask; draw(); $('[data-no]', list)?.focus(); } else if ('no' in d) { sure = null; draw(); } else if (d.yes) { sure = null; act(d.yes, () => api.machPod('remove', d.yes)); }
  });
  $('#moff').onclick = async () => { const b = $('#moff'); if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Turn it off?'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Turn off'; }, 4000); return; } b.dataset.sure = ''; b.textContent = 'Turn off'; hang(); try { await api.machPower(false); toast('It is shutting down. What was running in its pods stops too.'); } catch (e) { tell(e); } st = null; draw(); setTimeout(look, 1500); };
  $('#mbig').onclick = () => { const big = v.classList.toggle('big'); $('#mbig').setAttribute('aria-pressed', String(big)); $('#mbig').textContent = big ? 'Show pods' : 'Bigger'; draw(); };
  $('#podnew').onclick = () => { form.hidden = false; draw(); $('#podname').focus(); }; $('#podx').onclick = () => { form.hidden = true; draw(); };
  form.onsubmit = async (e) => { e.preventDefault(); const name = $('#podname').value.trim(); if (!name) { $('#podname').focus(); return; } const distro = $('input[name=distro]:checked', form).value; try { await api.machCheck(name); } catch (x) { tell(x); return; } $('.toast')?.remove(); form.hidden = true; form.reset(); st = { ...st, making: { name, distro, step: 'Starting' } }; draw(); try { await api.machMake({ name, distro }); toast(`${esc(name)} is ready.`); fx('plug'); } catch (x) { tell(x); } look(); };
  api.onForging((m) => { if (st && !form2) { st = { ...st, stage: 'forging', forging: m }; if (shown) draw(); } });
  api.onMaking((m) => { if (st) { st = { ...st, making: m }; if (shown) draw(); } });
  return { show() { shown = true; fails = 0; delete wait.dataset.stay; draw(); look(); }, hide() { shown = false; clearTimeout(timer); hang(); sure = null; sure2 = null; if (form2) ask2(null); }, get on() { return shown; } };
}
