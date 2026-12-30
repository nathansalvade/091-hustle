import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { smooth } from './shape';
import { shapes } from './folk';
import { coachwork, DENTS } from './vehicle';
import { CARS, TYPES, type CarType } from './carspec';

/** Origine del gruppo dell'auto sopra il suolo: il modello e' disegnato da terra in su. */
export const RIDE = 0.63;
/** Lunghezza della sospensione a riposo, carico compreso. */
export const SAG = 0.203;

type P3 = [number, number, number];
/** Forme di un veicolo, scritte da tools/modelli/veicoli.py: corpo, vetri, ruota (esterno verso +x), volante e due versioni leggere con ruote e vetri compresi. */
export interface Kit {
  corpo: THREE.BufferGeometry; vetri: THREE.BufferGeometry; ruota: THREE.BufferGeometry; volante?: THREE.BufferGeometry; medio: THREE.BufferGeometry; lontano: THREE.BufferGeometry;
  /** Corpo, ruote e volante uniti: per chi sta fermo. */
  fermo: THREE.BufferGeometry;
  targhe: THREE.BufferGeometry | null;
  data: { targhe: [...P3, number][]; volante: P3 | null; quadro: P3 | null; raggio: number; carreggiata: number; assi: number[] };
}
const kits = new Map<string, Kit>();

/** Carica le forme di un veicolo; restano in memoria e le usano tutti quelli uguali. */
export async function kit(name: string): Promise<Kit> {
  const old = kits.get(name); if (old) return old;
  const { shapes: g, data } = await shapes(name), d = data as unknown as Kit['data'], parts = [g.corpo], put = (o: THREE.BufferGeometry, m: THREE.Matrix4) => { parts.push(o.clone().applyMatrix4(m)); }, m = new THREE.Matrix4();
  // le ruote al centro sono quelle delle due ruote: una per asse
  for (const z of d.assi) for (const k of d.carreggiata ? [-1, 1] : [1]) put(g.ruota, m.makeRotationY(k < 0 ? Math.PI : 0).setPosition(k * d.carreggiata, d.raggio, z));
  if (g.volante && d.volante) put(g.volante, m.makeRotationX(-0.4).setPosition(...d.volante));
  const plates = d.targhe.map(([x, y, z, back]) => new THREE.PlaneGeometry(0.4, 0.1).rotateY(back ? 0 : Math.PI).translate(x, y, z + (back ? 0.004 : -0.004)));
  const k = { ...g, fermo: mergeGeometries(parts)!, targhe: plates.length ? mergeGeometries(plates) : null, data: d } as unknown as Kit;
  kits.set(name, k); return k;
}
export const garage = () => Promise.all(TYPES.map(kit));

function plateTexture(i: number) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'), x = c.getContext('2d')!; c.width = 256; c.height = 64;
  x.fillStyle = '#f4f5f2'; x.fillRect(0, 0, 256, 64); x.strokeStyle = '#15171a'; x.lineWidth = 3; x.strokeRect(2, 2, 252, 60); x.fillStyle = '#101214'; x.font = 'bold 44px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(`TI ${1000 + ((i * 7919 + 353) % 8999)}`, 128, 35, 230);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/** Quadro strumenti: velocita', marcia e arco dei giri. Uno solo, montato sull'auto che si guida. */
