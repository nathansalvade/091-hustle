import './menu.css';
import { arrow, dpadUp, face, key, mouse, shoulder, stick } from './icons';

export interface Settings { quality: 'bassa' | 'media' | 'alta'; volume: number; sensitivity: number; dayMinutes: number; calm: boolean;
  /** Campo visivo verticale in gradi. */ fov: number; /** Mostra i fotogrammi al secondo. */ fps: boolean; /** Verticale della visuale invertita. */ invert: boolean; /** Volume della citta' attorno. */ ambience: number; traffic: 'assente' | 'poco' | 'normale' }
const KEY = 'locarno3d.impostazioni';
const DEFAULTS: Settings = { quality: 'media', volume: 0.7, sensitivity: 1, dayMinutes: 24, calm: matchMedia('(prefers-reduced-motion: reduce)').matches, fov: 62, fps: false, invert: false, ambience: 1, traffic: 'normale' };
const FLAGS = ['calm', 'fps', 'invert'] as const, SLIDERS = ['volume', 'sensitivity', 'fov', 'ambience'] as const, WORDS = ['quality', 'traffic'] as const;
const within = <T extends string>(l: readonly T[], k: string): k is T => (l as readonly string[]).includes(k);

export function loadSettings(): Settings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...DEFAULTS }; }
}

/** Ponte verso Electron (electron/preload.cjs); assente quando il gioco gira nel browser. */
export interface Updater {
  /** `nuova` e' null se il gioco e' gia' aggiornato; `automatico` dice se si puo' installare da qui. */
  controlla(): Promise<{ nuova: string | null; automatico: boolean }>;
  scarica(avanzamento: (percento: number) => void): Promise<void>;
  installa(): Promise<void>;
  apriPagina(): Promise<void>;
}
declare global { interface Window { aggiornamenti?: Updater } }

export interface MenuMove { up: boolean; down: boolean; left: boolean; right: boolean; ok: boolean }
export type MenuSound = 'move' | 'ok' | 'back';

const CONTROLS: [string, string, string][] = [
  ['Muoversi, guidare', ['W', 'A', 'S', 'D'].map(key).join('') + '<em>o</em>' + arrow('su') + arrow('sinistra') + arrow('giu') + arrow('destra'), stick('L') + shoulder('RT') + shoulder('LT')],
  ['Guardarsi intorno', mouse, stick('R')], ['Correre', key('Maiusc'), face('B')], ['Saltare, freno a mano e derapata', key('Spazio'), face('A')],
  ['Salire e scendere dall’auto', key('E'), face('Y')], ['Prima o terza persona', key('V'), shoulder('RB')], ['Mappa grande', key('M'), shoulder('Select')], ['Nella mappa: ingrandire, spostare', key('+') + key('−') + mouse, shoulder('RT') + shoulder('LT') + stick('L')],
  ['Clacson', key('H'), stick('R', true) + '<em>premi</em>'], ['Rimettere in piedi l’auto', key('R'), dpadUp], ['Avanzare di un’ora', key('T'), '–'],
  ['Pausa', key('Esc') + key('P'), shoulder('Start')], ['Schermo intero', key('F11'), '–'],
];

const el = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const clock = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
const choice = (k: string, label: string, options: [string | number, string][]) =>
  `<div class="riga" role="radiogroup" aria-label="${label}"><span>${label}</span><div class="scelte">${options.map(([v, t]) => `<label><input type="radio" name="s-${k}" value="${v}"><span>${t}</span></label>`).join('')}</div></div>`;
const range = (k: string, label: string, min: number, max: number, step: number) =>
  `<label class="riga"><span>${label}</span><input id="s-${k}" type="range" min="${min}" max="${max}" step="${step}"><output></output></label>`;
