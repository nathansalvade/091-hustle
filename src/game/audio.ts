/** Suoni sintetizzati: nessun file esterno, nessuna licenza da gestire. */
export class Sound {
  private ctx?: AudioContext;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private engine!: { o: OscillatorNode; o2: OscillatorNode; f: BiquadFilterNode; g: GainNode };
  private lake!: GainNode; private skid!: GainNode; private horn!: GainNode; private wind!: GainNode;
  private bird = 3;
  private volume = 0.7;

  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = this.ctx = new AudioContext(), m = this.master = c.createGain();
    m.gain.value = this.volume; m.connect(c.destination);
    const b = this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, freq: number, q: number) => {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = b; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
      s.connect(f).connect(g).connect(m); s.start(0, Math.random() * 2); return g;
    };
    this.lake = loop('lowpass', 420, 0.3); this.skid = loop('bandpass', 1900, 5); this.wind = loop('lowpass', 700, 0.2);
    const o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; g.gain.value = 0;
    o.connect(f); o2.connect(f); f.connect(g).connect(m); o.start(); o2.start();
    this.engine = { o, o2, f, g };
    const h = this.horn = c.createGain(); h.gain.value = 0; h.connect(m);
    for (const q of [392, 494]) { const s = c.createOscillator(); s.type = 'square'; s.frequency.value = q; const k = c.createGain(); k.gain.value = 0.06; s.connect(k).connect(h); s.start(); }
  }

  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  pause(on: boolean) { if (this.ctx) this.master.gain.setTargetAtTime(on ? 0 : this.volume, this.ctx.currentTime, 0.1); }

  private burst(freq: number, q: number, gain: number, dur: number) {
    if (!this.ctx) return;
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(gain, c.currentTime); g.gain.exponentialRampToValueAtTime(0.0005, c.currentTime + dur);
    s.connect(f).connect(g).connect(this.master); s.start(c.currentTime, Math.random() * 2, dur);
  }
  step(run: boolean) { this.burst(320 + Math.random() * 160, 1.1, run ? 0.5 : 0.28, 0.09); }
  door() { this.burst(160, 1.5, 1.4, 0.2); }
  crash(v: number) { this.burst(240, 0.7, Math.min(2.5, v * 0.5), 0.35); }

  private tweet() {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain(), t = c.currentTime, n = 2 + Math.floor(Math.random() * 4), f = 2600 + Math.random() * 1800;
    g.gain.value = 0;
    for (let i = 0; i < n; i++) { const a = t + i * 0.13; o.frequency.setValueAtTime(f, a); o.frequency.exponentialRampToValueAtTime(f * (0.75 + Math.random() * 0.6), a + 0.08); g.gain.setValueAtTime(0.0001, a); g.gain.exponentialRampToValueAtTime(0.022, a + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, a + 0.1); }
    o.connect(g).connect(this.master); o.start(t); o.stop(t + n * 0.13 + 0.1);
  }

  update(dt: number, s: { car: { speed: number; throttle: number; slip: boolean } | null; horn: boolean; shore: number; night: number }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, set = (p: AudioParam, v: number, k = 0.08) => p.setTargetAtTime(v, t, k), v = Math.abs(s.car?.speed ?? 0);
    const gears = [0, 7, 13, 20, 28, 99], k = gears.findIndex((g) => v < g) - 1, rpm = s.car ? 0.22 + 0.78 * Math.min(1, (v - gears[k]) / (Math.min(gears[k + 1], 40) - gears[k]) * 0.75 + (k ? 0.25 : 0)) : 0;
    set(this.engine.o.frequency, 28 + rpm * 125); set(this.engine.o2.frequency, 14 + rpm * 62); set(this.engine.f.frequency, 170 + rpm * 700 + (s.car?.throttle ?? 0) * 700);
    set(this.engine.g.gain, s.car ? 0.05 + 0.09 * s.car.throttle + rpm * 0.03 : 0);
    set(this.wind.gain, Math.min(0.22, v * 0.006)); set(this.skid.gain, s.car?.slip ? 0.16 : 0); set(this.horn.gain, s.car && s.horn ? 1 : 0, 0.01);
    set(this.lake.gain, 0.16 * Math.exp(-s.shore / 45) * (0.75 + 0.25 * Math.sin(t * 0.9)), 0.3);
    this.bird -= dt;
    if (this.bird < 0) { this.bird = 1.5 + Math.random() * 7; if (s.night < 0.4 && !s.car) this.tweet(); }
  }
}
