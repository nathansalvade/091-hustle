import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { lanes, quiet, walkways } from '../src/game/paths';
import { Body, type Kind } from '../src/game/fur';
import { gaitLength, trot } from '../src/game/fauna';
import { Figure } from '../src/game/figure';
import { ride } from '../src/game/gait';
import type { Road } from '../src/world/data';

const road = (k: string, w: number, p: [number, number][], u = 0) => ({ k, w, p, u, n: '', o: 0 }) as unknown as Road;
/** Dati scritti nel glb, senza caricare le maglie. */
const extras = (n: string) => { const b = readFileSync(`public/data/vivi/${n}.glb`), l = b.readUInt32LE(12); return JSON.parse(b.subarray(20, 20 + l).toString()).scenes[0].extras; };
const dog = (n: string) => { const d = extras(n); return new Body({ name: n, still: [], fly: [], bones: d.ossa, joints: d.giunti, height: d.alto, scale: d.scala } as Kind); };

describe('rete pedonale', () => {
  const main = road('primary', 8, [[0, 0], [100, 0]]);
  it('mette un marciapiede per lato, fuori dalla carreggiata', () => {
    const n = walkways([main], [], () => true); expect(n.length).toBeGreaterThan(20); for (const p of n) expect(Math.abs(p.z)).toBeGreaterThan(4);
  });
  it('attraversa una strada trafficata solo vicino alle strisce', () => {
    const jump = (c: number[][]) => { const n = walkways([main], c, () => true); return n.flatMap((a) => a.links.filter((l) => a.z * n[l.to].z < 0).map((l) => ({ x: (a.x + n[l.to].x) / 2, cross: l.cross }))); };
    expect(jump([])).toHaveLength(0); const j = jump([[50, 0, 0, 0]]); expect(j.length).toBeGreaterThan(0); for (const k of j) { expect(k.cross).toBe(true); expect(Math.abs(k.x - 50)).toBeLessThan(10); }
  });
  it('ignora le strade in galleria e non fa pedalare sulle strade principali', () => { expect(walkways([road('footway', 2, [[0, 0], [20, 0]], 1)], [], () => true)).toHaveLength(0); expect(lanes([main])).toHaveLength(0); });
  it('i piccioni stanno lontani dalla carreggiata', () => { const n = walkways([main, road('footway', 2, [[50, -40], [50, 40]])], [[50, 0, 0, 0]], () => true), c = quiet(n, [main]); expect(c.size).toBeGreaterThan(3); for (const k of c) expect(Math.abs(k.z)).toBeGreaterThan(8); });
  it('ogni collegamento vale nei due versi', () => { const n = walkways([main, road('footway', 2, [[50, -30], [50, 30]])], [[50, 0, 0, 0]], () => true); n.forEach((a, i) => a.links.forEach((l) => expect(n[l.to].links.some((o) => o.to === i)).toBe(true))); });
});

describe('andatura a quattro zampe', () => {
  const v = new THREE.Vector3(), paw = (b: Body, s: 0 | 1, front: boolean) => { b.g.updateMatrixWorld(true); const n = front ? `zampa${s}` : `garretto${s}`; return v.set(0, -b.rest[n].y, 0).applyMatrix4(b.bones[n].matrixWorld).clone(); };
  for (const n of ['labrador', 'lupo', 'meticcio', 'tigrato']) {
    it(`${n}: il piede a terra non scivola e non affonda`, () => {
      const b = dog(n), speed = 1.1, L = gaitLength(b, speed), dt = 0.02; let slip = 0, k = 0;
      for (let p = 0.05; p < 0.45; p += speed * dt / L) { trot(b, p, speed, 0, 0, 0); const a = paw(b, 0, false); trot(b, p + speed * dt / L, speed, 0, 0, 0); const c = paw(b, 0, false); slip += Math.abs((c.z - a.z) - speed * dt); k++; expect(a.y).toBeGreaterThan(-0.05); }
      expect(slip / k / dt).toBeLessThan(0.45 * speed);
    });
    it(`${n}: seduto poggia le zampe davanti e dietro`, () => { const b = dog(n); trot(b, 0, 0, 1, 0, 0); expect(Math.abs(paw(b, 0, true).y)).toBeLessThan(0.07); expect(b.bones.bacino.position.y).toBeLessThan(b.rest.bacino.y * 0.6); });
  }
});

describe('ciclista', () => {
  it('tiene i polsi alle manopole e i piedi vicino ai pedali', () => {
    const f = new Figure(null), v = new THREE.Vector3();
    for (let a = 0; a < 6; a += 0.7) { ride(f, a, 1); f.g.updateMatrixWorld(true); for (const s of [0, 1] as const) { f.bones[`hand${s}`].getWorldPosition(v); expect(v.distanceTo(new THREE.Vector3(s ? 0.262 : -0.262, 1.075, -0.165))).toBeLessThan(0.03); f.bones[`foot${s}`].getWorldPosition(v); expect(v.y).toBeGreaterThan(0.15); expect(v.y).toBeLessThan(0.65); } }
  });
});

describe('licenze e pesi', () => {
  it('ogni modello resta sotto i 4 MB', async () => { const { readdirSync, statSync } = await import('node:fs'); for (const f of readdirSync('public/data/vivi')) expect(statSync(`public/data/vivi/${f}`).size).toBeLessThan(4 * 1024 * 1024); });
});