const group = (title: string, ...rows: string[]) => `<div class="gruppo"><h3>${title}</h3><div>${rows.join('')}</div></div>`;
const screen = (id: string, title: string, body: string) => `<section id="${id}" aria-label="${title}" hidden><h2>${title}</h2><div class="corpo">${body}</div><button class="azione indietro">Indietro</button></section>`;
const SHOW: Record<string, (v: number) => string> = { ambience: (v) => `${Math.round(v * 100)}%`, fov: (v) => `${Math.round(v)}°`, volume: (v) => `${Math.round(v * 100)}%`, sensitivity: (v) => `${v.toFixed(1).replace('.', ',')}×`, hour: clock };

/** Menu di apertura e di pausa. */
export class Menu {
  settings = loadSettings();
  onPlay = () => {};
  onHome = () => {};
  /** Sfuma il fondo del pannello finche' sotto c'e' altro da leggere. */
  private more(c: HTMLElement) { c.classList.toggle('oltre', c.scrollTop + c.clientHeight < c.scrollHeight - 4); }
  onChange: (s: Settings) => void = () => {};
  onHour: (h: number) => void = () => {};
  onSound: (s: MenuSound) => void = () => {};
  private readonly root: HTMLElement;
  private readonly nav: HTMLElement;
  private readonly updater = window.aggiornamenti;

