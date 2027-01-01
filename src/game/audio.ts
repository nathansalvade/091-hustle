import type { Voice } from './carspec';

/** Suolo sotto i piedi: cambia il suono dei passi. */
export type Ground = 'asfalto' | 'pietra' | 'legno' | 'ghiaia' | 'erba';
/** Passi: [frequenza, risonanza, volume, durata] del tacco e della punta. */
const STEPS: Record<Ground, readonly [readonly [number, number, number, number], readonly [number, number, number, number]]> = {
  asfalto: [[330, 1.1, 0.3, 0.08], [1500, 0.8, 0.045, 0.05]],
  pietra: [[430, 1.5, 0.3, 0.07], [2300, 1.2, 0.08, 0.045]],
  legno: [[170, 3.4, 0.62, 0.13], [900, 1.4, 0.07, 0.05]],
  ghiaia: [[620, 0.6, 0.2, 0.11], [3400, 0.5, 0.12, 0.14]],
  erba: [[240, 0.7, 0.16, 0.12], [1900, 0.4, 0.05, 0.16]],
};

export interface Ears {
  /** Auto guidata; `cabin`: si ascolta da dentro l'abitacolo. */
  car: { speed: number; throttle: number; slip: number; revs: number; shifting: boolean; voice: Voice; cabin: boolean } | null;
  horn: boolean; shore: number; night: number; /** vicinanza e forza di un fiume, da 0 a 1 */ river: number; /** quota sul lago in metri: in alto si sente il vento */ up: number;
  /** Quanta gente c'e' vicino, da 0 a 1. */ people: number;
  /** Quanto verde c'e' attorno, da 0 a 1: di notte ci cantano i grilli. */ green: number;
  /** Auto di passaggio piu' vicina: distanza, velocita' e lato (-1 sinistra, 1 destra). */ passing: { d: number; v: number; side: number } | null;
  /** L'autobus: distanza, velocita', sforzo del motore e lato. */ bus?: { d: number; v: number; load: number; side: number } | null;
}

/** Rintocchi per un'ora del giorno: da 1 a 12, come un campanile. */
export const tolls = (hour: number) => ((Math.floor(hour) + 11) % 12) + 1;

