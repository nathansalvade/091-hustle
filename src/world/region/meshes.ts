import * as THREE from 'three';
import type { Solid } from '../buildings';
import type { Mesh4, Pack } from './pack';

/** Lati della sfera che contiene un cubo di mezzo lato 1: le posizioni a 16 bit stanno tutte li' dentro. */
const ROUND = new THREE.Sphere(new THREE.Vector3(), Math.sqrt(3));

/** Maglia dai dati compressi: gli stessi numeri del file vanno alla scheda grafica, senza conversioni. */
export function packed(p: Pack, name: string, material: THREE.Material): THREE.Mesh | null {
  const at = p.meta.m?.[name], pos = p.data[`${name}.p`];
  if (!at || !pos) return null;
  const g = new THREE.BufferGeometry();
  // quattro valori per vertice, l'ultimo di riempimento: la scheda vuole passi multipli di quattro byte
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(pos, 4), 3, 0, true));
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(p.data[`${name}.n`], 4), 3, 0, true));
  if (p.data[`${name}.c`]) g.setAttribute('color', new THREE.BufferAttribute(p.data[`${name}.c`], 4, true));
  if (p.data[`${name}.u`]) g.setAttribute('uv', new THREE.BufferAttribute(p.data[`${name}.u`], 2));
  g.setIndex(new THREE.BufferAttribute(p.data[`${name}.i`], 1)); g.boundingSphere = ROUND.clone();
  return seat(new THREE.Mesh(g, material), at);
}

export function seat<M extends THREE.Object3D>(o: M, [x, y, z, s]: Mesh4): M { o.position.set(x, y, z); o.scale.setScalar(s); o.matrixAutoUpdate = false; o.updateMatrix(); return o; }

/** Gli stessi triangoli in coordinate del gioco, per la fisica. */
export function solidFrom(p: Pack, name: string): Solid | null {
  const at = p.meta.m?.[name], q = p.data[`${name}.p`], i = p.data[`${name}.i`];
  if (!at || !q || !i?.length) return null;
  const n = q.length / 4, out = new Float32Array(n * 3), k = at[3] / 32767;
  for (let v = 0; v < n; v++) for (let a = 0; a < 3; a++) out[v * 3 + a] = q[v * 4 + a] * k + at[a];
  return { positions: out, indices: Uint32Array.from(i) };
}

/** Libera la memoria di maglie e materiali propri di un oggetto; i materiali in comune restano. */
export function discard(o: THREE.Object3D) {
  o.removeFromParent();
  o.traverse((m) => { if ((m as THREE.Mesh).isMesh) (m as THREE.Mesh).geometry.dispose(); if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose(); });
}
