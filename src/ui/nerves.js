// The eclipse as the body of a neuron. Branches grow out of it behind the
// cards, rings turn around it while agents work, and a few thick fibres pass
// close to the camera, out of focus. Three depths, one canvas each.
const rnd = (s) => () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
const GREEN = [116, 255, 122]; const BLUE = [255, 210, 31]; const PALE = [235, 238, 232]; const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

export class Nerves {
  constructor(root) {
    this.root = root; [this.far, this.mid, this.near] = ['far', 'mid', 'near'].map((k) => { const c = document.createElement('canvas'); c.className = k; root.append(c); return c; });
    this.want = [0, 0]; this.glow = [0, 0]; this.t = 0; this.grown = 0; this.sparks = []; this.calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
    new ResizeObserver(() => { this.build(); this.paint(); }).observe(root);
  }

  // The eclipse sits at a fixed point of the picture, which always covers the window.
  build() {
    const w = innerWidth; const h = innerHeight; const d = Math.min(devicePixelRatio || 1, 1.25); Object.assign(this, { w, h, d }); for (const [c, k] of [[this.far, 0.3], [this.mid, d], [this.near, 0.07]]) { c.width = w * k; c.height = h * k; c.getContext('2d').setTransform(k, 0, 0, k, 0, 0); } // the soft ones are small pictures stretched, which blurs them for free
    const s = Math.max((w * 1.06) / 1600, (h * 1.06) / 1000) * 1.02; this.c = [w / 2, h / 2 + 64 * s]; this.r = 127 * s; const r = rnd(20261); this.twigs = [];
    const grow = (x, y, a, len, wide, depth, t0, side, path) => {
      const n = 5; const pts = [[x, y]]; let b = a; for (let i = 0; i < n; i++) { b += (r() - 0.5) * 0.62; x += Math.cos(b) * (len / n); y += Math.sin(b) * (len / n) * 0.92; pts.push([x, y]); }
      const t1 = t0 + len / 520; const twig = { pts, wide, t0, t1, side, depth, up: path }; this.twigs.push(twig); if (depth <= 0) { twig.tip = true; return; }
      const kids = r() < 0.32 ? 3 : 2; for (let k = 0; k < kids; k++) grow(x, y, b + (k - (kids - 1) / 2) * (0.55 + r() * 0.45) + (r() - 0.5) * 0.3, len * (0.62 + r() * 0.2), wide * 0.64, depth - 1, t1, side, twig);
    };
    const N = 13; for (let i = 0; i < N; i++) { const a = (i / N) * 6.283 + 0.2 + (r() - 0.5) * 0.2; if (Math.sin(a) > 0.72) continue; const side = Math.cos(a) < 0 ? 0 : 1; const up = Math.sin(a) < -0.45; grow(this.c[0] + Math.cos(a) * this.r, this.c[1] + Math.sin(a) * this.r, a, this.r * (up ? 0.42 : 0.75 + r() * 0.5), up ? 3.6 : 5.2, up ? 2 : 4, r() * 0.15, side, null); } // short on top, where the words are
    this.end = Math.max(...this.twigs.map((t) => t.t1)); this.tips = this.twigs.filter((t) => t.tip); this.sparks = []; this.still = null; this.blur();
  }

  // Far and near fibres never change, so they are drawn once and left to CSS to blur and shift.
  blur() {
    const { w, h } = this; const r = rnd(77); const strand = (g, p, n, spread, width, col, a) => { for (let i = 0; i < n; i++) { const o = (r() - 0.5) * spread; const o2 = (r() - 0.5) * spread; g.strokeStyle = rgba(col, a * (0.4 + r() * 0.6)); g.lineWidth = width * (0.4 + r()); g.beginPath(); g.moveTo(p[0] * w, p[1] * h + o * 0.2); g.bezierCurveTo(p[2] * w + o, p[3] * h + o2, p[4] * w + o2, p[5] * h + o, p[6] * w, p[7] * h + o2 * 0.2); g.stroke(); } };
    const f = this.far.getContext('2d'); f.clearRect(0, 0, w, h); strand(f, [-0.05, 0.12, 0.2, 0.3, 0.3, 0.5, 0.46, 0.55], 16, 90, 1.4, PALE, 0.30); strand(f, [1.05, 0.2, 0.82, 0.22, 0.75, 0.52, 0.54, 0.55], 16, 90, 1.4, PALE, 0.30); strand(f, [-0.05, 0.78, 0.15, 0.6, 0.3, 0.75, 0.45, 0.6], 12, 70, 1.2, GREEN, 0.28); strand(f, [1.05, 0.72, 0.85, 0.62, 0.7, 0.74, 0.55, 0.6], 12, 70, 1.2, BLUE, 0.28);
    const n = this.near.getContext('2d'); n.clearRect(0, 0, w, h); strand(n, [-0.06, 0.56, 0.02, 0.8, 0.1, 0.94, 0.3, 1.08], 9, 110, 9, GREEN, 0.30); strand(n, [1.06, 0.42, 0.99, 0.72, 0.9, 0.92, 0.7, 1.08], 9, 110, 9, BLUE, 0.30); strand(n, [0.78, -0.08, 0.9, 0.06, 0.98, 0.1, 1.08, 0.3], 6, 80, 8, PALE, 0.16);
  }

