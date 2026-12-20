// Patch cables with weight. Verlet ropes drawn on one canvas over the rack.
const N = 18;
const SKIN = { // fibre colours, then the ring of the synapse at each end
  in: [['#fffdf4', '#e9dfba', '#b9b09a'], '#f3e8bd'],
  claude: [['#5dff6e', '#a8ff9a', '#1fc74a'], '#4dff66'],
  codex: [['#ffd21f', '#fff0a0', '#d99a00'], '#ffd21f'],
  test: [['#ffb45e', '#ffdca8', '#d07a2c'], '#ffb45e'],
};
const FIBRES = 15; const M = 16; const OPEN = Array.from({ length: M + 1 }, (_, m) => Math.sin(Math.PI * (m / M)) ** 0.75); // points along a fibre, and how far it opens at each
const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

export class Cables {
  constructor(canvas, stage, { onChange, onPlug, onUnplug }) {
    Object.assign(this, { canvas, stage, onChange, onPlug, onUnplug });
    this.g = canvas.getContext('2d'); this.ropes = []; this.live = new Set(); this.drag = null; this.armed = null;
    this.calm = matchMedia('(prefers-reduced-motion:reduce)');
    new ResizeObserver(() => { this.size(); this.settle(); }).observe(stage);
    stage.addEventListener('pointerdown', (e) => this.down(e));
    addEventListener('pointermove', (e) => this.move(e));
    addEventListener('pointerup', (e) => this.up(e));
    addEventListener('pointercancel', () => this.drop());
    stage.addEventListener('keydown', (e) => this.key(e));
    this.size();
  }

  jack(mod, dir) { return this.stage.querySelector(`.jack[data-mod="${mod}"][data-dir="${dir}"]`); }
  at(el) { const r = el.getBoundingClientRect(); const s = this.box; return [r.left + r.width / 2 - s.left, r.top + r.height / 2 - s.top]; }
  has(mod) { return !!this.jack(mod, 'in') || !!this.jack(mod, 'out'); }
  list() { return this.ropes.filter((r) => !r.loose).map((r) => [r.from, r.to]); }

  size() {
    this.box = this.stage.getBoundingClientRect(); const d = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = this.canvas.clientWidth * d; this.canvas.height = this.canvas.clientHeight * d; this.g.setTransform(d, 0, 0, d, 0, 0);
  }

  set(cables) {
    const keep = new Map(this.ropes.map((r) => [`${r.from}>${r.to}`, r]));
    this.ropes = cables.map(([a, b]) => keep.get(`${a}>${b}`) ?? this.rope(a, b));
    this.wake();
  }

