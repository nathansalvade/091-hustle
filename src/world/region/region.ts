import * as THREE from 'three';
import { lamplight, type Glow } from '../lamplight';
import type { Physics, RAPIER } from '../../game/physics';
import type { Buildings } from '../buildings';
import { unfold } from '../../game/paths';
import { json, type Road } from '../data';
import type { Detail } from '../detail';
import type { HeightMap } from '../heights';
import type { Props } from '../props';
import type { Streets } from '../streets';
import type { Trees } from '../trees';
import { lakeMaterial } from '../water';
import { SIZE } from './grids';
import { Landscape } from './landscape';
import { kit, Plot, type Kit } from './plot';
import { Jobs, Pool } from './pool';
import { Tubes, type Gallery } from './tubes';

/** Indice dell'espansione, scritto da tools/pipeline/regione/impacchetta.py. */
interface Index {
  tasselli: [number, number, number][]; paesaggio: [number, number, number][]; gallerie: Gallery[]; ponti: [number, number, number, number, number][];
  luoghi: [string, number, number, number][]; /** inizio localita': x, z, verso, nome, 1 su strada principale */ cartelli: [number, number, number, string, number][]; bacino: { y: number; p: number[]; i: number[] };
}
export type Place = Index['luoghi'][number];

/** Raggi in metri: tasselli dettagliati, chilometri di paesaggio, alberi veri, maglia fine, oggetti minuti. */
export interface Range { plots: number; land: number; trees: number; ground: number; small: number }
interface Rect { x0: number; z0: number; x1: number; z1: number }

/** Da quanto lontano un tassello diventa solido. */
const FIRM = 260;
/** Fuori da qui la citta' dettagliata lascia il posto al paesaggio. */
const CITY = 1100;
/** Alberi solidi solo attorno a chi gioca. */
const TRUNKS = 45;
/** Lato della mappa delle luci fuori citta', in metri. */
const WINDOW = 512;

/**
 * Il territorio oltre Locarno: Minusio, Tenero, Gordola e la Valle Verzasca fino a Sonogno, nello stesso mondo e con le stesse
 * coordinate della citta'. Tiene attorno a chi gioca i tasselli dettagliati e, piu' in la', il paesaggio.
 */
export class Region {
  readonly group = new THREE.Group();
  readonly places: Place[];
  readonly tubes: Tubes;
  private readonly plots = new Map<string, Plot>();
  private readonly coarse = new Map<string, RAPIER.Collider[]>();
  private readonly trunks: RAPIER.Collider[] = [];
  private readonly jobs = new Jobs();
  private readonly kit: Kit;
  private readonly land: Landscape;
  private readonly lake: THREE.Mesh;
  private readonly last = new THREE.Vector2(1e9, 0); private readonly rooted = new THREE.Vector2(1e9, 0);
  private range: Range = { plots: 450, land: 2200, trees: 340, ground: 90, small: 220 };
  private town = true;
  /** Avvisa quando cambiano i tasselli attorno a chi gioca: auto in sosta, luci e persone dipendono da loro. */
  onChange: (p: Plot, on: boolean) => void = () => {};

  static async open(k: { ph: Physics; detail: Detail; heights: HeightMap; streets: Streets; buildings: Buildings; trees: Trees; props: Props }, city: Rect) { return new Region(await json<Index>('regione/indice.json'), k, city); }

