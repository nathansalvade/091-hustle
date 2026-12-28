/** Tastiera, mouse e gamepad ridotti a poche azioni indipendenti dal dispositivo. */
export class Input {
  private readonly keys = new Set<string>();
  private readonly pressed = new Set<string>();
  private padPrev: boolean[] = [];
  private dx = 0;
  private dy = 0;
  enabled = false;
  padActive = false;
  sensitivity = 1;
  /** Spostamenti nel menu col gamepad, validi per l'ultimo fotogramma letto. */
  menu = { up: false, down: false, left: false, right: false, ok: false, back: false };
  private tilt = [0, 0];
  private letting = false;

  constructor(private readonly el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (this.enabled && ['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('mousemove', (e) => {
      if (this.enabled && (document.pointerLockElement === el || e.buttons & 1)) { this.dx += e.movementX; this.dy += e.movementY; }
    });
  }

  /** Falso se il browser rifiuta la cattura del mouse. */
  async lock() { try { await this.el.requestPointerLock?.(); return true; } catch { return false; } }
  unlock() { if (document.pointerLockElement) { this.letting = true; document.exitPointerLock(); } }
  /** Vero, una volta sola, se il mouse e' stato liberato dal gioco e non da chi gioca con Esc. */
  freed() { const was = this.letting; this.letting = false; return was; }

  private pad() { return [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected && p.mapping === 'standard') ?? null; }
  private any(...k: string[]) { return k.some((x) => this.keys.has(x)); }
  /** Per i test automatici. */
  hold(code: string, on: boolean) { if (on) { this.keys.add(code); this.pressed.add(code); } else this.keys.delete(code); }

  /** Da chiamare una volta per fotogramma. */
  read() {
    const p = this.pad(), dead = (v: number) => (Math.abs(v) < 0.14 ? 0 : v);
    const edge = (k: number) => !!p?.buttons[k]?.pressed && !this.padPrev[k];
    const hit = (...k: string[]) => k.some((x) => this.pressed.has(x));
    const ax = (i: number) => dead(p?.axes[i] ?? 0), bt = (i: number) => p?.buttons[i]?.value ?? 0;
    this.padActive ||= !!p && (p.buttons.some((b) => b.pressed) || p.axes.some((a) => Math.abs(a) > 0.3));
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    const on = this.enabled;
    const out = {
      x: on ? clamp(+this.any('KeyD', 'ArrowRight') - +this.any('KeyA', 'ArrowLeft') + ax(0)) : 0,
      y: on ? clamp(+this.any('KeyW', 'ArrowUp') - +this.any('KeyS', 'ArrowDown') - ax(1)) : 0,
      gas: on ? clamp(+this.any('KeyW', 'ArrowUp') + bt(7)) : 0,
      brake: on ? clamp(+this.any('KeyS', 'ArrowDown') + bt(6)) : 0,
      handbrake: on && (this.any('Space') || bt(0) > 0.5),
      run: on && (this.any('ShiftLeft', 'ShiftRight') || bt(10) > 0.5 || bt(1) > 0.5),
      jump: on && (hit('Space') || edge(0)),
      use: on && (hit('KeyE') || edge(3)),
      view: on && (hit('KeyV') || edge(5)),
      map: on && (hit('KeyM') || edge(8)),
      reset: on && (hit('KeyR') || edge(12)),
      time: on ? +hit('KeyT') : 0,
      horn: on && (this.any('KeyH') || bt(11) > 0.5),
      pause: hit('Escape', 'KeyP') || edge(9),
      lookX: on ? this.dx * 0.0023 * this.sensitivity + ax(2) * 0.045 * this.sensitivity : 0,
      lookY: on ? this.dy * 0.0023 * this.sensitivity + ax(3) * 0.03 * this.sensitivity : 0,
    };
    const lean = [0, 1].map((i) => Math.sign(ax(i)) * +(Math.abs(ax(i)) > 0.55)), flick = (i: number, s: number) => lean[i] === s && this.tilt[i] !== s;
    this.menu = { up: edge(12) || flick(1, -1), down: edge(13) || flick(1, 1), left: edge(14) || flick(0, -1), right: edge(15) || flick(0, 1), ok: edge(0), back: edge(1) };
    this.tilt = lean;
    this.padPrev = p ? p.buttons.map((b) => b.pressed) : [];
    this.pressed.clear();
    this.dx = this.dy = 0;
    return out;
  }
}
export type Actions = ReturnType<Input['read']>;
