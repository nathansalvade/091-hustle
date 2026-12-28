/** Suoni sintetizzati: nessun file esterno, nessuna licenza da gestire. */
export class Sound {
  private ctx?: AudioContext;
  private master!: GainNode;
  private game!: GainNode; // tutto cio' che si sente giocando
  private shoreMenu!: GainNode; private lapping!: GainNode; // lago del menu
  private inMenu = true;
  private noise!: AudioBuffer;
  private engine!: { o: OscillatorNode; o2: OscillatorNode; f: BiquadFilterNode; g: GainNode };
  private lake!: GainNode; private skid!: GainNode; private horn!: GainNode; private wind!: GainNode;
  private bird = 3;
  private volume = 0.7;

  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = this.ctx = new AudioContext(), out = this.master = c.createGain(), m = this.game = c.createGain();
    out.gain.value = this.volume; out.connect(c.destination);
    m.gain.value = this.inMenu ? 0 : 1; m.connect(out);
    const b = this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, freq: number, q: number, to: GainNode = m) => {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = b; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
      s.connect(f).connect(g).connect(to); s.start(0, Math.random() * 2); return g;
    };
    // lago del menu: fondo grave e sciabordio che va e viene
    const calm = this.shoreMenu = c.createGain(); calm.gain.value = 0; calm.connect(out);
    loop('lowpass', 380, 0.2, calm).gain.value = 0.13;
    this.lapping = loop('bandpass', 760, 0.6, calm); this.lapping.gain.value = 0.02;
    for (const [hz, depth] of [[0.13, 0.014], [0.21, 0.009]]) { const s = c.createOscillator(), k = c.createGain(); s.frequency.value = hz; k.gain.value = depth; s.connect(k).connect(this.lapping.gain); s.start(); }
    this.menu(this.inMenu);
    this.lake = loop('lowpass', 420, 0.3); this.skid = loop('bandpass', 1900, 5); this.wind = loop('lowpass', 700, 0.2);
    const o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; g.gain.value = 0;
    o.connect(f); o2.connect(f); f.connect(g).connect(m); o.start(); o2.start();
    this.engine = { o, o2, f, g };
    const h = this.horn = c.createGain(); h.gain.value = 0; h.connect(m);
    for (const q of [392, 494]) { const s = c.createOscillator(); s.type = 'square'; s.frequency.value = q; const k = c.createGain(); k.gain.value = 0.06; s.connect(k).connect(h); s.start(); }
  }

  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }
  /** Nel menu tace la citta' e resta il lago. */
  menu(on: boolean) {
    this.inMenu = on;
    if (!this.ctx) return;
    this.game.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.1); this.shoreMenu.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, on ? 0.8 : 0.15);
  }
  /** Tocchi del menu: brevi note morbide. */
  ui(kind: 'move' | 'ok' | 'back') {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    const note = (f: number, at: number, gain: number, dur: number) => {
      const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(gain, t + at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
      o.connect(g).connect(this.master); o.start(t + at); o.stop(t + at + dur + 0.02);
    };
    if (kind === 'move') note(880, 0, 0.018, 0.09);
    else if (kind === 'ok') { note(587.3, 0, 0.045, 0.28); note(880, 0.06, 0.04, 0.4); }
    else { note(587.3, 0, 0.035, 0.22); note(440, 0.05, 0.035, 0.3); }
  }

  private burst(freq: number, q: number, gain: number, dur: number) {
    if (!this.ctx) return;
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(gain, c.currentTime); g.gain.exponentialRampToValueAtTime(0.0005, c.currentTime + dur);
    s.connect(f).connect(g).connect(this.game); s.start(c.currentTime, Math.random() * 2, dur);
  }
  step(run: boolean) { this.burst(320 + Math.random() * 160, 1.1, run ? 0.5 : 0.28, 0.09); }
  door() { this.burst(160, 1.5, 1.4, 0.2); }
  crash(v: number) { this.burst(240, 0.7, Math.min(2.5, v * 0.5), 0.35); }

  private tweet() {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain(), t = c.currentTime, n = 2 + Math.floor(Math.random() * 4), f = 2600 + Math.random() * 1800;
    g.gain.value = 0;
    for (let i = 0; i < n; i++) { const a = t + i * 0.13; o.frequency.setValueAtTime(f, a); o.frequency.exponentialRampToValueAtTime(f * (0.75 + Math.random() * 0.6), a + 0.08); g.gain.setValueAtTime(0.0001, a); g.gain.exponentialRampToValueAtTime(0.022, a + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, a + 0.1); }
    o.connect(g).connect(this.game); o.start(t); o.stop(t + n * 0.13 + 0.1);
  }

  update(dt: number, s: { car: { speed: number; throttle: number; slip: number } | null; horn: boolean; shore: number; night: number }) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, set = (p: AudioParam, v: number, k = 0.08) => p.setTargetAtTime(v, t, k), v = Math.abs(s.car?.speed ?? 0);
    const gears = [0, 7, 13, 20, 28, 99], k = gears.findIndex((g) => v < g) - 1, rpm = s.car ? 0.22 + 0.78 * Math.min(1, (v - gears[k]) / (Math.min(gears[k + 1], 40) - gears[k]) * 0.75 + (k ? 0.25 : 0)) : 0;
    set(this.engine.o.frequency, 28 + rpm * 125); set(this.engine.o2.frequency, 14 + rpm * 62); set(this.engine.f.frequency, 170 + rpm * 700 + (s.car?.throttle ?? 0) * 700);
    set(this.engine.g.gain, s.car ? 0.05 + 0.09 * s.car.throttle + rpm * 0.03 : 0);
    set(this.wind.gain, Math.min(0.22, v * 0.006)); set(this.skid.gain, 0.2 * (s.car?.slip ?? 0)); set(this.horn.gain, s.car && s.horn ? 1 : 0, 0.01);
    set(this.lake.gain, 0.16 * Math.exp(-s.shore / 45) * (0.75 + 0.25 * Math.sin(t * 0.9)), 0.3);
    this.bird -= dt;
    if (this.bird < 0) { this.bird = 1.5 + Math.random() * 7; if (s.night < 0.4 && !s.car) this.tweet(); }
  }
}
