/**
 * Risoluzione che si adatta al computer: se i fotogrammi calano a lungo si disegnano meno pixel, senza toccare i dettagli scelti.
 * Risale solo dopo due minuti fluidi, per non oscillare.
 */
export class Pace {
  static readonly STEPS = [1, 0.85, 0.72, 0.6] as const;
  private level = 0; private slow = 0; private smooth = 0;
  private frames = 0; private even = 0; private capped = false;

  get scale() { return Pace.STEPS[this.level]; }
  /** Dopo un cambio di impostazioni si ricomincia da capo. */
  reset() { this.level = this.slow = this.smooth = this.frames = this.even = 0; this.capped = false; }

  /** `dt`: durata dell'ultimo fotogramma in secondi. Vero se la risoluzione e' cambiata. */
  frame(dt: number): boolean {
    if (dt > 1.5) return false; // finestra nascosta: non dice nulla sulla velocita'
    dt = Math.min(dt, 0.25); // un caricamento isolato pesa poco, una serie di fotogrammi lentissimi conta
    // 30 fotogrammi esatti e regolari sono un limite dello schermo o della batteria, non fatica: meno pixel non aiuterebbero
    const thirty = Math.abs(dt * 30 - 1) < 0.05; if (thirty && this.capped) return false;
    if (dt > 1 / 42) { this.frames++; this.even += +thirty; }
    this.slow = Math.max(0, this.slow + (dt > 1 / 42 ? dt : -dt * 2)); this.smooth = dt < 1 / 55 ? this.smooth + dt : Math.max(0, this.smooth - dt * 6);
    if (this.slow > 2.5 && this.level > 0 && this.even > this.frames * 0.95) { this.capped = true; this.level = this.slow = this.smooth = 0; return true; }
    if (this.slow > 2.5 && this.level < Pace.STEPS.length - 1) { this.level++; this.slow = this.smooth = this.frames = this.even = 0; return true; }
    // dopo due minuti fluidi vale la pena riprovare: magari era un altro programma a rubare tempo
    if (this.smooth > 120 && this.level > 0) { this.level--; this.smooth = 0; return true; }
    return false;
  }
}
