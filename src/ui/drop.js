// Drop or paste a picture and see the picture, not "[Image #3]".
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const weigh = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** A light copy to show on screen. Null when the browser cannot open that format. */
async function look(file) {
  if (file.type === 'image/svg+xml' && file.size < 1e6) return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ok(null); r.readAsDataURL(file); });
  if (!file.type.startsWith('image/')) return null;
  try { const b = await createImageBitmap(file); const k = Math.min(1, 1600 / Math.max(b.width, b.height)); const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k)); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); b.close(); return c.toDataURL('image/webp', 0.86); } catch { return null; }
}
export async function read(file, api) {
  if (file.size > 30 * 1024 * 1024) throw new Error(`${file.name} is too big. The limit is 30 MB.`);
  const url = await look(file); let bytes; try { bytes = await file.arrayBuffer(); } catch { throw new Error('That is a folder. Drop the files you want them to see.'); }
  const x = await api.fileTake(file, bytes, !url); return { ...x, url: url ?? x.pic ?? null };
}

/** The picture itself, or a card for files that have none. Click to see it big. */
export function chip(x, off) {
  const box = el('span', `chip${x.url ? '' : ' plain'}`); const b = el('button', 'see'); b.type = 'button'; box.title = `${x.name}, ${weigh(x.size)}`;
  if (x.url) { const i = el('img'); i.src = x.url; i.alt = x.name; i.draggable = false; b.append(i); b.setAttribute('aria-label', `See ${x.name}`); b.onclick = () => big(x); } else { b.disabled = true; b.append(el('b', '', (x.name.match(/\.([^.]{1,5})$/)?.[1] ?? 'file').toUpperCase()), el('span', '', x.name)); }
  box.append(b); if (off) { const o = el('button', 'off', '×'); o.type = 'button'; o.setAttribute('aria-label', `Remove ${x.name}`); o.onclick = off; box.append(o); } return box;
}
function big(x) {
  const from = document.activeElement; const d = el('dialog', 'big'); const i = el('img'); i.src = x.url; i.alt = x.name; d.append(i, el('p', '', x.name)); d.onclick = () => d.close(); d.onclose = () => { d.remove(); from?.focus?.(); }; document.body.append(d); d.showModal();
}

/** How a terminal expects a path that was dropped on it. */
export const forShell = (p, win) => (win ? (/[^\w:\\./-]/.test(p) ? `"${p}"` : p) : p.replace(/[^\p{L}\p{N}_@%+=:,./-]/gu, '\\$&'));

// Claude Code turns each picture into "[Image #3]". The number it gave is read from the
// screen and tied to the picture, so pointing at those words brings it back.
const TAG = /\[Image #(\d+)\]/g;
const rows = (t) => { const b = t.buffer.active; const out = []; for (let y = b.baseY; y < b.baseY + t.rows; y++) out.push(b.getLine(y)?.translateToString(true) ?? ''); return out; };
export const numbers = (t) => new Set(rows(t).flatMap((l) => [...l.matchAll(TAG)].map((m) => Number(m[1]))));
export function shown(T) {
  let tip = null; const hide = () => { tip?.remove(); tip = null; }; const of = (n) => T.files.find((f) => f.n === n);
  T.t.onWriteParsed(() => { const x = T.files.find((f) => f.url && !f.n && f.ok); if (!x) return; const n = [...numbers(T.t)].filter((k) => !x.old.has(k) && !of(k)).sort((a, b) => a - b)[0]; if (!n) return; x.n = n; x.el.append(el('i', 'num', String(n))); x.ok(); });
  T.t.registerLinkProvider({ provideLinks(y, give) {
    const line = T.t.buffer.active.getLine(y - 1)?.translateToString(true) ?? '';
    give([...line.matchAll(TAG)].flatMap((m) => { const x = of(Number(m[1])); return x ? [{ text: m[0], range: { start: { x: m.index + 1, y }, end: { x: m.index + m[0].length, y } }, activate: () => { hide(); big(x); }, leave: hide, dispose: hide,
      hover: (e) => { hide(); tip = el('div', 'peek'); const i = el('img'); i.src = x.url; i.alt = ''; tip.append(i); document.body.append(tip); tip.style.left = `${Math.min(e.clientX + 14, innerWidth - 300)}px`; tip.style[e.clientY > innerHeight / 2 ? 'bottom' : 'top'] = `${e.clientY > innerHeight / 2 ? innerHeight - e.clientY + 14 : e.clientY + 14}px`; } }] : []; }));
  } });
}

/** Files only. Dragging text inside the app keeps working as always. */
export function catchDrops({ where, give }) {
  let on = null; const has = (e) => e.dataTransfer?.types.includes('Files'); const mark = (t) => { if (t === on) return; on?.classList.remove('drop'); on = t; on?.classList.add('drop'); };
  addEventListener('dragover', (e) => { if (!has(e)) return; e.preventDefault(); const t = where(e.target); e.dataTransfer.dropEffect = t ? 'copy' : 'none'; mark(t); }, true);
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) mark(null); }, true); addEventListener('dragend', () => mark(null), true);
  addEventListener('drop', (e) => { if (!has(e)) return; e.preventDefault(); e.stopPropagation(); const t = where(e.target); mark(null); if (t) give(t, [...e.dataTransfer.files]); }, true);
  addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files ?? [])]; const words = e.clipboardData?.getData('text/plain').trim(); if (!f.length || (words && !f.some((x) => words.split(/[\r\n]+/).includes(x.name)))) return; // the Finder copies the name next to the file, a text editor copies a picture next to the text
    const t = where(e.target); if (!t) return; e.preventDefault(); e.stopPropagation(); give(t, f); }, true);
}
