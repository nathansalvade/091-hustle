// Posa il tracciato della linea 1 sulle strade del gioco: corsia di destra, curve percorribili, niente contro muri, pali e auto in sosta.
// node tools/linea1/posa.mjs     legge tracciato.json, scrive src/game/linea1.json (serve Playwright e una build aggiornata)
// Il punto guida e' l'asse anteriore; l'asse posteriore lo insegue, come in un autobus vero.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright'), at = (p) => new URL(p, import.meta.url);
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const run = async ([name, raw]) => {
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } }); page.setDefaultTimeout(300000); page.on('pageerror', (e) => console.log('ERRORE', e.message));
  await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`); await page.waitForFunction(() => document.documentElement.dataset.pronto);
  const out = await page.evaluate((raw) => {
    const g = window.__gioco, { ph, height } = g, R = g.RAPIER, W = 6, WIDE = 3, HALF = 1.28, box = new R.Cuboid(HALF + 0.12, 1.15, 5.8 + 0.1), H = Math.hypot, own = new Set([g.player.body.handle]);
    ph.world.step();
    // punti ogni metro sulla corsia
    const P = raw.punti, seg = raw.strade, nominal = [];
    for (let i = 1; i < P.length; i++) {
      const [ax, az] = P[i - 1], [bx, bz] = P[i], l = H(bx - ax, bz - az), ex = (bx - ax) / l, ez = (bz - az) / l, [w, one] = seg[i - 1];
      for (let s = 0; s < l; s += 1) { const x = ax + ex * s, z = az + ez * s, near = raw.fermate.some(([, sx, sz]) => H(sx - x, sz - z) < 17), off = one ? Math.max(0, near ? w / 2 - 1.7 : (w - 6) / 4) : Math.max(1.42, near ? w / 2 - 1.7 : w / 4); nominal.push({ x: x - ez * off, z: z + ex * off, nx: -ez, nz: ex, add: 0, hold: 0.015 }); }
    }
    // angoli netti a destra: ci si allarga a sinistra prima e dopo, altrimenti le ruote dietro tagliano il marciapiede
    const base = nominal.map((n) => Math.atan2(n.nz, n.nx));
    const swing = []; base.forEach((a, i) => { if (!i) return; const t = Math.atan2(Math.sin(a - base[i - 1]), Math.cos(a - base[i - 1])); if (t > 0.85) swing.push(i); });
    for (const i of swing) for (let k = -16; k <= 12; k++) if (nominal[i + k]) nominal[i + k].add -= WIDE * Math.cos((k + (k < 0 ? 5 : -4)) / 12 * Math.PI / 2 > Math.PI / 2 ? Math.PI / 2 : Math.max(-Math.PI / 2, (k + (k < 0 ? 5 : -4)) / 12 * Math.PI / 2)) ** 2;
    // punti equidistanti di un metro
    const even = (p) => { const o = [{ x: p[0].x, z: p[0].z }]; let left = 1; for (let i = 1; i < p.length; i++) { let ax = p[i - 1].x, az = p[i - 1].z, l = H(p[i].x - ax, p[i].z - az); while (l >= left) { ax += (p[i].x - ax) * left / l; az += (p[i].z - az) * left / l; o.push({ x: ax, z: az }); l -= left; left = 1; } left -= l; } return o; };
    /** Nastro elastico: resta vicino alla corsia ma non piega troppo. */
    const relax = (n) => { let p = n.map((q) => ({ x: q.x + q.nx * q.add, z: q.z + q.nz * q.add })); const goal = p.map((q) => ({ ...q })), k = p.length; for (let t = 0; t < 900; t++) { const o = p; p = o.map((q, i) => { if (i < 2 || i > k - 3) return q; const a = o[i - 2], b = o[i - 1], c = o[i + 1], d = o[i + 2], bx = (-a.x + 4 * b.x + 4 * c.x - d.x) / 6, bz = (-a.z + 4 * b.z + 4 * c.z - d.z) / 6, sx = (b.x + c.x) / 2, sz = (b.z + c.z) / 2, m = 0.5; const mx = q.x + (sx * m + bx * (1 - m) - q.x) * 0.45, mz = q.z + (sz * m + bz * (1 - m) - q.z) * 0.45; return { x: mx + (goal[i].x - mx) * n[i].hold, z: mz + (goal[i].z - mz) * n[i].hold }; }); } return p; };
    /** Autobus lungo il percorso: per ogni punto, la posa e se tocca. */
    const sweep = (p) => {
      let bx = p[0].x - (p[3].x - p[0].x) / 3 * W, bz = p[0].z - (p[3].z - p[0].z) / 3 * W; const o = [], tight = []; let sharp = 1e9, where = null;
      p.forEach((q, i) => {
        const dx = q.x - bx, dz = q.z - bz, l = H(dx, dz), ex = dx / l, ez = dz / l; bx = q.x - ex * W; bz = q.z - ez * W;
        const cx = q.x - ex * 3.15, cz = q.z - ez * 3.15, yaw = Math.atan2(-ex, -ez), yf = height(q.x, q.z), yb = height(bx, bz), y = yb + (yf - yb) * (2.85 / W), tilt = Math.atan2(yf - yb, W);
        const rot = new g.THREE.Quaternion().setFromEuler(new g.THREE.Euler(tilt, yaw, 0, 'YXZ')), bus = { x: cx, y: y + 0.55 + 1.15, z: cz }; let hit = 0;
        const edge = Math.abs(cx) > 742 || Math.abs(cz) > 492;
        if (!edge) { const test = (d) => ph.world.intersectionWithShape({ x: cx - ez * d, y: bus.y, z: cz + ex * d }, rot, box, undefined, undefined, undefined, undefined, (c) => !own.has(c.parent()?.handle) && !c.isSensor()); if (test(0)) { hit = 9; for (let d = 0.2; d < 3 && hit === 9; d += 0.2) { if (!test(d)) hit = d; else if (!test(-d)) hit = -d; } } }
        if (i > 3) { const a = p[i - 3], b = p[i - 1], u = Math.atan2(b.x - a.x, b.z - a.z), v = Math.atan2(q.x - b.x, q.z - b.z), t = Math.abs(Math.atan2(Math.sin(v - u), Math.cos(v - u))); const r = t > 0.001 ? H(q.x - a.x, q.z - a.z) / 2 / t : 1e9; if (r < 7) tight.push(i - 1); if (r < sharp) { sharp = r; where = [b.x.toFixed(0), b.z.toFixed(0)]; } }
        o.push({ x: cx, z: cz, yaw, hit });
      });
      return { o, sharp, tight, where };
    };
    let p = []; const story = [];
    for (let round = 0; round < 40; round++) {
      p = relax(nominal); const last = sweep(p), bad = last.o.map((q, i) => [q.hit, i]).filter(([h]) => h); story.push(`${bad.length}/${last.tight.length}`); if (!bad.length && !last.tight.length) break;
      // curva troppo stretta per dodici metri: la si prende piu' larga
      for (const i of new Set(last.tight.flatMap((i) => Array.from({ length: 19 }, (_, k) => i + k - 9)))) if (nominal[i]) nominal[i].hold = Math.max(0.004, nominal[i].hold * 0.8);
      for (const [h, i] of bad) { const push = h === 9 ? 0 : (Math.abs(h) + 0.1) * Math.sign(h) * 0.3; for (let k = -9; k <= 5; k++) { const n = nominal[i + k]; if (n) n.add = Math.max(-2.6, Math.min(2.6, n.add + push * Math.cos((k + 2) / 7 * Math.PI / 2) ** 2)); } }
    }
    const e = even(p), fin = sweep(e), stops = raw.fermate.map(([name, x, z]) => { let b = 1e9, s = 0; e.forEach((q, i) => { const d = H(q.x - x, q.z - z); if (d < b) { b = d; s = i; } }); return { name, s: s + 1, d: +b.toFixed(1) }; });
    return { punti: e.map((q) => [+q.x.toFixed(2), +q.z.toFixed(2)]), fermate: stops, storia: story, urti: fin.o.map((q, i) => [i, +q.x.toFixed(1), +q.z.toFixed(1), +q.hit.toFixed(1)]).filter((q) => q[3]), svolte: swing.map((i) => [Math.round(nominal[i].x), Math.round(nominal[i].z)]), raggio: `${fin.sharp.toFixed(1)} a ${fin.where}` };
  }, raw);
  await page.close();
  console.log(name, `${out.punti.length} m`, 'contatti per giro', out.storia.join(' '), 'raggio minimo', out.raggio, 'svolte', JSON.stringify(out.svolte), 'fermate', JSON.stringify(out.fermate)); if (out.urti.length) console.log('  ancora a contatto:', JSON.stringify(out.urti));
  return [name, { punti: out.punti, fermate: out.fermate.map(({ name, s }) => ({ nome: name, s })) }];
};
const lines = Object.fromEntries(await Promise.all(Object.entries(JSON.parse(readFileSync(at('tracciato.json'), 'utf8'))).map(run)));
writeFileSync(at('../../src/game/linea1.json'), `${JSON.stringify(lines)}\n`);
await browser.close(); await server.close();
process.exit(0);
