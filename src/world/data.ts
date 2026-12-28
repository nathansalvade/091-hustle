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

/** Texture con la riga 0 a nord: v cresce verso sud, come l'asse z del mondo. */
export async function texture(p: string, srgb = true): Promise<THREE.Texture> {
  const bitmap = await createImageBitmap(await (await get(p)).blob(), { colorSpaceConversion: 'none' });
  const t = new THREE.Texture(bitmap as unknown as HTMLImageElement);
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}
