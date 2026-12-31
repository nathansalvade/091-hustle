import * as THREE from 'three';

export interface WorldMeta {
  origin: { e: number; n: number; h: number };
  tileSize: number;
  area: { eMin: number; eMax: number; nMin: number; nMax: number };
  tiles: [number, number][];
}
export interface Road { p: [number, number][]; w: number; k: string; n: string; o: string; u: number }
export interface MapData {
  lakeY: number;
  fence: [number, number][][];
  lake: [number, number][][];
  decks: { o: [number, number][]; h: [number, number][][] }[];
  roads: Road[];
}
export interface PropsData {
  props: Record<string, [number, number, number, number][]>;
  walls: { k: string; h: number; p: [number, number, number][] }[];
  cars: [number, number, number, number][];
  rails: [number, number][][];
  labels: [string, number, number][];
  /** segnali verticali per tipo: posizione e verso di chi li legge */
  signs: Record<string, [number, number, number, number][]>;
  /** targhe agli incroci: posizione, prima via e sua direzione, seconda via e sua direzione */
  plates: [number, number, number, string, number, string, number][];
  /** stalli segnati a terra */
  stalls: [number, number, number, number][];
}

const url = (p: string) => new URL(`data/${p}`, document.baseURI).href;

async function get(p: string): Promise<Response> {
  const r = await fetch(url(p));
  if (!r.ok) throw new Error(`Dati mancanti: ${p} (${r.status})`);
  return r;
}
export const json = async <T>(p: string): Promise<T> => (await get(p)).json() as Promise<T>;
export const buffer = async (p: string): Promise<ArrayBuffer> => (await get(p)).arrayBuffer();

let anisotropy = 8;
export const setAnisotropy = (n: number) => { anisotropy = n; };

/**
 * Libera la copia in memoria delle maglie fisse appena la scheda grafica ha la sua: nessuno le rilegge.
 * Le istanze restano, perche' cambiano mentre ci si muove.
 */
export function release(root: THREE.Object3D) {
  const free = function (this: { array: unknown }) { this.array = null; };
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (o as THREE.InstancedMesh).isInstancedMesh) return;
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); // gli spicchi dello sfondo hanno gia' la loro
    for (const a of [...Object.values(m.geometry.attributes), m.geometry.index]) {
      if (!a) continue;
      if ((a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) (a as THREE.InterleavedBufferAttribute).data.onUpload(free); else (a as THREE.BufferAttribute).onUpload(free);
    }
  });
}

/** Texture con la riga 0 a nord: v cresce verso sud, come l'asse z del mondo. */
export async function texture(p: string, srgb = true): Promise<THREE.Texture> {
  return fromBitmap(await createImageBitmap(await (await get(p)).blob(), { colorSpaceConversion: 'none' }), srgb);
}

/** Indirizzo di un file di dati, per chi lo legge fuori dal filo principale. */
export const dataUrl = url;

export function fromBitmap(bitmap: ImageBitmap, srgb = true): THREE.Texture {
  const t = new THREE.Texture(bitmap as unknown as HTMLImageElement);
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}