/** Suoni sintetizzati: nessun file esterno, nessuna licenza da gestire. */
export class Sound {
  private ctx?: AudioContext;
  private master!: GainNode;
  private game!: GainNode; // tutto cio' che si sente giocando
  private city!: GainNode; // la citta' attorno: lago, uccelli, voci, campane
  private shoreMenu!: GainNode; private lapping!: GainNode; // lago del menu
  private inMenu = true;
  private noise!: AudioBuffer;
  private engine!: { o: OscillatorNode; o2: OscillatorNode; body: GainNode; f: BiquadFilterNode; g: GainNode; grit: GainNode; beat: GainNode };
  private lake!: GainNode; private skid!: GainNode; private horn!: GainNode; private wind!: GainNode; private tyre!: GainNode; private murmur!: GainNode; private crickets!: GainNode; private stream!: GainNode; private splash!: GainNode; private breeze!: { g: GainNode; f: BiquadFilterNode };
  private pass!: { g: GainNode; f: BiquadFilterNode; p: StereoPannerNode };
  private coach!: { o: OscillatorNode; o2: OscillatorNode; f: BiquadFilterNode; g: GainNode; roll: GainNode; p: StereoPannerNode };
  private bird = 3; private gull = 5;
  private volume = 0.7; private around = 1;

  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = this.ctx = new AudioContext(), out = this.master = c.createGain(), m = this.game = c.createGain(), a = this.city = c.createGain();
    // un limitatore in fondo: clacson, urto e motore insieme non gracchiano
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -8; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.18;
    out.gain.value = this.volume; out.connect(lim).connect(c.destination);
    m.gain.value = this.inMenu ? 0 : 1; m.connect(out); a.gain.value = this.around; a.connect(m);
    const b = this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, freq: number, q: number, to: AudioNode = m) => {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = b; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0;
      s.connect(f).connect(g).connect(to); s.start(0, Math.random() * 2); return { g, f };
    };
    const sway = (to: AudioParam, hz: number, depth: number, type: OscillatorType = 'sine') => { const s = c.createOscillator(), k = c.createGain(); s.type = type; s.frequency.value = hz; k.gain.value = depth; s.connect(k).connect(to); s.start(); return k; };
    // lago del menu: fondo grave e sciabordio che va e viene
    const calm = this.shoreMenu = c.createGain(); calm.gain.value = 0; calm.connect(out);
    loop('lowpass', 380, 0.2, calm).g.gain.value = 0.13;
    this.lapping = loop('bandpass', 760, 0.6, calm).g; this.lapping.gain.value = 0.02;
    sway(this.lapping.gain, 0.13, 0.014); sway(this.lapping.gain, 0.21, 0.009);
    this.menu(this.inMenu);
    this.lake = loop('lowpass', 420, 0.3, a).g; this.skid = loop('bandpass', 1900, 5).g; this.wind = loop('lowpass', 700, 0.2).g; this.tyre = loop('bandpass', 260, 0.5).g;
    // fiume: fondo largo e, sopra, lo scroscio che non sta mai fermo
    this.stream = loop('lowpass', 900, 0.2, a).g; const sp = this.splash = c.createGain(); sp.gain.value = 0; sp.connect(a);
    for (const [f, hz] of [[1500, 0.31], [2600, 0.47]] as const) { const l = loop('bandpass', f, 0.9, sp).g; l.gain.value = 0.5; sway(l.gain, hz, 0.2); sway(l.gain, hz * 5.1, 0.12); }
    this.breeze = loop('bandpass', 420, 0.8, a);
    // brusio di voci: due fasce del parlato che si gonfiano per conto loro
    const crowd = this.murmur = c.createGain(); crowd.gain.value = 0; crowd.connect(a);
    for (const [f, hz] of [[310, 0.37], [620, 0.53]] as const) { const l = loop('bandpass', f, 1.6, crowd).g; l.gain.value = 0.5; sway(l.gain, hz, 0.22); sway(l.gain, hz * 7.3, 0.12); }
    // grilli: una nota acuta tagliata a trilli
    const cr = this.crickets = c.createGain(); cr.gain.value = 0; cr.connect(a);
    for (const [f, rate, pulse] of [[4380, 31, 1.35], [4710, 27, 0.95]]) { const o = c.createOscillator(), g = c.createGain(), h = c.createGain(); o.frequency.value = f; g.gain.value = 0.5; h.gain.value = 0.35; sway(g.gain, rate, 0.5); sway(h.gain, pulse, 0.35, 'square'); o.connect(g).connect(h).connect(cr); o.start(); }
    // motore: scoppi, un'ottava sotto per il corpo, soffio di aspirazione che batte con gli scoppi
    const o = c.createOscillator(), o2 = c.createOscillator(), body = c.createGain(), f = c.createBiquadFilter(), g = c.createGain(), beat = c.createGain(), grit = loop('bandpass', 480, 0.7, f).g;
    o.type = 'sawtooth'; o2.type = 'square'; f.type = 'lowpass'; g.gain.value = body.gain.value = beat.gain.value = 0;
    o.connect(f); o2.connect(body).connect(f); o2.connect(beat).connect(grit.gain); f.connect(g).connect(m); o.start(); o2.start();
    this.engine = { o, o2, body, f, g, grit, beat };
    // auto di passaggio: rotolamento che cresce, passa di lato e si allontana
    const p = c.createStereoPanner(), via = loop('lowpass', 500, 0.4, p); p.connect(a); this.pass = { g: via.g, f: via.f, p };
    // autobus: diesel lento e cupo, con il rotolamento delle ruote grandi
    { const o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(), k = c.createGain(), roll = loop('lowpass', 330, 0.4, p).g; o.type = 'sawtooth'; o2.type = 'triangle'; f.type = 'lowpass'; f.frequency.value = 260; f.Q.value = 0.8; g.gain.value = 0; k.gain.value = 0.7; o.connect(f); o2.connect(k).connect(f); f.connect(g).connect(p).connect(a); o.start(); o2.start(); this.coach = { o, o2, f, g, roll, p }; }
    const h = this.horn = c.createGain(); h.gain.value = 0; h.connect(m);
    for (const q of [392, 494]) { const s = c.createOscillator(); s.type = 'square'; s.frequency.value = q; const k = c.createGain(); k.gain.value = 0.06; s.connect(k).connect(h); s.start(); }
  }

  setVolume(v: number, around = this.around) { this.volume = v; this.around = around; if (this.ctx) { this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); this.city.gain.setTargetAtTime(around, this.ctx.currentTime, 0.05); } }
  /** Nel menu tace la citta' e resta il lago. */
  menu(on: boolean) {
    this.inMenu = on;
    if (!this.ctx) return;
    this.game.gain.setTargetAtTime(on ? 0 : 1, this.ctx.currentTime, 0.1); this.shoreMenu.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, on ? 0.8 : 0.15);
  }
  /** Nota che nasce in fretta e si spegne da sola. */
  private note(f: number, at: number, gain: number, dur: number, to: AudioNode = this.master, type: OscillatorType = 'sine', attack = 0.008) {
    const c = this.ctx!, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(to); o.start(t); o.stop(t + dur + 0.02); return o;
  }
  /** Tocchi del menu: brevi note morbide. */
  ui(kind: 'move' | 'ok' | 'back') {
    if (!this.ctx) return;
    if (kind === 'move') this.note(880, 0, 0.018, 0.09);
    else if (kind === 'ok') { this.note(587.3, 0, 0.045, 0.28); this.note(880, 0.06, 0.04, 0.4); }
    else { this.note(587.3, 0, 0.035, 0.22); this.note(440, 0.05, 0.035, 0.3); }
  }

  private burst(freq: number, q: number, gain: number, dur: number, at = 0, to: AudioNode = this.game) {
    if (!this.ctx) return;
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + at;
    s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    s.connect(f).connect(g).connect(to); s.start(t, Math.random() * 2, dur);
  }
  step(run: boolean, on: Ground = 'asfalto') {
    const [heel, toe] = STEPS[on], k = (run ? 1.7 : 1) * (0.85 + Math.random() * 0.3), p = 0.88 + Math.random() * 0.26;
    this.burst(heel[0] * p, heel[1], heel[2] * k, heel[3]); this.burst(toe[0] * p, toe[1], toe[2] * k, toe[3], run ? 0.02 : 0.055);
  }
  /** Atterraggio dopo un salto: `v` e' la forza, da 0 a 1. */
  land(v: number, on: Ground = 'asfalto') { this.burst(110, 1.2, 0.7 + v, 0.16); this.step(true, on); }
  /** Clacson di un'altra auto, a `d` metri. */
  beep(d: number) { if (this.ctx) for (const f of [415, 523]) this.note(f, 0, 0.05 / (1 + d / 12), 0.42, this.city, 'square', 0.015); }
  door() { this.burst(160, 1.5, 1.4, 0.2); this.burst(900, 1.2, 0.2, 0.06, 0.02); }
  /** Urto a `d` metri; `v`: cambio di velocita' in m/s. Piano e' un tonfo di plastica, forte piega la lamiera, molto forte rompe i vetri. */
  crash(v: number, d = 0) {
    const far = 1 / (1 + d / 9), p = 0.88 + Math.random() * 0.24, now = this.ctx?.currentTime ?? 0; if (far < 0.05 || (now - this.struck < 0.09 && v < this.blow)) return; this.struck = now; this.blow = v;
    this.burst(150 * p, 0.8, Math.min(2.4, 0.35 + v * 0.28) * far, 0.16 + Math.min(0.25, v * 0.025));
    if (v > 2.2) { this.burst(620 * p, 2.2, Math.min(1.3, v * 0.14) * far, 0.3, 0.012); this.burst(1750 * p, 3.2, Math.min(0.5, v * 0.05) * far, 0.22, 0.03); }
    if (v > 6.5) for (let i = 0; i < 9; i++) this.burst(4200 + Math.random() * 3600, 6, (0.06 + Math.random() * 0.14) * far, 0.05 + Math.random() * 0.09, 0.05 + i * 0.035 + Math.random() * 0.03);
  }
  private struck = -1; private blow = 0;
  /** Corpo che batte a terra o contro qualcosa: sordo, senza metallo. */
  thud(v: number, d: number) { const far = 1 / (1 + d / 8); if (far < 0.06) return; const k = Math.min(1, v / 7) * far; this.burst(85, 1.1, 1.5 * k, 0.17); this.burst(340, 0.8, 0.35 * k, 0.09, 0.008); }
  /** Aria compressa dell'autobus: porte che si aprono, si chiudono (con l'avviso) e freno di stazionamento. */
  air(kind: 'apre' | 'chiude' | 'freno', d: number) {
    const k = 1 / (1 + (d / 9) ** 2); if (k < 0.02) return;
    if (kind === 'freno') { this.burst(3400, 0.5, 0.2 * k, 0.55, 0.1, this.city); return; }
    this.burst(2500, 0.6, 0.17 * k, 0.7, 0, this.city); this.burst(210, 1.6, 0.55 * k, 0.16, kind === 'apre' ? 1.25 : 1.35, this.city);
    if (kind === 'chiude' && this.ctx) for (let i = 0; i < 3; i++) this.note(1180, i * 0.24, 0.028 * k, 0.15, this.city, 'triangle');
  }
  /** Stormo che si alza in volo: battiti rapidi che si allontanano. */
  wings(d: number) { const k = Math.min(1, 6 / Math.max(3, d)); for (let i = 0; i < 16; i++) this.burst(800 + Math.random() * 700, 0.8, 0.16 * k * (1 - i / 18), 0.05, i * 0.052 + Math.random() * 0.02, this.city); }

  /** Campane dell'ora: rintocchi di bronzo, piu' cupi e piano quando la torre e' lontana. */
  bells(n: number, d: number) {
    if (!this.ctx || this.inMenu) return;
    const loud = 0.11 * Math.exp(-d / 420); if (loud < 0.004) return;
    for (let i = 0; i < n; i++) for (const [k, g, dur] of [[0.5, 0.55, 3.6], [1, 1, 2.8], [1.19, 0.5, 1.9], [1.5, 0.35, 1.4], [2, 0.45, 1.1], [2.74, 0.2 * Math.exp(-d / 200), 0.6]]) this.note(311 * k, 0.05 + i * 1.7, loud * g, dur, this.city, 'sine', 0.006);
  }

  private tweet() {
    const c = this.ctx!, o = c.createOscillator(), g = c.createGain(), p = c.createStereoPanner(), t = c.currentTime, n = 2 + Math.floor(Math.random() * 4), f = 2600 + Math.random() * 1800, far = 0.4 + Math.random() * 0.6;
    g.gain.value = 0; p.pan.value = Math.random() * 1.6 - 0.8;
    for (let i = 0; i < n; i++) { const a = t + i * 0.13; o.frequency.setValueAtTime(f, a); o.frequency.exponentialRampToValueAtTime(f * (0.75 + Math.random() * 0.6), a + 0.08); g.gain.setValueAtTime(0.0001, a); g.gain.exponentialRampToValueAtTime(0.022 * far, a + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, a + 0.1); }
    o.connect(g).connect(p).connect(this.city); o.start(t); o.stop(t + n * 0.13 + 0.1);
  }
  /** Gabbiano: tre o quattro gridi che scendono. */
  private cry(near: number) {
    const n = 2 + Math.floor(Math.random() * 3), base = 1250 + Math.random() * 250;
    for (let i = 0; i < n; i++) { const o = this.note(base, i * 0.34, 0.02 * near, 0.28, this.city, 'triangle', 0.05), t = this.ctx!.currentTime + i * 0.34; o.frequency.setValueAtTime(base * 0.8, t); o.frequency.linearRampToValueAtTime(base * 1.25, t + 0.07); o.frequency.exponentialRampToValueAtTime(base * 0.7, t + 0.28); }
  }

  update(dt: number, s: Ears) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, set = (p: AudioParam, v: number, k = 0.08) => p.setTargetAtTime(v, t, k), v = Math.abs(s.car?.speed ?? 0), e = this.engine, c = s.car;
    if (c) {
      // il regime e' quello del contagiri; col gas il timbro si apre, durante la cambiata il motore respira
      const w = c.voice, x = Math.max(0, (c.revs - 0.13) / 0.87), hz = w.low * (w.high / w.low) ** x, load = c.shifting ? 0.15 : c.throttle, hush = c.cabin ? 0.55 : 1;
      set(e.o.frequency, hz, 0.035); set(e.o2.frequency, hz / 2, 0.035); set(e.body.gain, w.body);
      set(e.f.frequency, (150 + w.open * (0.22 + 0.4 * x + 0.75 * load * (0.4 + 0.6 * x))) * hush);
      set(e.grit.gain, w.grit * (0.5 + 0.6 * load), 0.05); set(e.beat.gain, w.grit * 0.55, 0.05);
      set(e.g.gain, w.gain * (0.045 + 0.075 * load + 0.03 * x) * (c.cabin ? 0.9 : 1));
    } else set(e.g.gain, 0);
    set(this.wind.gain, Math.min(0.2, v * v * 0.00028)); set(this.tyre.gain, Math.min(0.16, v * 0.0055)); set(this.skid.gain, 0.2 * (c?.slip ?? 0)); set(this.horn.gain, c && s.horn ? 1 : 0, 0.01);
    set(this.lake.gain, 0.16 * Math.exp(-s.shore / 45) * (0.75 + 0.25 * Math.sin(t * 0.9)), 0.3);
    const quiet = c ? 0.35 : 1;
    set(this.stream.gain, 0.17 * s.river * (c ? 0.45 : 1), 0.5); set(this.splash.gain, 0.10 * s.river ** 1.6 * quiet, 0.5);
    const gust = 0.5 + 0.3 * Math.sin(t * 0.23) + 0.2 * Math.sin(t * 0.61 + 1); set(this.breeze.g.gain, 0.05 * Math.min(1, Math.max(0, s.up - 40) / 500) * gust * quiet, 0.9); set(this.breeze.f.frequency, 300 + 260 * gust, 0.9);
    set(this.murmur.gain, 0.1 * s.people * quiet, 0.8); set(this.crickets.gain, 0.012 * s.green * Math.max(0, s.night * 1.6 - 0.6) * quiet, 0.8);
    const p = s.passing, near = p ? 1 / (1 + (p.d / 7) ** 2) : 0;
    set(this.pass.g.gain, p ? 0.55 * near * Math.min(1, p.v / 9) * quiet : 0, 0.12); if (p) { set(this.pass.f.frequency, 260 + p.v * 45 + near * 500, 0.12); set(this.pass.p.pan, p.side * 0.8, 0.12); }
    const b = s.bus, m = this.coach, bn = b ? 1 / (1 + (b.d / 8) ** 2) : 0;
    if (b && b.d < 90) { const hz = 27 + (b.v * 7.5 % 24) + b.load * 9; set(m.o.frequency, hz, 0.18); set(m.o2.frequency, hz * 2.01, 0.18); set(m.f.frequency, 170 + 330 * b.load + b.v * 12, 0.15); set(m.g.gain, 0.34 * bn * (0.4 + 0.6 * b.load) * quiet, 0.12); set(m.roll.gain, 0.5 * bn * Math.min(1, b.v / 9) * quiet, 0.12); set(m.p.pan, b.side * 0.8, 0.12); } else { set(m.g.gain, 0); set(m.roll.gain, 0); }
    this.bird -= dt; this.gull -= dt;
    if (this.bird < 0) { this.bird = (1.5 + Math.random() * 7) / (1 + s.green); if (s.night < 0.4 && !c) this.tweet(); }
    if (this.gull < 0) { this.gull = 6 + Math.random() * 14; const near = Math.exp(-s.shore / 90); if (s.night < 0.5 && !c && near > 0.12) this.cry(near); }
  }
}
