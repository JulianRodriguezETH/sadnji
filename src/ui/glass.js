// Liquid glass. Each pane gets a displacement map the size of itself, so the
// picture behind it bends at the rim the way it does through a thick lens.
// Only Chromium can use an SVG filter as a backdrop; others keep a plain blur.
const can = !!navigator.userAgentData?.brands?.some((b) => b.brand === 'Chromium') || /Electron/.test(navigator.userAgent);
let n = 0; let defs;

const maps = new Map(); // one map per size, worked out a single time, and sizes that are close share one
function map(w, h, radius, rim) {
  const W = Math.max(16, Math.round(w / 16) * 16); const H = Math.max(16, Math.round(h / 16) * 16); const key = `${W}x${H}x${Math.round(radius)}x${Math.round(rim)}`; if (maps.has(key)) return maps.get(key);
  const c = document.createElement('canvas'); const k = W * H > 60_000 ? 0.25 : 0.5; // a small one is plenty, the filter smooths it
  c.width = Math.max(2, Math.round(W * k)); c.height = Math.max(2, Math.round(H * k));
  const g = c.getContext('2d'); const im = g.createImageData(c.width, c.height); const r = Math.min(radius, W / 2, H / 2);
  for (let y = 0, o = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, o += 4) {
    const px = (x + 0.5) / k - W / 2; const py = (y + 0.5) / k - H / 2; const qx = Math.abs(px) - (W / 2 - r); const qy = Math.abs(py) - (H / 2 - r);
    const ox = Math.max(qx, 0); const oy = Math.max(qy, 0); const l = Math.hypot(ox, oy); const depth = r - l - Math.min(Math.max(qx, qy), 0);
    let nx = 0; let ny = 0; if (l > 0.01) { nx = (ox / l) * Math.sign(px); ny = (oy / l) * Math.sign(py); } else if (qx > qy) nx = Math.sign(px); else ny = Math.sign(py);
    const t = Math.max(0, Math.min(1, 1 - depth / rim)); const m = 1 - Math.sqrt(1 - t * t); // thickness profile of a rounded edge
    im.data[o] = 128 - nx * m * 127; im.data[o + 1] = 128 - ny * m * 127; im.data[o + 2] = 128; im.data[o + 3] = 255;
  }
  g.putImageData(im, 0, 0); if (maps.size > 60) maps.clear();
  const p = new Promise((done) => c.toBlob((b) => { if (!b) { done(c.toDataURL()); return; } const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(b); })); // the picture is packed away from the page, so nothing stops while it is made; the page only allows data pictures
  maps.set(key, p); return p;
}

const watch = can && new ResizeObserver((es) => { for (const e of es) { const el = e.target; clearTimeout(el.lensWait); el.lensWait = setTimeout(() => fit(el), el.lens ? 140 : 0); } });

let turn = 0;
async function fit(el) {
  if (!el.isConnected) { el.lens?.remove(); watch.unobserve(el); return; }
  const w = el.offsetWidth; const h = el.offsetHeight; if (!w || !h) return;
  const rim = Math.min(34, h / 2.1); const NS = 'http://www.w3.org/2000/svg'; const mine = (el.turn = ++turn);
  const url = await map(w, h, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, rim); if (!el.isConnected || el.turn !== mine) return;
  if (!defs) { defs = document.createElementNS(NS, 'svg'); defs.setAttribute('width', 0); defs.setAttribute('height', 0); defs.setAttribute('aria-hidden', 'true'); defs.style.position = 'absolute'; document.body.append(defs); }
  const id = `lens${++n}`; const f = document.createElementNS(NS, 'filter');
  for (const [k, v] of Object.entries({ id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(k, v);
  f.innerHTML = `<feImage href="${url}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="${Math.round(rim * 3.4)}" xChannelSelector="R" yChannelSelector="G"/>`;
  defs.append(f); const old = el.lens; el.lens = f; el.style.setProperty('--lens', `url(#${id})`); el.style.setProperty('--blur', el.matches('.sheet') ? '20px' : el.matches('.term') ? '3px' : '2.5px'); setTimeout(() => old?.remove(), 60);
}

// Big panes do not filter the screen again on every frame. Behind each one hangs a
// copy of the wallpaper, already soft and a little magnified, lined up with the real one.
// It looks like thick glass and costs the same as a still picture.
const panes = new Set(); const seen = new ResizeObserver((es) => { all(es.map((e) => e.target)); });
function measure(el) {
  if (!el.isConnected) { panes.delete(el); seen.unobserve(el); return; } const i = el.back; if (!el.offsetWidth) return; let x = 0; let y = 0;
  for (let e = el; e; e = e.offsetParent) { x += e.offsetLeft + (e === el ? 0 : e.clientLeft); y += e.offsetTop + (e === el ? 0 : e.clientTop); if (e !== el) { x -= e.scrollLeft; y -= e.scrollTop; } if (getComputedStyle(e).position === 'fixed') break; }
  return () => { i.style.cssText = `left:${-x - innerWidth * 0.03}px;top:${-y - innerHeight * 0.03}px;width:${innerWidth * 1.06}px;height:${innerHeight * 1.06}px`; };
}
export const hang = (el) => measure(el)?.();
const all = (els) => [...els].map(measure).forEach((f) => f?.()); // everything is measured first and moved after, so the page is laid out once
export const rehang = () => all(panes);
addEventListener('resize', rehang);

export function glass(root = document) {
  const added = [];
  for (const el of [root, ...root.querySelectorAll('.glass,.px')]) {
    if (el.matches?.('.glass') && !el.back) { const b = document.createElement('i'); b.className = 'back'; b.innerHTML = '<i></i>'; b.setAttribute('aria-hidden', 'true'); el.prepend(b); el.back = b.firstChild; panes.add(el); seen.observe(el); added.push(el); }
    else if (can && el.matches?.('.px') && !el.lensOn) { el.lensOn = true; watch.observe(el); }
  } all(added);
}
