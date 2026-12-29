/** Regime al minimo, sulla scala da 0 a 1 del contagiri. */
const IDLE = 0.13;

/**
 * Cambio automatico: decide marcia e giri per strumenti e suono, non la forza alle ruote.
 * Con poco gas sale presto, a fondo tira fino in alto; fra salita e scalata c'e' un margine, cosi' non va avanti e indietro.
 */
export class Gearbox {
  gear = 0; // 0 = prima
  revs = IDLE;
  /** Vero durante la cambiata: il motore perde voce per un attimo. */
  get shifting() { return this.pause > 0; }
  private pause = 0;
  private readonly tops: number[];
  constructor(vmax: number, n: number) { this.tops = Array.from({ length: n }, (_, i) => vmax * ((i + 1) / n) ** 0.8); }

  /** Velocita' in m/s, gas da 0 a 1; `spin`: ruote motrici che pattinano, da 0 a 1. */
  step(speed: number, gas: number, spin: number, dt: number) {
    const v = Math.abs(speed), last = this.tops.length - 1; this.pause = Math.max(0, this.pause - dt);
    const at = (g: number) => v / this.tops[g], up = 0.5 + 0.44 * gas;
    if (speed < -0.5) this.gear = 0;
    else if (!this.pause) {
      if (this.gear < last && at(this.gear) > up) { this.gear++; this.pause = 0.22; }
      else if (this.gear > 0 && at(this.gear - 1) < up * 0.72) { this.gear--; this.pause = 0.16; }
    }
    // da fermi la frizione slitta: col gas i giri salgono prima dell'auto
    const slip = gas * 0.3 * Math.max(0, 1 - v / 5), want = Math.min(1, Math.max(IDLE + slip, at(this.gear)) + spin * 0.25 * gas);
    this.revs += (want - this.revs) * (1 - Math.exp(-dt * (this.pause ? 16 : 9)));
  }
  reset() { this.gear = 0; this.revs = IDLE; this.pause = 0; }
}
