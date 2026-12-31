/** Lettura dei file dell'espansione (formato scritto da tools/pipeline/regione/impacchetta.py). Gira dentro `worker.ts`. */

export type Typed = Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Float32Array;
export type Mesh4 = [number, number, number, number];

export interface Meta {
  /** quota di base delle altezze, in metri locali */
  b: number;
  /** passo delle altezze in metri (0,01 se manca) */
  q?: number;
  /** centro e scala delle posizioni a 16 bit di ogni maglia */
  m?: Record<string, Mesh4>;
  /** case lontane: parte da 250 m, primo vertice, numero di vertici */
  case?: [number, number, number][];
  arredo?: Furnishing;
}
type Placed = [number, number, number, number];
export interface Furnishing {
  props?: Record<string, Placed[]>; signs?: Record<string, Placed[]>; plates?: [number, number, number, string, number, string, number][]; stalls?: Placed[]; cars?: Placed[];
}
interface Header extends Meta { s: [string, string, number, number][]; z: number; img: Record<string, [number, number]> }

export interface Pack { meta: Meta; data: Record<string, Typed>; images: Record<string, ImageBitmap> }

const TYPES: Record<string, new (b: ArrayBuffer, o: number, n: number) => Typed> = { u1: Uint8Array, i1: Int8Array, u2: Uint16Array, i2: Int16Array, u4: Uint32Array, f4: Float32Array };

export async function read(url: string): Promise<Pack> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Dati mancanti: ${url} (${r.status})`);
  const raw = await r.arrayBuffer(), v = new DataView(raw);
  if (v.getUint32(0, true) !== 0x3152) throw new Error(`Formato inatteso: ${url}`);
  const n = v.getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 8, n))) as Header;
  const body = new Blob([new Uint8Array(raw, 8 + n, h.z)]).stream().pipeThrough(new DecompressionStream('deflate')), bin = await new Response(body).arrayBuffer();
  const data: Pack['data'] = {}, images: Pack['images'] = {};
  // ogni sezione ha la sua copia: cosi' si puo' cedere al gioco senza trattenere il resto
  for (const [name, type, at, count] of h.s) data[name] = new TYPES[type](bin, at, count).slice();
  await Promise.all(Object.entries(h.img).map(async ([name, [at, len]]) => { images[name] = await createImageBitmap(new Blob([new Uint8Array(raw, 8 + n + h.z + at, len)]), { colorSpaceConversion: 'none' }); }));
  return { meta: h, data, images };
}

/** Rimette insieme una griglia scritta come differenze fra nodi vicini. */
export function undelta(d: Uint16Array, w: number): Uint16Array {
  for (let o = 0; o < d.length; o += w) {
    if (o) d[o] += d[o - w];
    for (let i = 1; i < w; i++) d[o + i] += d[o + i - 1];
  }
  return d;
}
