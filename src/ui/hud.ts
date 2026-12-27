import './style.css';

const el = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

export class Hud {
  readonly mini: HTMLCanvasElement;
  readonly big: HTMLCanvasElement;
  private noteTimer = 0;

  constructor() {
    document.body.insertAdjacentHTML('beforeend', `
      <div id="hud" hidden>
        <div id="mini"><canvas width="440" height="440" aria-label="Minimappa"></canvas><p id="street"></p></div>
        <p id="clock"></p><p id="hint"></p><p id="note" role="status"></p>
        <div id="dash" hidden><strong id="kmh">0</strong><span>km/h</span><em id="gear">D</em></div>
        <p id="credit">© swisstopo · © OpenStreetMap contributors</p>
      </div>
      <canvas id="big" hidden aria-label="Mappa di Locarno"></canvas>`);
    this.mini = el('#mini canvas'); this.big = el('#big');
  }

  show(on: boolean) { el('#hud').hidden = !on; }
  map(open: boolean) { this.big.hidden = !open; if (open) { this.big.width = innerWidth * devicePixelRatio; this.big.height = innerHeight * devicePixelRatio; } }
  text(id: 'street' | 'clock' | 'hint', t: string) { const e = el(`#${id}`); if (e.textContent !== t) e.textContent = t; }
  note(t: string) { const e = el('#note'); e.textContent = t; e.classList.add('on'); clearTimeout(this.noteTimer); this.noteTimer = window.setTimeout(() => e.classList.remove('on'), 3500); }
  dash(kmh: number | null, reverse = false) { el('#dash').hidden = kmh === null; if (kmh !== null) { el('#kmh').textContent = String(Math.round(Math.abs(kmh))); el('#gear').textContent = reverse ? 'R' : 'D'; } }
}
