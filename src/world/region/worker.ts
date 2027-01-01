import { grid, pierced, river, SIZE, SPAN, type Flow, type Grid } from './grids';
import { read, undelta, type Pack } from './pack';
import { flatten, villages, type Flat } from '../../game/paths';
import type { Road } from '../data';
import { footprint, type Glow, lampMap, type Plan, skyMap } from '../lampmap';

/** Cio' che il gioco chiede: un tassello dettagliato, la sua maglia da vicino, un riquadro di paesaggio. */
export type Ask =
  | { id: number; kind: 'tassello'; url: string; ix: number; iz: number; still: number }
  | { id: number; kind: 'vicino'; ix: number; iz: number; h: Uint16Array; base: number; holes: Uint16Array | null }
  | { id: number; kind: 'luci'; plan: Plan; glows: Glow[]; prints: [number, number][][]; crowns: { x: number; z: number; r: number }[]; /** quote ogni 4 m */ level: Float32Array; base: number; tall: number }
  | { id: number; kind: 'sentieri'; roads: Road[]; homes: Float32Array; skip: [number, number, number, number] }
  | { id: number; kind: 'paesaggio'; url: string; x: number; z: number; side: number; step: number; skirt: number };
export interface TileData { pack: Pack; h: Uint16Array; level: Uint16Array | null; far: Grid; flow: Flow | null }
export interface NearData { grid: Grid; idx: Uint32Array | null }
export interface LandData { pack: Pack; h: Uint16Array; grid: Grid }
export interface LightData { light: Uint8Array; sky: Uint8Array }
export type Answer = { id: number; error: string } | { id: number; data: TileData | NearData | LandData | LightData | Flat };

const post = (m: Answer, move: Transferable[]) => (self as unknown as { postMessage(m: Answer, t: Transferable[]): void }).postMessage(m, move);
const buffers = (...g: (Grid | Flow | null)[]) => g.flatMap((k) => (k ? Object.values(k).filter((a): a is Float32Array => ArrayBuffer.isView(a)).map((a) => a.buffer) : []));
const belongings = (p: Pack) => [...Object.values(p.data).map((a) => a.buffer), ...Object.values(p.images)] as Transferable[];

async function answer(q: Ask) {
  if (q.kind === 'vicino') {
    const y = (i: number, j: number) => q.h[(j + 1) * SPAN + i + 1] / 100 + q.base, g = grid(SIZE, 1, 4, q.ix * SIZE, -(q.iz + 1) * SIZE, y, null), idx = q.holes && pierced(q.holes);
    post({ id: q.id, data: { grid: g, idx } }, [...buffers(g), ...(idx ? [idx.buffer] : [])]);
    return;
  }
  if (q.kind === 'luci') {
    const { plan, base, tall } = q, solid = footprint(plan, q.prints), n = Math.ceil(plan.w / 4) + 1, light = lampMap(plan, q.glows, solid, base, tall), sky = skyMap(plan, solid, q.crowns, (x, z) => q.level[Math.round((z - plan.z0) / 4) * n + Math.round((x - plan.x0) / 4)], base, tall);
    post({ id: q.id, data: { light, sky } }, [light.buffer, sky.buffer]);
    return;
  }
  if (q.kind === 'sentieri') { const f = flatten(villages(q.roads, q.homes, q.skip)); post({ id: q.id, data: f }, [f.xz.buffer, f.links.buffer] as Transferable[]); return; }
  const pack = await read(q.url), { data, meta } = pack;
  // coordinate di facciata: da centimetri a metri, come nei materiali della citta'
  for (const k of Object.keys(data)) if (k.endsWith('.u')) data[k] = Float32Array.from(data[k], (v) => v / 100);
  if (q.kind === 'paesaggio') {
    const k = q.side / q.step, w = k + 3, h = undelta(data.h as Uint16Array, w), u = meta.q ?? 0.01, can = data.chioma as Uint8Array | undefined;
    delete data.h; delete data.chioma;
    const g = grid(k, q.step, q.skirt, q.x, q.z, (i, j) => h[(j + 1) * w + i + 1] * u + meta.b, can ? (i, j) => can[j * (k + 1) + i] : null);
    post({ id: q.id, data: { pack, h, grid: g } }, [h.buffer, ...buffers(g), ...belongings(pack)] as Transferable[]);
    return;
  }
  const h = undelta(data.h as Uint16Array, SPAN), level = data.acqua ? undelta(data.acqua as Uint16Array, SPAN) : null, can = data.chioma as Uint8Array, x0 = q.ix * SIZE, z0 = -(q.iz + 1) * SIZE;
  const far = grid(SIZE / 5, 5, 4, x0, z0, (i, j) => h[(Math.min(SIZE + 1, Math.max(-1, j * 5)) + 1) * SPAN + Math.min(SIZE + 1, Math.max(-1, i * 5)) + 1] / 100 + meta.b, (i, j) => can[j * 51 + i]);
  const flow = level && river(level, data.corrente as Uint8Array, h, meta.b, x0, z0, q.still);
  for (const k of ['h', 'acqua', 'corrente', 'chioma']) delete data[k];
  post({ id: q.id, data: { pack, h, level, far, flow } }, [h.buffer, ...(level ? [level.buffer] : []), ...buffers(far, flow), ...belongings(pack)] as Transferable[]);
}

self.addEventListener('message', (e: MessageEvent<Ask>) => { answer(e.data).catch((x: unknown) => post({ id: e.data.id, error: x instanceof Error ? x.message : String(x) }, [])); });
