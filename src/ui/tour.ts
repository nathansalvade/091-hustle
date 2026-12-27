import * as THREE from 'three';

type P = [number, number, number];
export interface Shot { name: string; eye: [P, P]; at: [P, P] }
export interface View { eye: THREE.Vector3; at: THREE.Vector3; hour?: number; fov?: number }

/** Vedute dell'apertura: x, z in metri locali, y assoluta sopra l'origine; ognuna va dal primo al secondo punto. */
export const SHOTS: Shot[] = [
  { name: 'lago', eye: [[420, 16, 120], [384, 20, 96]], at: [[60, 20, -190], [50, 24, -190]] },
  { name: 'Piazza Grande', eye: [[-150, 12, -30], [-174, 10, -29]], at: [[-270, 15, -14], [-280, 17, -12]] },
  { name: 'stazione', eye: [[198, 15.5, -309], [212, 14.5, -303]], at: [[228, 18, -338], [234, 18.5, -338]] },
  { name: 'Castello Visconteo', eye: [[-314, 26, 148], [-322, 23, 153]], at: [[-390, 8, 178], [-392, 9, 180]] },
  { name: 'montagne', eye: [[330, 60, -40], [300, 68, -20]], at: [[-300, 95, -330], [-300, 100, -310]] },
  { name: 'porto', eye: [[306, 12, -150], [286, 13, -138]], at: [[-60, 20, -20], [-60, 22, -30]] },
];
const SECONDS = 13, FOV = 42;

/** Luce dorata del primo mattino, che arriva dal lago sulle facciate, finche' chi gioca non sceglie un'altra ora. */
export const GOLDEN = 6.8;

/** Telecamera lenta del menu di apertura. */
export class Tour {
  hour = GOLDEN;
  calm = false;
  index = 0;
  private t = 0;
  private readonly view: View = { eye: new THREE.Vector3(), at: new THREE.Vector3(), fov: FOV };

  restart() { this.index = this.t = 0; }
  get due() { return this.t >= SECONDS; }
  next() { this.index = (this.index + 1) % SHOTS.length; this.t = 0; }

  /** `hold`: la nuova veduta aspetta ferma che i suoi dettagli siano pronti. */
  frame(dt: number, hold = false): View {
    if (!hold) this.t += dt;
    return this.at(this.index, this.calm ? 0.5 : Math.min(1, this.t / SECONDS));
  }

  at(i: number, k: number): View {
    const s = SHOTS[i], e = k * k * (3 - 2 * k) * 0.4 + k * 0.6; // quasi lineare, con attacco e arrivo morbidi
    const mix = (out: THREE.Vector3, [a, b]: [P, P]) => out.set(a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e);
    mix(this.view.eye, s.eye); mix(this.view.at, s.at); this.view.hour = this.hour;
    return this.view;
  }
}

/** Copia dell'ultimo fotogramma che svanisce sopra quello nuovo. */
export class Dissolve {
  private readonly c = document.createElement('canvas');
  busy = false;
  private turn = 0;
  constructor(private readonly view: HTMLCanvasElement) { this.c.id = 'velo'; view.after(this.c); }

  /** Da chiamare subito dopo il disegno, prima che il browser svuoti il buffer. */
  start(pending: () => boolean, seconds: number) {
    const turn = ++this.turn, t0 = performance.now();
    this.c.width = this.view.width; this.c.height = this.view.height;
    this.c.getContext('2d')!.drawImage(this.view, 0, 0);
    const { filter, scale } = getComputedStyle(this.view); Object.assign(this.c.style, { filter, scale }); // resta sfocato se lo era la scena
    this.c.style.setProperty('--durata', `${seconds}s`);
    this.c.className = 'pieno'; this.busy = true;
    const wait = () => {
      if (turn !== this.turn) return;
      if (pending() && performance.now() - t0 < 3000) { setTimeout(wait, 50); return; }
      setTimeout(() => { if (turn === this.turn) { this.c.className = 'svanisce'; this.busy = false; } }, 90);
    };
    setTimeout(wait, 60);
  }
}
