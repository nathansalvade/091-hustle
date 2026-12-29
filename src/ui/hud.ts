import './style.css';

const el = <T extends Element>(s: string) => document.querySelector<T>(s)!;

/** Arco del tachimetro: 240 gradi, da sinistra in basso a destra in basso. */
const SWEEP = 240, R = 88;
const point = (deg: number, r: number) => { const a = ((deg + 150) * Math.PI) / 180; return `${(100 + Math.cos(a) * r).toFixed(2)} ${(100 + Math.sin(a) * r).toFixed(2)}`; };
const arc = (r: number) => `M${point(0, r)}A${r} ${r} 0 1 1 ${point(SWEEP, r)}`;
/** Tacche ogni 20 km/h, numerate ogni 40. */
const marks = (max: number) => Array.from({ length: Math.floor(max / 20) + 1 }, (_, i) => {
  const d = (i * 20 * SWEEP) / max, long = i % 2 === 0, [x, y] = point(d, 63).split(' ');
  return `<path d="M${point(d, long ? 74 : 78)}L${point(d, 82)}"/>${long ? `<text x="${x}" y="${y}">${i * 20}</text>` : ''}`;
}).join('');

export class Hud {
  readonly mini: HTMLCanvasElement;
  readonly big: HTMLCanvasElement;
  private noteTimer = 0;
  private scale = 0; // fondo scala del tachimetro

  constructor() {
    document.body.insertAdjacentHTML('beforeend', `
      <div id="hud" hidden>
        <div id="mini"><canvas width="480" height="480" aria-label="Minimappa"></canvas><b aria-hidden="true">N</b></div>
        <p id="street"></p>
        <p id="clock"></p><p id="fps" hidden></p><p id="hint"></p><p id="note" role="status"></p>
        <div id="dash" hidden>
          <svg viewBox="0 0 200 172" aria-hidden="true"><g id="marks"></g><path class="fondo" d="${arc(R)}"/><path id="needle" d="${arc(R)}" pathLength="100"/><path class="fondo giri" d="${arc(95)}"/><path id="revs" d="${arc(95)}" pathLength="100"/></svg>
          <strong id="kmh">0</strong><span>km/h</span><em id="gear">D1</em>
        </div>
        <p id="credit">© swisstopo · © OpenStreetMap contributors</p>
      </div>
      <canvas id="big" hidden aria-label="Mappa di Locarno"></canvas><p id="legenda" hidden></p>`);
    this.mini = el('#mini canvas'); this.big = el('#big');
  }

  show(on: boolean) { el<HTMLElement>('#hud').hidden = !on; }
  /** Mappa grande e, sotto, i comandi per tastiera o gamepad. */
  map(open: boolean, pad = false) {
    const l = el<HTMLElement>('#legenda'); this.big.hidden = l.hidden = !open;
    if (open) l.textContent = pad ? 'Levetta: spostare · RT e LT: ingrandire e ridurre · A: dove sono · Select: chiudere' : 'Rotella o + e −: ingrandire e ridurre · Trascina o WASD: spostare · Spazio: dove sono · M: chiudere';
  }
  /** Fotogrammi al secondo; `null` li nasconde. */
  frames(v: string | null) { const e = el<HTMLElement>('#fps'); e.hidden = v === null; if (v !== null) e.textContent = v; }
  text(id: 'street' | 'clock' | 'hint' | 'kmh' | 'gear', t: string) { const e = el(`#${id}`); if (e.textContent !== t) e.textContent = t; }
  note(t: string) { const e = el('#note'); e.textContent = t; e.classList.add('on'); clearTimeout(this.noteTimer); this.noteTimer = window.setTimeout(() => e.classList.remove('on'), 3500); }

  /** Strumenti di guida; `null` quando si e' a piedi. */
  dash(d: { kmh: number; max: number; revs: number; gear: string } | null) {
    const box = el<HTMLElement>('#dash');
    if (box.hidden === !!d) box.hidden = !d;
    if (!d) return;
    if (this.scale !== d.max) { this.scale = d.max; el('#marks').innerHTML = marks(d.max); }
    const v = Math.abs(d.kmh), fill = (id: string, t: number) => { const s = `${(Math.min(1, t) * 100).toFixed(1)} 200`, e = el(id); if (e.getAttribute('stroke-dasharray') !== s) e.setAttribute('stroke-dasharray', s); };
    this.text('kmh', String(Math.round(v))); this.text('gear', d.gear);
    fill('#needle', v / d.max); fill('#revs', d.revs);
    box.classList.toggle('retro', d.gear === 'R');
  }
}
