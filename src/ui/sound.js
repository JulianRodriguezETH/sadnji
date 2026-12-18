// Three quiet clicks for the interface. There is no music.
export class Machine {
  constructor(ctx, { volume = 0.7 } = {}) {
    this.ctx = ctx; this.master = ctx.createGain(); this.master.gain.value = volume; this.master.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate / 4, ctx.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  env(t, peak, dur) { const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); g.connect(this.master); return g; }
  osc(f, t, dur, to) { const o = this.ctx.createOscillator(); o.frequency.setValueAtTime(f, t); o.connect(to); o.start(t); o.stop(t + dur + 0.05); }
  nz(t, dur, f, q, to) { const s = this.ctx.createBufferSource(); s.buffer = this.noise; const b = this.ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; s.connect(b); b.connect(to); s.start(t); s.stop(t + dur + 0.02); }

  plug() { const t = this.ctx.currentTime; this.nz(t, 0.03, 1900, 2, this.env(t, 0.24, 0.03)); this.osc(92, t + 0.012, 0.09, this.env(t + 0.012, 0.32, 0.09)); }
  unplug() { const t = this.ctx.currentTime; this.nz(t, 0.05, 900, 1.4, this.env(t, 0.19, 0.05)); }
  click() { const t = this.ctx.currentTime; this.nz(t, 0.014, 3200, 3, this.env(t, 0.18, 0.015)); }
}