  branch(g, t, k) { const { pts } = t; const n = (pts.length - 1) * Math.max(0, Math.min(1, k)); g.beginPath(); g.moveTo(...pts[0]); for (let i = 1; i < pts.length; i++) { if (i - 1 >= n) break; const f = Math.min(1, n - i + 1); const a = pts[i - 1]; g.lineTo(a[0] + (pts[i][0] - a[0]) * f, a[1] + (pts[i][1] - a[1]) * f); } }
  tree(g, time) {
    g.lineCap = 'round'; g.lineJoin = 'round'; const list = this.twigs.map((t) => [t, (time - t.t0) / (t.t1 - t.t0)]).filter((x) => x[1] > 0);
    for (const [t, k] of list) { this.branch(g, t, k); g.lineWidth = t.wide + 2.2; g.strokeStyle = 'rgba(0,0,0,.55)'; g.stroke(); }
    for (const [t, k] of list) { const c = t.side ? BLUE : GREEN; this.branch(g, t, k); g.lineWidth = t.wide; g.strokeStyle = rgba(t.depth > 2 ? c.map((v, i) => (v + PALE[i]) / 2) : c, 0.26 + t.depth * 0.08); g.stroke(); }
    for (const [t, k] of list) if (t.tip && k > 1) { const p = t.pts.at(-1); g.beginPath(); g.arc(p[0], p[1], 1.9, 0, 7); g.fillStyle = rgba(t.side ? BLUE : GREEN, 0.85); g.fill(); }
  }

  paint() {
    if (!this.twigs) return; const g = this.mid.getContext('2d'); g.clearRect(0, 0, this.w, this.h);
    if (this.grown >= this.end) { // fully grown: keep a picture of it
      if (!this.still) { this.still = document.createElement('canvas'); this.still.width = this.mid.width; this.still.height = this.mid.height; const s = this.still.getContext('2d'); s.setTransform(this.d, 0, 0, this.d, 0, 0); this.tree(s, 99); } g.drawImage(this.still, 0, 0, this.w, this.h);
    } else this.tree(g, this.grown);
    const [cx, cy] = this.c; g.lineCap = 'round';
    for (let i = 0; i < 18; i++) { const side = i % 2; const live = this.glow[side]; const a = i * 2.4 + this.t * (0.10 + live * 0.9) * (i % 3 - 1 || 1.5) * 0.5; const R = this.r * (1.015 + (i % 6) * 0.018) + Math.sin(this.t * 0.8 + i) * 1.5; g.beginPath(); g.ellipse(cx, cy, R, R * (1 - 0.012 * (i % 4)), i, a, a + 0.8 + (i % 5) * 0.55); g.lineWidth = 0.8 + (i % 3) * 0.5; g.strokeStyle = rgba(i % 5 === 0 ? PALE : side ? BLUE : GREEN, (0.24 + live * 0.55) * Math.min(1, this.grown * 2)); g.stroke(); }
    for (const s of this.sparks) { const t = s.twig; const q = (t.pts.length - 1) * (1 - s.k); const i = Math.min(t.pts.length - 2, Math.max(0, Math.floor(q))); const f = q - i; const x = t.pts[i][0] + (t.pts[i + 1][0] - t.pts[i][0]) * f; const y = t.pts[i][1] + (t.pts[i + 1][1] - t.pts[i][1]) * f; const c = t.side ? BLUE : GREEN; g.beginPath(); g.arc(x, y, 5.5, 0, 7); g.fillStyle = rgba(c, 0.22); g.fill(); g.beginPath(); g.arc(x, y, 2.1, 0, 7); g.fillStyle = '#fff'; g.fill(); }
  }

  step(dt) {
    this.t += dt; this.grown = Math.min(this.end, this.grown + dt * 1.15); this.glow = this.glow.map((v, i) => v + (this.want[i] - v) * Math.min(1, dt * 4));
    for (const side of [0, 1]) if (this.grown >= this.end && Math.random() < dt * (0.5 + this.glow[side] * 16)) { const l = this.tips.filter((t) => t.side === side); this.sparks.push({ twig: l[(Math.random() * l.length) | 0], k: 0 }); } // signals run from the tips to the body
    for (const s of this.sparks) { s.k += (dt * 190) / (s.twig.depth * 26 + 34); if (s.k >= 1) { s.twig = s.twig.up; s.k = 0; } } this.sparks = this.sparks.filter((s) => s.twig);
  }

  show(on) {
    this.root.classList.toggle('on', on); this.on = on; if (!on) { cancelAnimationFrame(this.raf); this.raf = 0; return; } if (!this.twigs) this.build(); if (this.calm) { this.grown = this.end; this.paint(); return; } if (this.raf) return; this.grown = 0; let last = 0;
    const loop = (n) => { this.raf = this.on ? requestAnimationFrame(loop) : 0; if (document.hidden || n - last < 15) return; const dt = Math.min(0.1, (n - last) / 1000); last = n; this.step(dt); this.paint(); }; this.raf = requestAnimationFrame(loop);
  }
}