  rope(from, to) {
    this.box = this.stage.getBoundingClientRect();
    const a = this.at(this.jack(from, 'out')); const b = to ? this.at(this.jack(to, 'in')) : a;
    let h = 7; for (const c of `${from}${to}`) h = (h * 31 + c.charCodeAt(0)) % 997;
    const p = Array.from({ length: N }, (_, i) => { const k = i / (N - 1); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k + Math.sin(k * Math.PI) * 20]; });
    return { from, to, sag: 74 + (h % 74), p, q: p.map((x) => [...x]) };
  }

  pin() { for (const r of this.ropes) { r.a = this.at(this.jack(r.from, 'out')); r.b = r.loose ? this.pointer : this.at(this.jack(r.to, 'in')); } } // where the ends are, read once for the whole frame

  step() {
    let energy = 0;
    for (const r of this.ropes) {
      const a = r.a; const b = r.b; const d = Math.max(70, Math.hypot(a[0] - b[0], a[1] - b[1]));
      const sag = Math.min(r.sag, 44 + d * 0.42); const seg = (d + (8 * sag * sag) / (3 * d)) / (N - 1);
      for (let i = 1; i < N - 1; i++) {
        const p = r.p[i]; const q = r.q[i]; const vx = (p[0] - q[0]) * 0.965; const vy = (p[1] - q[1]) * 0.965;
        q[0] = p[0]; q[1] = p[1]; p[0] += vx; p[1] += vy + 0.3; energy = Math.max(energy, Math.abs(vx) + Math.abs(vy));
      }
      for (let k = 0; k < 22; k++) {
        r.p[0] = [...a]; r.p[N - 1] = [...b];
        for (let i = 0; i < N - 1; i++) {
          const p = r.p[i]; const n = r.p[i + 1]; const dx = n[0] - p[0]; const dy = n[1] - p[1]; const l = Math.hypot(dx, dy) || 1; const f = ((l - seg) / l) * 0.5;
          if (i) { p[0] += dx * f; p[1] += dy * f; } if (i < N - 2) { n[0] -= dx * f; n[1] -= dy * f; }
        }
      }
    }
    return energy;
  }

  /** Keep drawing while the cards are still moving. */
  follow(ms) { this.hold = performance.now() + ms; this.wake(); }

  settle() { this.box = this.stage.getBoundingClientRect(); this.pin(); for (let i = 0; i < 160; i++) this.step(); this.draw(0); this.wake(); }

  wake() {
    this.until = performance.now() + 2600; if (this.raf) return;
    if (this.calm.matches) { this.pin(); for (let i = 0; i < 160; i++) this.step(); this.draw(0); return; }
    const loop = (t) => {
      if (this.slow && t < this.until) this.slow = false; if (this.slow && t - (this.then ?? 0) < 30) { this.raf = requestAnimationFrame(loop); return; }
      this.box = this.stage.getBoundingClientRect(); this.pin(); const n = Math.max(1, Math.min(6, Math.round((t - (this.then ?? t)) / 8))); this.then = t; let e = 0; for (let i = 0; i < n; i++) e = this.step(); this.draw(t);
      const moving = this.drag || this.live.size || t < (this.hold ?? 0) || (t < this.until && e > 0.05); this.raf = !this.canvas.offsetParent ? 0 : requestAnimationFrame(loop); this.slow = !moving; if (!this.raf) this.then = undefined;
    };
    this.raf = requestAnimationFrame(loop);
  }

  // What each fibre of a cable is like, worked out one time: its drift, its wave, how thick and how bright it is.
  fibres(r) { const seed = hash(r.sag) * 40; return (r.fi ??= Array.from({ length: FIBRES }, (_, f) => { const x = f + seed; return { own: (hash(x + 3) - 0.5) * 2, freq: 5 + hash(x) * 7, phase: x * 2.1, amp: 5 + hash(x + 9) * 8, width: f % 5 === 0 ? 1.9 : 0.9 + hash(f + 5) * 0.5, alpha: 0.5 + hash(f) * 0.5, ink: f % 3 }; })); }

  // One point of fibre F at t: the fibres share both ends and open in the middle.
  fibre(p, nrm, F, k, t, live, open = Math.sin(Math.PI * k) ** 0.75) {
    const i = Math.min(N - 2, Math.floor(k * (N - 1))); const u = k * (N - 1) - i; const x = p[i][0] + (p[i + 1][0] - p[i][0]) * u; const y = p[i][1] + (p[i + 1][1] - p[i][1]) * u;
    const a = nrm[i]; const b = nrm[i + 1]; const o = open * (F.own * this.spread + Math.sin(k * F.freq + F.phase + t * (0.0007 + live * 0.0016)) * F.amp);
    return [x + (a[0] + (b[0] - a[0]) * u) * o, y + (a[1] + (b[1] - a[1]) * u) * o];
  }

  draw(t) {
    const g = this.g; g.clearRect(0, 0, this.canvas.width, this.canvas.height); g.lineCap = 'round'; g.lineJoin = 'round'; this.spread ??= 19;
    for (const r of this.ropes) {
      const [ink, ring] = SKIN[r.from]; const p = r.p; const live = this.live.has(`${r.from}>${r.to}`) ? 1 : 0; const fi = this.fibres(r);
      const nrm = p.map((_, i) => { const a = p[Math.max(0, i - 1)]; const b = p[Math.min(N - 1, i + 1)]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
      const lines = fi.map((F) => OPEN.map((open, m) => this.fibre(p, nrm, F, m / M, t, live, open)));
      const path = (q) => { g.moveTo(...q[0]); for (let m = 1; m < M; m++) g.quadraticCurveTo(q[m][0], q[m][1], (q[m][0] + q[m + 1][0]) / 2, (q[m][1] + q[m + 1][1]) / 2); g.lineTo(...q[M]); };
      g.strokeStyle = 'rgba(0,0,0,.30)'; g.lineWidth = 3.4; g.beginPath(); for (const q of lines) path(q); g.stroke(); // a dark bed, so light fibres read over light clouds, in one stroke
      lines.forEach((q, f) => { g.beginPath(); path(q); g.strokeStyle = ink[fi[f].ink]; g.globalAlpha = fi[f].alpha; g.lineWidth = fi[f].width; g.stroke(); }); g.globalAlpha = 1;
      const n = live ? 13 : 3; // signals: many while this connection is in use, a few at rest
      for (let i = 0; i < n; i++) {
        const F = fi[(i * 7) % FIBRES]; const speed = live ? 0.00042 + hash(i) * 0.0003 : 0.00009; const k = (hash(i + 20) + t * speed) % 1; const [x, y] = this.fibre(p, nrm, F, k, t, live); const [x0, y0] = this.fibre(p, nrm, F, Math.max(0, k - 0.045), t, live);
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x, y); g.lineWidth = live ? 3 : 2; g.strokeStyle = live ? '#fff' : ring; g.stroke(); g.beginPath(); g.arc(x, y, live ? 3.4 : 2.6, 0, 7); g.fillStyle = '#0a0d0b'; g.fill(); g.lineWidth = 1.6; g.strokeStyle = live ? '#fff' : ring; g.stroke();
      }
      this.end(p[0], ring, live); if (!r.loose) this.tips(p[N - 1], p[N - 2], ring); this.end(p[N - 1], ring, live);
    }
  }

  tips([x, y], [bx, by], ring) { // where it arrives, the fibre splits into short fingers
    const g = this.g; const a = Math.atan2(by - y, bx - x); for (let i = 0; i < 5; i++) { const b = a + (i - 2) * 0.42; const l = 21 + (i % 2) * 7; const ex = x + Math.cos(b) * l; const ey = y + Math.sin(b) * l; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.6, y + Math.sin(a) * l * 0.6, ex, ey); g.lineWidth = 1.7; g.strokeStyle = ring; g.stroke(); g.beginPath(); g.arc(ex, ey, 2.3, 0, 7); g.fillStyle = ring; g.fill(); }
  }
  end([x, y], ring, live) {
    const g = this.g; const c = (r, f) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = f; g.fill(); }; c(13, 'rgba(0,0,0,.35)'); c(11, ring); c(8.2, '#070908'); g.beginPath(); g.arc(x - 2.6, y - 2.8, 1.9, 0, 7); g.fillStyle = 'rgba(255,255,255,.75)'; g.fill(); c(live ? 3.6 : 2.4, live ? '#fff' : ring);
  }

  // ---- hands ----
  pos(e) { this.box = this.stage.getBoundingClientRect(); return [e.clientX - this.box.left, e.clientY - this.box.top]; }
  down(e) {
    const j = e.target.closest?.('.jack'); if (!j || this.locked || e.button || (this.armed && j.dataset.dir === 'in')) return; // armed: the click finishes it
    e.preventDefault(); j.focus({ preventScroll: true }); j.releasePointerCapture?.(e.pointerId); this.pointer = this.pos(e); this.start = this.pointer;
    const { mod, dir } = j.dataset;
    if (dir === 'out') { const r = this.rope(mod, null); r.loose = true; this.ropes.push(r); this.drag = r; } else {
      const r = this.ropes.findLast((x) => x.to === mod && !x.loose); if (!r) return; // lift the top cable off this jack
      r.was = r.to; r.loose = true; r.to = null; this.drag = r; this.onUnplug?.();
    }
    this.mark(this.drag.from); this.wake();
  }
  move(e) { if (!this.drag) return; this.pointer = this.pos(e); this.wake(); }
  up(e) {
    const r = this.drag; if (!r) return; this.pointer = this.pos(e); let best = null; let bd = 46;
    for (const j of this.stage.querySelectorAll('.jack.fits')) { const [x, y] = this.at(j); const d = Math.hypot(x - this.pointer[0], y - this.pointer[1]); if (d < bd) { bd = d; best = j; } }
    const still = Math.hypot(this.pointer[0] - this.start[0], this.pointer[1] - this.start[1]) < 5;
    this.drag = null; this.mark(null); this.ropes = this.ropes.filter((x) => x !== r);
    if (best) this.join(r.from, best.dataset.mod, r.was); else if (still && !r.was) this.arm(r.from); else if (still) this.join(r.from, r.was, r.was); else if (r.was) this.onChange(this.list());
    this.wake();
  }
  drop() { if (!this.drag) return; const r = this.drag; this.drag = null; this.mark(null); this.ropes = this.ropes.filter((x) => x !== r); if (r.was) this.onChange([...this.list(), [r.from, r.was]]); this.wake(); }
  join(from, to, was) { const l = this.list(); if (!l.some(([a, b]) => a === from && b === to)) l.push([from, to]); if (to !== was || was) this.onPlug?.(); this.onChange(l); }
  // click or Enter on an output, then on an input: adds that cable, or removes it
  arm(mod) { this.armed = mod; this.mark(mod); }
  key(e) {
    if (e.key === 'Escape') { this.armed = null; this.mark(null); return; }
    const j = e.target.closest?.('.jack'); if (!j || this.locked || (e.key !== 'Enter' && e.key !== ' ')) return; e.preventDefault(); this.tap(j);
  }
  tap(j) {
    const { mod, dir } = j.dataset; if (dir === 'out') { this.arm(mod); return; } if (!this.armed || !j.classList.contains('fits')) return;
    const l = this.list(); const i = l.findIndex(([a, b]) => a === this.armed && b === mod);
    if (i >= 0) { l.splice(i, 1); this.onUnplug?.(); } else { l.push([this.armed, mod]); this.onPlug?.(); }
    this.armed = null; this.mark(null); this.onChange(l);
  }
  mark(from) { for (const j of this.stage.querySelectorAll('.jack')) { j.classList.toggle('fits', !!from && j.dataset.dir === 'in' && this.fits(from, j.dataset.mod)); j.classList.toggle('armed', j.dataset.dir === 'out' && j.dataset.mod === from); } }
}
