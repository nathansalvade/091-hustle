import { describe, expect, it } from 'vitest';
import { HeightMap, HeightTile } from '../src/world/heights';
import { inside, type P2 } from '../src/world/railway';
import { CEILING, ROOM } from '../src/world/rotonda';
import { bare, COLUMNS, covered, crown, cut, cutAll, dig, digTile, distance, FLOOR, GYM, CPT_WINGS, LUINI, MOUTH, open, PALA, PIAZZA, RING, ringAt, roadY, STAIR, streetY, taken, WELLS } from '../src/world/sites';

const long = Math.hypot(LUINI[0][0] - LUINI[1][0], LUINI[0][1] - LUINI[1][1]);
const along = (s: number): P2 => [LUINI[1][0] + ((LUINI[0][0] - LUINI[1][0]) * s) / long, LUINI[1][1] + ((LUINI[0][1] - LUINI[1][1]) * s) / long];

describe('luoghi modellati', () => {
  it('nel sottopasso ci si sta in piedi e in auto, e la soletta resta sotto la strada', () => {
    expect(CEILING - FLOOR).toBeGreaterThan(2.4);
    for (const s of MOUTH) expect(CEILING - streetY(along(s)[0])).toBeGreaterThan(2.2);
    for (let x = LUINI[0][0]; x < LUINI[1][0]; x++) expect(roadY(x)).toBeGreaterThan(CEILING + 0.25);
  });
  it('pilastri e lucernari stanno nella sala, i pilastri fuori dalla bocca', () => {
    for (const [x, z] of COLUMNS) { expect(inside(ROOM, x, z)).toBe(true); expect(open(x, z)).toBe(false); }
    for (const w of WELLS) for (const [x, z] of w) expect(inside(ROOM, x, z)).toBe(true);
    const mouth = [along(MOUTH[0]), along(MOUTH[1])];
    for (const [x, z] of COLUMNS) expect(distance(mouth, x, z, false)).toBeGreaterThan(1.5);
  });
  it('il percorso dalla bocca alla rotonda e\' largo almeno quattro metri', () => {
    const way: P2[] = [[-325.5, 190.5], [-324.8, 196], [-328.5, 203], [-330.2, 209], [-332.8, 215], [-335.6, 222.5], [-338.6, 229.3]];
    for (const [x, z] of COLUMNS) expect(distance(way, x, z, false) - 0.45).toBeGreaterThan(1.2);
    for (const [x, z] of way.slice(1)) expect(distance(ROOM, x, z)).toBeGreaterThan(1.7);
  });
  it('sopra la sala c\'e\' la strada, sotto il pavimento; nella rotonda si vede il fondo', () => {
    const size = 250, n = size + 3, map = new HeightMap(size), t = new HeightTile(-2, -1, size, new Uint16Array(n * n).fill((7 + 20) * 100));
    expect(digTile(t)).toBe(true); map.add(t);
    const [x, z]: P2 = [-333.3, 200.3];
    expect(covered(x, z)).toBe(true); expect(map.at(x, z)).toBeGreaterThan(6.5); expect(dig(x, z, 7)).toBe(FLOOR);
    expect(map.at(RING.x + 100, 100)).toBeCloseTo(7, 1);
    for (let a = 0; a < 6.28; a += 0.3) { const [u, v] = ringAt(45, a); if (v < 249) expect(map.at(u, v)).toBeCloseTo(FLOOR, 2); }
    expect(crown(0, 0, 3)).toBe(3); expect(dig(0, 0, 3)).toBe(3);
  });
  it('gli edifici generici lasciano il posto ai modelli, i vicini restano', () => {
    for (const p of [PALA, GYM, CPT_WINGS]) { expect(cutAll(p)).toBe(true); const c = p.reduce((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length], [0, 0]); expect(cut(c[0], c[1])).toBe(true); }
    expect(cut(-325, 130)).toBe(false); expect(cut(-235, 160)).toBe(false);
  });
  it('niente alberi o marciapiedi dei dati dentro muri, scale e piazze nuove', () => {
    const [bx, bz] = ringAt((RING.r0 + RING.r) / 2, RING.turn);
    expect(taken(bx, bz)).toBe(true); expect(taken(RING.x, RING.z)).toBe(false); expect(taken(-315, 186)).toBe(true);
    expect(bare(-280, 160)).toBe(true); expect(inside(PIAZZA, -280, 160)).toBe(true); expect(STAIR.every(([x, z]) => distance(LUINI, x, z, false) < 4)).toBe(true);
  });
});