  private constructor(index: Index, k: Omit<Kit, 'river' | 'deck' | 'tube' | 'metal' | 'rock' | 'rocks' | 'pool' | 'jobs' | 'stand' | 'time' | 'still' | 'boards'>, private readonly city: Rect) {
    const time = { value: 0 }, stand = k.trees.band, b = index.bacino;
    this.places = index.luoghi; this.tubes = new Tubes(index.gallerie);
    this.kit = kit({ ...k, pool: new Pool(), jobs: this.jobs, stand, time, still: b.y, boards: index.cartelli });
    const fine = new THREE.Group(); fine.name = 'tasselli';
    for (const [ix, iz] of index.tasselli) { const p = new Plot(ix, iz, this.kit, fine, (q, on) => { this.land.cover(0, q.x, q.z, on); this.onChange(q, on); }); this.plots.set(p.key, p); }
    this.land = new Landscape(index.paesaggio, this.kit.pool, this.jobs, k.detail, k.trees, stand, k.buildings.distant());
    this.land.tiles = (x, z) => { let bits = 0; for (let i = 0; i < 16; i++) { const px = x + (i % 4) * SIZE, pz = z + Math.floor(i / 4) * SIZE; if (this.plots.get(this.key(px + 1, pz + 1))?.covers || (this.town && this.inCity(px + 1, pz + 1))) bits |= 1 << i; } return bits; };
    k.heights.coarse = (x, z) => this.land.at(x, z);
    // il lago di Vogorno, dietro la diga: una superficie sola
    const g = new THREE.BufferGeometry(), n = b.p.length / 2, pos = new Float32Array(n * 3), up = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos.set([b.p[i * 2], b.y, b.p[i * 2 + 1]], i * 3); up[i * 3 + 1] = 1; }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(up, 3)); g.setIndex(b.i);
    this.lake = new THREE.Mesh(g, lakeMaterial(k.detail, time, 0x0c3a34, new THREE.Color(0.012, 0.075, 0.062)));
    this.lake.material = Object.assign(this.lake.material as THREE.Material, { side: THREE.DoubleSide });
    this.group.add(fine, this.land.group, this.lake);
  }

  /** Rete pedonale dei paesi fuori citta'. */
  walkways(roads: Road[], homes: Float32Array) { const c = this.city; return this.kit.pool.ask('sentieri', { roads, homes, skip: [c.x0, c.z0, c.x1, c.z1] }).then(unfold); }

  private key(x: number, z: number) { return `${Math.floor(x / SIZE)}_${Math.floor(-z / SIZE)}`; }
  private inCity(x: number, z: number) { const c = this.city; return x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1; }
  private fromCity(x: number, z: number) { const c = this.city; return Math.hypot(Math.max(c.x0 - x, 0, x - c.x1), Math.max(c.z0 - z, 0, z - c.z1)); }

  set quality(r: Range) { this.range = r; this.land.range = r.land; this.kit.trees.reach = r.trees; this.last.set(1e9, 0); }
  get time() { return this.kit.time; }
  /** Pelo del lago artificiale. */
  get stillY() { return this.kit.still; }

  /** Vero se la citta' dettagliata e' da disegnare. */
  get inTown() { return this.town; }

  /** Quota del suolo su cui si trova chi sta in (x, y, z): dentro una galleria e' il suo piano, non il monte sopra. */
  floor(x: number, y: number, z: number, above: number) { return y < above - 3 ? this.tubes.floor(x, y, z) ?? above : above; }

  /** Si puo' andare fin dove arriva il paesaggio vicino, a non piu' di 750 m dai tasselli dettagliati. */
  allowed(x: number, z: number) {
    if (this.inCity(x, z)) return true;
    if (!this.land.known(x, z)) return false;
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) if (this.plots.has(this.key(x + i * SIZE, z + j * SIZE)) || this.inCity(x + i * SIZE, z + j * SIZE)) return true;
    return false;
  }

  /** Mostra subito cio' che serve attorno a un punto; `quick` lascia piu' tempo ai lavori, quando si parte o si cambia veduta. */
  update(p: THREE.Vector3, quick = false) {
    this.jobs.tick(quick ? 24 : 4);
    if (++this.beat % 20 === 0 && !this.jobs.length) this.lights(p.x, p.z);
    if (Math.hypot(this.last.x - p.x, this.last.y - p.z) < 6 && !this.waiting) return;
    this.last.set(p.x, p.z); this.waiting = false;
    const { plots, ground, small } = this.range, { x, z } = p;
    // vicino alla citta' prima arrivano i tasselli davanti a chi gioca: il piu' vicino per primo
    const order = [...this.plots.values()].map((q) => [q.gap(x, z), q] as const).sort((a, b) => a[0] - b[0]);
    for (const [d, q] of order) {
      if (q.state === 'vuoto' && d < plots) { if (this.kit.pool.busy < 6) q.load(); else this.waiting = true; }
      else if (q.state !== 'vuoto' && d > plots + 250) q.unload();
      if (q.state === 'vuoto') continue;
      q.refine(ground, small);
      if (d < FIRM) q.harden(); else if (d > FIRM + 120) q.soften();
      if (q.state === 'attesa') this.waiting = true;
    }
    this.land.update(x, z);
    const town = this.fromCity(x, z) < (this.town ? CITY + 150 : CITY);
    if (town !== this.town) { this.town = town; const c = this.city; for (let a = c.x0; a < c.x1; a += SIZE) for (let b = c.z0; b < c.z1; b += SIZE) this.land.cover(0, a, b, town); }
    this.outskirts(x, z);
    if (Math.hypot(this.rooted.x - x, this.rooted.y - z) > 10) this.root(x, z);
  }
  private waiting = false; private beat = 0;

  // --- luci ---
  /** Sagome degli edifici, lampioni e vetrine della citta': servono sul confine, dove la finestra li comprende. */
  surroundings: { homes: (x: number, z: number) => [number, number][][]; lamps: readonly THREE.Vector3[]; shops: readonly Glow[] } = { homes: () => [], lamps: [], shops: [] };
  private lit = 'citta'; private baking = false;
  /** La mappa delle luci segue chi gioca: in citta' e' quella intera, fuori una finestra di 512 m rifatta ogni 64. */
  private lights(x: number, z: number) {
    const c = this.city, m = 130, home = x > c.x0 + m && x < c.x1 - m && z > c.z0 + m && z < c.z1 - m, step = 64, cx = Math.round(x / step) * step, cz = Math.round(z / step) * step;
    const want = home ? 'citta' : `${cx}:${cz}:${this.ready.reduce((n, p) => n + (p.gap(cx, cz) < WINDOW / 2 ? 1 + p.lamps.length : 0), 0)}`;
    if (want === this.lit || this.baking || !lamplight.town) return;
    if (home) { this.lit = want; lamplight.show(lamplight.town); return; }
    this.baking = true;
    const half = WINDOW / 2, plan = { x0: cx - half, z0: cz - half, w: WINDOW, h: WINDOW }, near = (q: { x: number; z: number }) => Math.abs(q.x - cx) < half + 30 && Math.abs(q.z - cz) < half + 30, glows: Glow[] = [];
    const heights = this.kit.heights, floor = (px: number, pz: number) => heights.at(px, pz) ?? this.land.at(px, pz) ?? 0;
    for (const l of [...this.surroundings.lamps, ...this.ready.flatMap((p) => p.lamps)]) if (near(l)) glows.push({ x: l.x, y: l.y, z: l.z, ground: Math.min(l.y - 2, floor(l.x, l.z)), power: 125, reach: 30 });
    glows.push(...[...this.surroundings.shops, ...this.ready.flatMap((p) => p.shops)].filter(near));
    const prints: [number, number][][] = []; for (let i = plan.x0; i < plan.x0 + WINDOW + SIZE; i += SIZE) for (let j = plan.z0; j < plan.z0 + WINDOW + SIZE; j += SIZE) prints.push(...this.surroundings.homes(i, j));
    const n = WINDOW / 4 + 1, level = new Float32Array(n * n); for (let k = 0; k < n * n; k++) level[k] = floor(plan.x0 + (k % n) * 4, plan.z0 + Math.floor(k / n) * 4);
    // il fondo scala segue le lampade: dove non ce ne sono, vale la quota di chi gioca
    const ys = glows.length ? glows.map((q) => q.ground) : [floor(x, z)], base = Math.floor(ys.reduce((a, b) => Math.min(a, b)) - 12), tall = Math.max(80, Math.ceil(ys.reduce((a, b) => Math.max(a, b)) + 22 - base));
    const crowns = [...this.kit.trees.around(cx, cz, half)].map((t) => ({ x: t.x, z: t.z, r: t.r }));
    this.kit.pool.ask('luci', { plan, glows, prints, crowns, level, base, tall }).then((d) => { this.lit = want; lamplight.show({ plan, light: d.light, sky: d.sky, base, tall }); }, (e: unknown) => { console.error(e); this.lit = want; }).finally(() => { this.baking = false; });
  }

  /** Quanto si sente il fiume, da 0 a 1: vicinanza e forza della corrente. */
  rush(x: number, z: number) { let best = 0; for (const p of this.plots.values()) if (p.state === 'pronto' && p.gap(x, z) < 120) best = Math.max(best, p.rush(x, z)); return best; }

  /** Attorno ai tasselli dettagliati si cammina sul rilievo da 5 m; dove finisce il mondo c'e' una parete. */
  private outskirts(x: number, z: number) {
    const want = new Set<string>(), cx = Math.floor(x / SIZE) * SIZE, cz = Math.floor(z / SIZE) * SIZE;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = cx + i * SIZE, b = cz + j * SIZE, k = `${a}:${b}`;
      if (this.plots.has(this.key(a + 1, b + 1)) || this.inCity(a + 1, b + 1) || !this.allowed(a + 1, b + 1)) continue;
      want.add(k);
      if (this.coarse.has(k)) continue;
      const at = this.land.nodes(a, b); if (!at) { this.waiting = true; continue; }
      this.coarse.set(k, this.kit.ph.batch(() => {
        this.kit.ph.grid(SIZE / 5, 5, a, b, at);
        for (const [dx, dz, p, q] of [[-1, 0, [a, b], [a, b + SIZE]], [1, 0, [a + SIZE, b], [a + SIZE, b + SIZE]], [0, -1, [a, b], [a + SIZE, b]], [0, 1, [a, b + SIZE], [a + SIZE, b + SIZE]]] as const)
          if (!this.allowed(a + SIZE / 2 + dx * SIZE, b + SIZE / 2 + dz * SIZE)) this.kit.ph.wall(p, q, at(25, 25) - 300, at(25, 25) + 400, 1, true);
      }));
    }
    for (const [k, l] of this.coarse) if (!want.has(k)) { const [a, b] = k.split(':').map(Number); if (Math.abs(a - cx) > SIZE || Math.abs(b - cz) > SIZE) { this.kit.ph.drop(l); this.coarse.delete(k); } }
  }

  /** Tronchi solidi attorno a chi gioca: nei boschi sono troppi per tenerli tutti. */
  private root(x: number, z: number) {
    this.rooted.set(x, z); this.kit.ph.drop(this.trunks);
    this.trunks.push(...this.kit.ph.batch(() => { for (const t of this.kit.trees.around(x, z, TRUNKS, false)) if (t.kind !== 4 && t.kind !== 7) this.kit.ph.cylinder(t.x, t.y - 0.5, t.z, Math.min(0.5, Math.max(0.14, t.r * 0.05)), 4); }));
  }

  /** Vero finche' attorno a un punto manca qualcosa da vedere. */
  pending(x: number, z: number, r = 350) { return this.land.missing(x, z) || [...this.plots.values()].some((p) => (p.state === 'vuoto' || p.state === 'attesa') && p.gap(x, z) < Math.min(r, this.range.plots)); }
  /** Vero se sotto i piedi c'e' gia' un terreno solido. */
  firm(x: number, z: number) { const p = this.plots.get(this.key(x, z)); return p ? p.firm && !this.jobs.length : this.inCity(x, z) || this.coarse.has(`${Math.floor(x / SIZE) * SIZE}:${Math.floor(z / SIZE) * SIZE}`); }

  /** Vero sotto il pelo del lago artificiale. */
  drowned(x: number, y: number, z: number) {
    if (y > this.kit.still) return false;
    const p = this.lake.geometry.getAttribute('position').array, idx = this.lake.geometry.getIndex()!.array;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3], side = (u: number, v: number) => (p[v] - p[u]) * (z - p[u + 2]) - (p[v + 2] - p[u + 2]) * (x - p[u]), s = [side(a, b), side(b, c), side(c, a)];
      if (s.every((k) => k >= 0) || s.every((k) => k <= 0)) return true;
    }
    return false;
  }

  /** Aspetta che attorno a un punto ci sia tutto: solo mentre si carica il gioco. */
  async settle(p: THREE.Vector3) { do { this.update(p, true); await new Promise((f) => setTimeout(f, 4)); } while (this.pending(p.x, p.z) || this.jobs.length); }

  night(on: boolean) { for (const p of this.plots.values()) p.dusk(on); }
  /** Tasselli dettagliati gia' montati. */
  get ready() { return [...this.plots.values()].filter((p) => p.state === 'pronto'); }
  get tally() { return { tasselli: this.ready.length, solidi: this.ready.filter((p) => p.firm).length, lavori: this.jobs.length }; }
  mirrors() { return this.land.mirrors(); }
}