export class Dials {
  readonly mesh: THREE.Mesh;
  private readonly g: CanvasRenderingContext2D; private readonly t: THREE.CanvasTexture; private shown = '';
  constructor() {
    const c = document.createElement('canvas'); c.width = 384; c.height = 128;
    this.g = c.getContext('2d')!; this.t = new THREE.CanvasTexture(c); this.t.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.09), new THREE.MeshBasicMaterial({ map: this.t, toneMapped: false })); this.mesh.rotation.x = -0.35; this.mesh.visible = false;
  }
  mount(m: CarModel | null) { if (!m) { this.mesh.visible = false; return; } this.mesh.visible = true; m.cabin.add(this.mesh); this.mesh.position.copy(m.dials); }
  update(kmh: number, gear: string, load: number) {
    const k = `${kmh}${gear}${Math.round(load * 20)}`; if (k === this.shown) return; this.shown = k;
    const g = this.g; g.fillStyle = '#090c0f'; g.fillRect(0, 0, 384, 128); g.textBaseline = 'middle'; g.textAlign = 'center';
    g.fillStyle = '#f2f5f7'; g.font = '600 74px Jost, Arial, sans-serif'; g.fillText(String(kmh), 192, 58); g.font = '500 19px Jost, Arial, sans-serif'; g.fillStyle = '#93a1ab'; g.fillText('km/h', 192, 106);
    g.fillStyle = '#e8b04a'; g.font = '600 44px Jost, Arial, sans-serif'; g.fillText(gear, 330, 62);
    g.lineWidth = 9; g.strokeStyle = '#25303a'; g.beginPath(); g.arc(62, 70, 40, 2.6, 6.82); g.stroke(); g.strokeStyle = load > 0.85 ? '#e2553a' : '#5fb3d4'; g.beginPath(); g.arc(62, 70, 40, 2.6, 2.6 + 4.22 * Math.max(0.03, Math.min(1, load))); g.stroke();
    this.t.needsUpdate = true;
  }
}

/** Scrive solo la profondita' delle ombre: nell'immagine non lascia nulla. Fa l'ombra di un modello intero con quello medio. */
export const GHOST = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
/** Ombra morbida sotto il pianale: tiene l'auto attaccata alla strada anche all'ombra. */
export const SHADE = (() => { const n = 64, d = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const e = (v: number) => smooth(0, 0.3, 1 - Math.abs((v / (n - 1)) * 2 - 1)); d[(y * n + x) * 4 + 3] = 215 * e(x) * e(y); } const t = new THREE.DataTexture(d, n, n); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); })();
const VEIL = { color: 0x5f6468, transparent: true, opacity: 0, depthWrite: false, roughness: 0.4, metalness: 0.6 };

/** Parte visibile di un'auto. Le ruote seguono sterzo, sospensioni e rotazione calcolati dalla fisica. */
export class CarModel {
  readonly group = new THREE.Group();
  readonly driver = new THREE.Group();
  /** Interni: spazio in cui si montano gli strumenti. */
  readonly cabin = new THREE.Group();
  readonly dials = new THREE.Vector3();
  /** Ammaccature: punto e raggio, e di quanto rientra la lamiera. */
  readonly dents = { at: { value: Array.from({ length: DENTS }, () => new THREE.Vector4(0, 0, 0, 0)) }, push: { value: Array.from({ length: DENTS }, () => new THREE.Vector3()) } };
  private readonly lamps = { value: new THREE.Vector2(0.12, 0.12) };
  private readonly wheels: { hub: THREE.Group; roll: THREE.Group; veil: THREE.Object3D }[] = [];
  private readonly wheel = new THREE.Group();
  private readonly veil = new THREE.MeshStandardMaterial(VEIL);
  /** Ombra morbida di contatto: senza, un'auto gia' all'ombra sembra sospesa. */
  readonly shade: THREE.Mesh;
  private readonly own: THREE.Material[] = [this.veil];

