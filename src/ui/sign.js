// A sign that stands on the water and runs away towards the sun. Its big words are made of small
// letters, the same stuff as the figure, in red. A few of them change all the time, and a light goes by.
const GRAIN = ['.:\'', '+=c', '7xo', 'XZO', '0#8', '@B%'];
const W = 5; const H = 8;

export function sign(el, words, calm) {
  const c = document.createElement('canvas'); c.setAttribute('role', 'img'); c.setAttribute('aria-label', words); el.prepend(c); const g = c.getContext('2d'); let timer = 0;
  Promise.all(['400 150px Michroma', '700 8px JBMono'].map((f) => document.fonts.load(f, 'N').catch(() => {}))).then(() => {
    if (!c.isConnected) return; const m = document.createElement('canvas'); const k = m.getContext('2d', { willReadFrequently: true }); const font = '400 150px Michroma, Tomorrow, sans-serif'; k.font = font; k.letterSpacing = '-2px'; const w = Math.ceil((k.measureText(words).width + 14) / W) * W; const h = 152; m.width = w; m.height = h;
    k.font = font; k.letterSpacing = '-2px'; k.fillStyle = '#fff'; k.textBaseline = 'alphabetic'; k.fillText(words, 4, 118); const a = k.getImageData(0, 0, w, h).data; const lit = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : a[(y * w + x) * 4 + 3] / 255);
    const d = 2; c.width = w * d; c.height = h * d; c.style.width = `${w}px`; c.style.height = `${h}px`; g.scale(d, d); g.font = '700 8.6px JBMono, monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; const cells = [];
    for (let y = 0; y < h / H; y++) for (let x = 0; x < w / W; x++) { let s = 0; let up = 0; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { s += lit(x * W + i, y * H + j); up += lit(x * W + i, y * H + j - 5); } s /= W * H; up /= W * H; if (s > 0.12) cells.push({ x, y, s, edge: Math.max(0, s - up), n: Math.random() }); }
    const put = (p, t) => { // brighter on the upper edge, as if the sun lit it, and darker towards the water
      const wave = calm ? 0 : Math.exp(-((((p.x * W) / w - ((t * 0.16) % 1.5) + 0.2) * 9) ** 2)); const b = Math.min(1, p.s * (0.82 - (p.y * H / h) * 0.2) + p.edge * 0.4 + wave * 0.5); const r = GRAIN[Math.min(5, Math.floor(b * 6))];
      g.clearRect(p.x * W, p.y * H, W, H); g.fillStyle = `rgba(214,10,4,${0.72 * p.s})`; g.fillRect(p.x * W, p.y * H, W, H); g.fillStyle = `rgb(255,${Math.round(52 + p.edge * 130 + wave * 150)},${Math.round(34 + p.edge * 110 + wave * 120)})`; g.globalAlpha = 0.6 + b * 0.4; g.fillText(r[Math.floor(p.n * 97) % 3], p.x * W + W / 2, p.y * H + H / 2 + 0.4); g.globalAlpha = 1;
    };
    cells.forEach((p) => put(p, 0)); el.closest('.plane').classList.add('lit'); if (calm) return; const t0 = performance.now();
    timer = setInterval(() => { if (!c.isConnected) { clearInterval(timer); return; } if (document.hidden) return; const t = (performance.now() - t0) / 1000; const at = ((t * 0.16) % 1.5) - 0.2; for (const p of cells) if (Math.abs((p.x * W) / w - at) < 0.2) put(p, t); else if (Math.random() < 0.012) { p.n = Math.random(); put(p, t); } }, 70);
  });
  return () => clearInterval(timer);
}
