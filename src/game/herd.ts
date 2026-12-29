import * as THREE from 'three';
import type { Kit } from './carmodel';
import { SHADE } from './carmodel';
import { coachwork } from './vehicle';

/** Distanze, in metri, entro cui un veicolo fermo si disegna intero (interni e vetri veri) o nella versione media. */
const FULL = 13, MID = 45;

export interface Resting { x: number; z: number; color: number; m: THREE.Matrix4 }

/** Scrive solo la profondita' delle ombre: nell'immagine non lascia nulla. */
const GHOST = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

/** Veicoli fermi dello stesso modello, disegnati a istanze in tre livelli di dettaglio. */
export class Herd {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[];
  private close: Resting[] = []; private shown = -1; private readonly reach: number;
  /** `w` e `l`: larghezza e lunghezza dell'ombra morbida a terra. */
  constructor(k: Kit, n: number, w: number, l: number) {
    const paint = coachwork({ instanced: true }), glass = coachwork({ instanced: true, glass: true }), flat = new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(0, 0.03, 0);
    const near = Math.min(n, 24), make = (g: THREE.BufferGeometry, m: THREE.Material, count: number, cast: boolean) => {
      const o = new THREE.InstancedMesh(g, m, count); o.count = 0; o.frustumCulled = false; o.castShadow = cast; o.receiveShadow = m !== SHADE && m !== GHOST; if (m !== SHADE && m !== GHOST) o.setColorAt(0, new THREE.Color(1, 1, 1)); this.group.add(o); return o;
    };
    this.meshes = [make(k.fermo, paint, near, false), make(k.vetri, glass, near, false), make(k.medio, paint, n, true), make(k.lontano, paint, n, true), make(flat, SHADE, n, false), make(k.medio, GHOST, near, true)];
    this.reach = Math.hypot(w, l) / 2 + 0.6;
    this.meshes[1].renderOrder = 2;
  }
  update(list: readonly Resting[], x: number, z: number, far: number) {
    const [full, , mid, low, shade, cast] = this.meshes, c = new THREE.Color(); let b = 0, d = 0, e = 0; this.close = []; this.shown = -1;
    for (const o of list) {
      const r = Math.hypot(o.x - x, o.z - z); if (r > far) continue;
      const put = (m: THREE.InstancedMesh, i: number) => { m.setMatrixAt(i, o.m); if (m.instanceColor) m.setColorAt(i, c.set(o.color)); };
      if (r < FULL && this.close.length < full.instanceMatrix.count) { put(cast, this.close.length); this.close.push(o); } else if (r < MID) put(mid, b++); else put(low, d++);
      if (r < MID) put(shade, e++);
    }
    mid.count = b; low.count = d; shade.count = e; cast.count = this.close.length;
    for (const m of [mid, low, shade, cast]) { m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
  /** Le auto vicine hanno oltre 100.000 triangoli: si disegnano intere solo se inquadrate. L'ombra, piu' leggera, resta sempre. */
  view(sees: (x: number, y: number, z: number, r: number) => boolean) {
    const [full, glass] = this.meshes, c = new THREE.Color(); let mask = 0, n = 0;
    this.close.forEach((o, i) => { if (sees(o.x, o.m.elements[13] + 0.8, o.z, this.reach)) mask |= 1 << i; });
    if (mask === this.shown) return; this.shown = mask;
    this.close.forEach((o, i) => { if (mask & (1 << i)) { for (const m of [full, glass]) { m.setMatrixAt(n, o.m); m.setColorAt(n, c.set(o.color)); } n++; } });
    for (const m of [full, glass]) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; }
  }
}