  /** Senza forme caricate restano i soli gruppi: basta alla fisica e ai test. */
  constructor(type: CarType, i: number) {
    const s = CARS[type], k = kits.get(type), near = new THREE.Group(), lod = new THREE.LOD();
    this.driver.position.set(...s.seat); near.add(this.driver, this.cabin, this.wheel);
    for (const z of [s.front, s.rear]) for (const side of [-1, 1]) {
      const hub = new THREE.Group(), flip = new THREE.Group(), roll = new THREE.Group(); hub.position.set(side * s.track, s.radius, z); flip.rotation.y = side < 0 ? Math.PI : 0;
      flip.add(roll); hub.add(flip); near.add(hub); this.wheels.push({ hub, roll, veil: new THREE.Object3D() });
    }
    lod.addLevel(near, 0); lod.position.y = -RIDE; this.group.add(lod);
    this.shade = new THREE.Mesh(new THREE.PlaneGeometry(s.half.x * 2 + 0.55, s.half.z * 2 + 0.45).rotateX(-Math.PI / 2).translate(0, 0.05, 0), SHADE); lod.add(this.shade);
    if (!k) return;
    const paint = coachwork({ paint: new THREE.Color(s.colors[i % s.colors.length]), lamps: this.lamps, dents: this.dents }), rim = coachwork({ lamps: this.lamps }), glass = coachwork({ glass: true, lamps: this.lamps, dents: this.dents }), tag = new THREE.MeshStandardMaterial({ map: plateTexture(i), roughness: 0.5 });
    this.own.push(paint, rim, glass, tag);
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, cast = false) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; to.add(o); return o; };
    add(near, k.corpo, paint); add(near, k.medio, GHOST, true).receiveShadow = false; add(near, k.vetri, glass).renderOrder = 2; if (k.targhe) add(near, k.targhe, tag);
    if (k.volante && k.data.volante) { add(this.wheel, k.volante, rim); this.wheel.position.set(...k.data.volante); this.wheel.rotation.order = 'XZY'; this.wheel.rotation.x = -0.4; }
    if (k.data.quadro) this.dials.set(...k.data.quadro);
    const disc = new THREE.CircleGeometry(s.radius * 0.66, 28).rotateY(Math.PI / 2).translate(s.tyre * 0.47, 0, 0);
    for (const w of this.wheels) { add(w.roll, k.ruota, rim, true); const v = add(w.roll, disc, this.veil); v.visible = false; v.renderOrder = 1; w.veil = v; }
    const mid = new THREE.Group(), far = new THREE.Group(); add(mid, k.medio, paint, true); add(far, k.lontano, paint, true); lod.addLevel(mid, 26); lod.addLevel(far, 70);
  }

  /** spin: angolo delle ruote (positivo in avanti); rate: velocita' angolare; travel: lunghezza delle sospensioni. */
  pose(spin: readonly number[], rate: readonly number[], travel: readonly number[], steer: number, drop: number) {
    let fast = 0;
    this.wheels.forEach((w, i) => {
      const side = i % 2 ? 1 : -1;
      w.hub.position.y = drop + SAG - travel[i]; w.hub.rotation.y = i < 2 ? Math.max(-0.52, Math.min(0.52, steer)) : 0;
      w.roll.rotation.x = -spin[i] * side;
      const v = smooth(16, 42, Math.abs(rate[i])); fast = Math.max(fast, v); w.veil.visible = v > 0.02;
    });
    this.veil.opacity = fast * 0.82; this.wheel.rotation.z = steer * 4;
  }
  /** Aggiunge un colpo in `p` (metri dal suolo, muso verso -z). Colpi vicini si sommano; oltre il limite cede il posto il meno profondo. */
  dent(p: THREE.Vector3, dir: THREE.Vector3, depth: number) {
    const { at, push } = this.dents; let i = at.value.findIndex((d) => d.w > 0 && Math.hypot(d.x - p.x, d.y - p.y, d.z - p.z) < 0.45);
    if (i < 0) i = at.value.findIndex((d) => d.w === 0);
    if (i < 0) { i = 0; push.value.forEach((d, k) => { if (d.length() < push.value[i].length()) i = k; }); if (push.value[i].length() >= depth) return; push.value[i].set(0, 0, 0); at.value[i].w = 0; }
    if (!at.value[i].w) at.value[i].set(p.x, p.y, p.z, 0);
    push.value[i].addScaledVector(dir, depth).clampLength(0, 0.24); at.value[i].w = Math.max(at.value[i].w, 0.42 + depth * 2.6);
  }
  /** Rimette a nuovo la carrozzeria. */
  mend() { for (const d of this.dents.at.value) d.set(0, 0, 0, 0); for (const d of this.dents.push.value) d.set(0, 0, 0); }
  /** Libera materiali e targa; le forme restano, le usano anche le altre auto. */
  dispose() { this.shade.geometry.dispose(); for (const m of this.own) { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose(); } }
  light(front: number, rear: number) { this.lamps.value.set(front, rear); }
}