  constructor() {
    const item = (attr: string, label: string, about: string) => `<li><button ${attr} data-info="${about}">${label}</button></li>`;
    document.body.insertAdjacentHTML('beforeend', `
      <main id="menu">
        <header><h1>091-Hustle</h1><p id="sub">Locarno dal vero, a piedi e in auto</p><p id="where"></p></header>
        <nav aria-label="Menu"><ul>
          ${item('id="play" disabled', 'Caricamento', 'Si parte da Piazza Stazione, davanti alla stazione')}
          ${item('data-tab="controls"', 'Comandi', 'Tastiera, mouse e gamepad')}
          ${item('data-tab="settings"', 'Impostazioni', 'Grafica, audio, visuale e ora del giorno')}
          ${item('data-tab="about"', 'Dati e licenze', 'Da dove viene la città e chi ringraziare')}
          ${item('id="home" hidden', 'Torna al menu principale', 'La passeggiata ricomincerà dalla stazione')}
          ${item('id="quit" hidden', 'Esci', 'Chiude il gioco')}
        </ul><p id="info"></p></nav>
        <progress id="load" max="1" value="0" aria-label="Caricamento"></progress>
        ${screen('controls', 'Comandi', `<table><tr><th></th><th>Tastiera e mouse</th><th>Gamepad</th></tr>${CONTROLS.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('')}</table>`)}
        ${screen('settings', 'Impostazioni',
          group('Grafica', choice('quality', 'Qualità grafica', [['bassa', 'Bassa'], ['media', 'Media'], ['alta', 'Alta']]), range('fov', 'Campo visivo', 50, 85, 1), choice('calm', 'Riduci animazioni', [['false', 'No'], ['true', 'Sì']]), choice('fps', 'Fotogrammi al secondo', [['false', 'Nascosti'], ['true', 'Visibili']]))
          + group('Audio', range('volume', 'Volume', 0, 1, 0.05), range('ambience', 'Suoni della città', 0, 1, 0.05)) + group('Comandi', range('sensitivity', 'Sensibilità visuale', 0.3, 2.5, 0.1), choice('invert', 'Inverti asse verticale', [['false', 'No'], ['true', 'Sì']]))
          + group('Città', choice('traffic', 'Traffico', [['assente', 'Assente'], ['poco', 'Poco'], ['normale', 'Normale']]))
          + group('Tempo', range('hour', 'Ora del giorno', 0, 23.9, 0.1), choice('dayMinutes', 'Durata di un giorno', [[0, 'Ora ferma'], [12, '12 min'], [24, '24 min'], [60, '60 min']])))}
        ${screen('about', 'Dati e licenze', `
          <p><b>Fedeli ai dati.</b> Rilievo, rive, volumi e tetti degli edifici, ortofoto, posizione e altezza degli alberi, strade, nomi, montagne.</p>
          <p><b>Approssimati.</b> Colore dei muri, finestre, persiane, vetrine e portici, specie degli alberi senza indicazione, lanterne dove la mappa non ne segna, traffico, altezza dei muretti, forma dell’arredo urbano, posizione delle auto dentro i parcheggi.</p>
          <p>Edifici, terreno, ortofoto, LiDAR e modello del paesaggio: <b>© swisstopo</b> (swissBUILDINGS3D 3.0, swissALTI3D, swissALTIRegio, SWISSIMAGE, swissSURFACE3D, swissTLM3D).</p>
          <p>Strade, nomi, sensi unici e arredo: <b>© OpenStreetMap contributors</b>, licenza ODbL 1.0, openstreetmap.org/copyright.</p>
          <p><b>Motore.</b> Three.js (MIT), Rapier (Apache 2.0), Electron ed electron-updater (MIT).</p>
          <p><b>Caratteri.</b> Bodoni Moda e Jost, © The Bodoni Moda e The Jost Project Authors (SIL Open Font License 1.1).</p>
          <p><b>Suoni.</b> Originali, generati dal gioco.</p>`)}
        ${screen('update', 'Aggiorna', '<p id="u-text" role="status"></p><progress id="u-bar" max="100" value="0" hidden aria-label="Download"></progress><button id="u-go" class="azione" hidden></button>')}
        <footer>
          <p class="aiuti tastiera"><span>${arrow('su')}${arrow('giu')}Scegli</span><span>${key('Invio')}Conferma</span><span class="torna">${key('Esc')}Indietro</span></p>
          <p class="aiuti gamepad"><span>${stick('L')}Scegli</span><span>${face('A')}Conferma</span><span class="torna">${face('B')}Indietro</span></p>
          <p id="version"><span>Versione ${__VERSIONE__}</span><button data-tab="update" data-info="Cerca una versione più recente su GitHub" hidden>Aggiorna</button></p>
          <p id="firma">by nathansalvade</p>
        </footer>
      </main>`);
    this.root = el('#menu'); this.nav = el('#menu nav');
    this.nav.querySelectorAll<HTMLElement>('li').forEach((li, i) => li.style.setProperty('--i', String(i)));
    this.root.querySelectorAll('.indietro').forEach((b) => b.addEventListener('click', () => this.back()));
    this.root.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => {
      if (this.panel?.id === b.dataset.tab) { this.back(); return; }
      this.onSound('ok');
      this.show(b.dataset.tab!);
      if (b.dataset.tab === 'update') void this.check();
    }));
    // una sola voce attiva alla volta: il puntatore sposta lo stesso segno della tastiera
    this.root.querySelectorAll<HTMLButtonElement>('[data-info]').forEach((b) => {
      // solo se il mouse si muove davvero: un puntatore fermo non ruba la scelta quando il menu compare
      b.addEventListener('pointermove', (e) => { if ((e.movementX || e.movementY) && !b.disabled && !this.panel && document.activeElement !== b) { b.focus({ preventScroll: true }); this.onSound('move'); } });
      b.addEventListener('focus', () => this.mark(b));
    });
    addEventListener('keydown', (e) => {
      if (this.root.hidden) return;
      this.device(false);
      const k = e.code, field = document.activeElement instanceof HTMLInputElement, dir = { up: k === 'ArrowUp', down: k === 'ArrowDown', left: !field && k === 'ArrowLeft', right: !field && k === 'ArrowRight', ok: false };
      if (Object.values(dir).some(Boolean)) { e.preventDefault(); this.move(dir); }
    });
    addEventListener('pointermove', () => { if (!this.root.hidden) this.device(false); });

    el('#play').addEventListener('click', () => { this.onSound('ok'); this.onPlay(); });
    el('#home').addEventListener('click', () => { this.onSound('back'); this.onHome(); });
    if (navigator.userAgent.includes('Electron')) { const q = el('#quit'); q.hidden = false; q.addEventListener('click', () => window.close()); }
    if (this.updater) el('#version button').hidden = false;
    for (const k of [...WORDS, ...SLIDERS, ...FLAGS, 'dayMinutes'] as const) {
      const save = (v: string) => {
        this.settings = { ...this.settings, [k]: within(WORDS, k) ? v : within(FLAGS, k) ? v === 'true' : Number(v) };
        try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* memoria non disponibile: valgono per questa partita */ }
        this.look(); this.onChange(this.settings);
      };
      if (within(SLIDERS, k)) { this.slider(k, this.settings[k]); el(`#s-${k}`).addEventListener('input', (e) => { const v = (e.target as HTMLInputElement).value; this.slider(k, Number(v)); save(v); }); }
      else this.root.querySelectorAll<HTMLInputElement>(`[name=s-${k}]`).forEach((r) => { r.checked = r.value === String(this.settings[k]); r.addEventListener('input', () => { save(r.value); this.onSound('move'); }); });
    }
    el('#s-hour').addEventListener('input', (e) => { const h = Number((e.target as HTMLInputElement).value); this.slider('hour', h); this.onHour(h); });
    this.look();
  }

  get open() { return !this.root.hidden; }
  private get panel() { return this.root.querySelector<HTMLElement>('section:not([hidden])'); }
  private look() { Object.assign(document.documentElement.dataset, { calma: String(this.settings.calm), qualita: this.settings.quality }); }
  /** Suggerimenti in basso: tasti o gamepad, secondo l'ultimo usato. */
  device(pad: boolean) { this.root.classList.toggle('pad', pad); }

  private slider(k: string, v: number) {
    const i = el<HTMLInputElement>(`#s-${k}`);
    i.value = String(v);
    i.style.setProperty('--pieno', `${((v - Number(i.min)) / (Number(i.max) - Number(i.min))) * 100}%`);
    (i.nextElementSibling as HTMLOutputElement).value = SHOW[k](v);
  }

  private mark(b: HTMLElement) {
    if (b.classList.contains('attiva')) return;
    this.root.querySelectorAll('.attiva').forEach((x) => x.classList.remove('attiva'));
    b.classList.add('attiva');
    const info = el('#info');
    info.replaceChildren(Object.assign(document.createElement('span'), { textContent: b.dataset.info }));
  }

  private show(id: string | null) {
    this.root.querySelectorAll('section').forEach((s) => { s.hidden = s.id !== id; });
    this.root.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.setAttribute('aria-expanded', String(b.dataset.tab === id)));
    this.root.classList.toggle('aperto', !!id);
    const p = this.panel;
    if (p) { const c = p.querySelector<HTMLElement>('.corpo')!; c.scrollTop = 0; this.more(c); c.onscroll = () => this.more(c); this.stops(p)[0]?.focus({ preventScroll: true }); }
  }

  /** Torna indietro di un livello; falso se non c'erano schermate aperte. */
  back() {
    const p = this.panel;
    if (!p) return false;
    this.onSound('back');
    this.show(null);
    this.root.querySelector<HTMLElement>(`[data-tab=${p.id}]`)!.focus();
    return true;
  }

  private stops(r: ParentNode) { return [...r.querySelectorAll<HTMLElement>('button:not(:disabled), input[type=range], input[type=radio]:checked')].filter((x) => !x.closest('[hidden]')); }

  /** Frecce della tastiera e gamepad. */
  move(m: MenuMove) {
    const now = document.activeElement as HTMLElement | null, p = this.panel;
    if (m.ok) { if (now instanceof HTMLButtonElement && this.root.contains(now)) now.click(); return; }
    if (m.left || m.right) {
      if (!(now instanceof HTMLInputElement)) return;
      if (now.type === 'range') { if (m.right) now.stepUp(); else now.stepDown(); now.dispatchEvent(new Event('input', { bubbles: true })); return; }
      const all = [...this.root.querySelectorAll<HTMLInputElement>(`[name=${now.name}]`)], next = all[all.indexOf(now) + (m.right ? 1 : -1)];
      if (next) { next.checked = true; next.focus(); next.dispatchEvent(new Event('input', { bubbles: true })); }
      return;
    }
    if (!m.up && !m.down) return;
    const body = p?.querySelector('.corpo');
    if (body && body.scrollHeight > body.clientHeight + 2 && this.stops(body).length === 0) { body.scrollBy({ top: m.down ? 90 : -90, behavior: 'smooth' }); return; }
    const list = this.stops(p ?? this.nav); if (!p) list.push(...this.stops(el('#version')));
    const i = list.indexOf(now!), next = list[i < 0 ? 0 : (i + (m.down ? 1 : -1) + list.length) % list.length];
    if (next && next !== now) { next.focus(); this.onSound('move'); }
  }

  private async check() {
    const text = el('#u-text'), go = el<HTMLButtonElement>('#u-go'), bar = el<HTMLProgressElement>('#u-bar'), u = this.updater!;
    if (go.dataset.busy) return; // download in corso o gia' pronto: la schermata mostra ancora il suo stato
    const offer = (label: string, act: () => void) => { go.textContent = label; go.hidden = false; go.onclick = act; if (this.panel?.id === 'update') go.focus(); };
    const page = (why: string) => { delete go.dataset.busy; bar.hidden = true; text.textContent = why; offer('Apri la pagina di GitHub', () => void u.apriPagina()); };
    go.hidden = bar.hidden = true; text.textContent = 'Controllo su GitHub…';
    try {
      const { nuova, automatico } = await u.controlla();
      if (!nuova) { text.textContent = `Hai già l’ultima versione, la ${__VERSIONE__}.`; return; }
      if (!automatico) { page(`È disponibile la versione ${nuova}. Su questo computer va scaricata dalla pagina di GitHub.`); return; }
      text.textContent = `È disponibile la versione ${nuova}. Hai la ${__VERSIONE__}.`;
      offer(`Aggiorna alla ${nuova}`, async () => {
        go.dataset.busy = '1'; go.hidden = true; bar.hidden = false; bar.value = 0; text.textContent = 'Scarico solo le parti cambiate, quando è possibile…';
        try {
          await u.scarica((v) => { bar.value = v; });
          bar.hidden = true; text.textContent = `La versione ${nuova} è pronta. Il gioco si chiude, si aggiorna e si riapre.`;
          offer('Riavvia e aggiorna', () => { void u.installa().catch(() => page('L’installazione non è partita.')); });
        } catch { page('Il download non è riuscito.'); }
      });
    } catch {
      text.textContent = 'Non riesco a raggiungere GitHub. Controlla la connessione.';
      offer('Riprova', () => void this.check());
    }
  }

  progress(v: number) { el<HTMLProgressElement>('#load').value = v; }
  ready(hour: number) { el('#load').hidden = true; el<HTMLButtonElement>('#play').disabled = false; this.root.classList.add('pronto'); this.home(hour); }
  close() { this.show(null); this.root.hidden = true; (document.activeElement as HTMLElement | null)?.blur(); }
  home(hour: number) { this.set(false, 'Gioca', 'Si parte da Piazza Stazione, davanti alla stazione', hour); }
  pause(hour: number, place: string) {
    el('#where').innerHTML = '<span></span><time></time>';
    el('#where span').textContent = place || 'Locarno'; el('#where time').textContent = clock(hour);
    this.set(true, 'Riprendi', 'Torna in città da dove eri rimasto', hour);
  }
  private set(paused: boolean, label: string, info: string, hour: number) {
    const b = el('#play');
    this.show(null);
    this.root.classList.toggle('pausa', paused); this.root.hidden = false;
    el('#home').hidden = !paused; b.textContent = label; b.dataset.info = info;
    b.classList.remove('attiva'); b.blur(); b.focus({ preventScroll: true });
    this.slider('hour', hour);
  }
}
