import type { Flat } from '../../game/paths';
import type { Answer, Ask, LandData, LightData, NearData, TileData } from './worker';

type Data = { tassello: TileData; vicino: NearData; paesaggio: LandData; luci: LightData; sentieri: Flat };
type Question<K extends keyof Data> = Omit<Extract<Ask, { kind: K }>, 'id' | 'kind'>;

/** Aiutanti fuori dal filo principale: leggono, decomprimono e costruiscono le maglie mentre il gioco disegna. */
export class Pool {
  private readonly workers: Worker[];
  private readonly open = new Map<number, { ok: (d: never) => void; no: (e: Error) => void; w: number }>();
  private readonly load: number[];
  private id = 0;

  constructor(n = 2) {
    this.workers = Array.from({ length: n }, () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
    this.load = this.workers.map(() => 0);
    this.workers.forEach((w) => {
      w.onmessage = (e: MessageEvent<Answer>) => {
        const m = e.data, q = this.open.get(m.id); if (!q) return;
        this.open.delete(m.id); this.load[q.w]--;
        if ('error' in m) q.no(new Error(m.error)); else q.ok(m.data as never);
      };
      w.onerror = (e) => { for (const q of this.open.values()) q.no(new Error(e.message)); this.open.clear(); this.load.fill(0); };
    });
  }

  /** Richieste ancora senza risposta. */
  get busy() { return this.open.size; }

  ask<K extends keyof Data>(kind: K, q: Question<K>): Promise<Data[K]> {
    const w = this.load.indexOf(Math.min(...this.load)), id = ++this.id;
    this.load[w]++;
    return new Promise((ok, no) => { this.open.set(id, { ok, no, w }); this.workers[w].postMessage({ ...q, id, kind }); });
  }
}

/** Lavori brevi sul filo principale, distribuiti fra i fotogrammi per non far scattare l'immagine. */
export class Jobs {
  private readonly list: { run: () => void; alive: () => boolean; near: () => number }[] = [];
  get length() { return this.list.length; }
  /** `near`: distanza da chi gioca, per fare prima cio' che conta; `alive`: falso se nel frattempo non serve piu'. */
  add(run: () => void, alive: () => boolean, near: () => number) { this.list.push({ run, alive, near }); }
  /** Lavora per circa `ms` millisecondi; almeno un lavoro va sempre avanti. I lavori dello stesso luogo restano in ordine. */
  tick(ms: number) {
    const end = performance.now() + ms;
    while (this.list.length) {
      let best = 0, d = Infinity;
      this.list.forEach((j, i) => { const n = j.near(); if (n < d - 1e-6) { d = n; best = i; } });
      const [j] = this.list.splice(best, 1);
      if (j.alive()) j.run();
      if (performance.now() >= end) return;
    }
  }
}
