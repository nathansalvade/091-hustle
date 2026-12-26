import './style.css';

export interface Settings { quality: 'bassa' | 'media' | 'alta'; volume: number; sensitivity: number; dayMinutes: number }
const KEY = 'locarno3d.impostazioni';
const DEFAULTS: Settings = { quality: 'media', volume: 0.7, sensitivity: 1, dayMinutes: 24 };

export function loadSettings(): Settings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...DEFAULTS }; }
}

const CONTROLS: [string, string, string][] = [
  ['Muoversi / guidare', 'W A S D o frecce', 'Levetta sinistra, RT e LT'], ['Guardarsi intorno', 'Mouse', 'Levetta destra'], ['Correre', 'Maiusc', 'B'],
  ['Saltare / freno a mano', 'Spazio', 'A'], ['Salire e scendere dall’auto', 'E', 'Y'], ['Prima / terza persona', 'V', 'RB'], ['Mappa grande', 'M', 'Select'],
  ['Clacson', 'H', 'R3'], ['Rimetti in piedi l’auto', 'R', 'Croce su'], ['Avanza di un’ora', 'T', '—'], ['Pausa', 'Esc o P', 'Start'],
];

const el = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;

export class Hud {
  readonly mini: HTMLCanvasElement;
  readonly big: HTMLCanvasElement;
  settings = loadSettings();
  onPlay = () => {};
  onChange: (s: Settings) => void = () => {};
  onHour: (h: number) => void = () => {};
  private noteTimer = 0;

  constructor() {
    document.body.insertAdjacentHTML('beforeend', `
      <div id="hud" hidden>
        <div id="mini"><canvas width="440" height="440" aria-label="Minimappa"></canvas><p id="street"></p></div>
        <p id="clock"></p><p id="hint"></p><p id="note" role="status"></p>
        <div id="dash" hidden><strong id="kmh">0</strong><span>km/h</span><em id="gear">D</em></div>
        <p id="credit">© swisstopo · © OpenStreetMap contributors</p>
      </div>
      <canvas id="big" hidden aria-label="Mappa di Locarno"></canvas>
      <main id="menu">
        <header><h1>Locarno</h1><p>Dal vero, a piedi e in auto</p></header>
        <nav>
          <button id="play" disabled>Caricamento…</button>
          <button data-tab="controls">Comandi</button><button data-tab="settings">Impostazioni</button><button data-tab="about">Dati e licenze</button>
          <button id="quit" hidden>Esci</button>
        </nav>
        <progress id="load" max="1" value="0"></progress>
        <section id="controls" hidden><h2>Comandi</h2><table><tr><th></th><th>Tastiera</th><th>Gamepad</th></tr>${CONTROLS.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</table></section>
        <section id="settings" hidden><h2>Impostazioni</h2>
          <label>Qualità grafica <select id="s-quality"><option value="bassa">Bassa</option><option value="media">Media</option><option value="alta">Alta</option></select></label>
          <label>Volume <input id="s-volume" type="range" min="0" max="1" step="0.05"></label>
          <label>Sensibilità visuale <input id="s-sensitivity" type="range" min="0.3" max="2.5" step="0.1"></label>
          <label>Ora del giorno <input id="s-hour" type="range" min="0" max="23.9" step="0.1"></label>
          <label>Durata di un giorno <select id="s-dayMinutes"><option value="0">Ora ferma</option><option value="12">12 minuti</option><option value="24">24 minuti</option><option value="60">60 minuti</option></select></label>
        </section>
        <section id="about" hidden><h2>Dati e licenze</h2>
          <p><b>Fedeli ai dati.</b> Rilievo, rive, volumi e tetti degli edifici, ortofoto, posizione e altezza degli alberi, strade, nomi, montagne.</p>
          <p><b>Approssimati.</b> Colore dei muri, finestre, persiane, vetrine e portici, specie degli alberi senza indicazione, altezza dei muretti, forma dell’arredo urbano, posizione delle auto dentro i parcheggi.</p>
          <p>Edifici, terreno, ortofoto, LiDAR e modello del paesaggio: <b>© swisstopo</b> (swissBUILDINGS3D 3.0, swissALTI3D, swissALTIRegio, SWISSIMAGE, swissSURFACE3D, swissTLM3D).</p>
          <p>Strade, nomi, sensi unici e arredo: <b>© OpenStreetMap contributors</b>, licenza ODbL 1.0, openstreetmap.org/copyright.</p>
          <p>Motore: Three.js (MIT), Rapier (Apache 2.0), Electron (MIT).</p>
        </section>
      </main>`);
    this.mini = el('#mini canvas'); this.big = el('#big');
    document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      document.querySelectorAll<HTMLElement>('#menu section').forEach((s) => { s.hidden = s.id !== b.dataset.tab || !s.hidden; });
    }));
    el('#play').addEventListener('click', () => this.onPlay());
    if (navigator.userAgent.includes('Electron')) { const q = el('#quit'); q.hidden = false; q.addEventListener('click', () => window.close()); }
    for (const k of ['quality', 'volume', 'sensitivity', 'dayMinutes'] as const) {
      const i = el<HTMLInputElement>(`#s-${k}`);
      i.value = String(this.settings[k]);
      i.addEventListener('input', () => {
        this.settings = { ...this.settings, [k]: k === 'quality' ? i.value : Number(i.value) };
        try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* memoria non disponibile: valgono per questa partita */ }
        this.onChange(this.settings);
      });
    }
    el<HTMLInputElement>('#s-hour').addEventListener('input', (e) => this.onHour(Number((e.target as HTMLInputElement).value)));
  }

  progress(v: number) { el<HTMLProgressElement>('#load').value = v; }
  ready() { const b = el<HTMLButtonElement>('#play'); b.disabled = false; b.textContent = 'Gioca'; b.focus(); el('#load').hidden = true; }
  fail(e: unknown) { el('#play').textContent = 'Errore di caricamento'; const p = document.createElement('p'); p.className = 'error'; p.textContent = e instanceof Error ? e.message : String(e); el('#menu nav').after(p); }
  menu(open: boolean, hour = 0) {
    el('#menu').hidden = !open; el('#hud').hidden = open;
    if (open) { el('#play').textContent = 'Riprendi'; el('#play').focus(); el<HTMLInputElement>('#s-hour').value = String(hour); }
  }
  map(open: boolean) { this.big.hidden = !open; if (open) { this.big.width = innerWidth * devicePixelRatio; this.big.height = innerHeight * devicePixelRatio; } }
  text(id: 'street' | 'clock' | 'hint', t: string) { const e = el(`#${id}`); if (e.textContent !== t) e.textContent = t; }
  note(t: string) { const e = el('#note'); e.textContent = t; e.classList.add('on'); clearTimeout(this.noteTimer); this.noteTimer = window.setTimeout(() => e.classList.remove('on'), 3500); }
  dash(kmh: number | null, reverse = false) { el('#dash').hidden = kmh === null; if (kmh !== null) { el('#kmh').textContent = String(Math.round(Math.abs(kmh))); el('#gear').textContent = reverse ? 'R' : 'D'; } }
}
