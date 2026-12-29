// Segue l'autobus della linea 1 per un giro intero, con traffico e passanti attorno: fermate, soste, velocita', compenetrazioni.
// node tools/autobus.mjs [secondi]   (serve una build aggiornata)
import { createRequire } from 'node:module';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright'), total = Number(process.argv[2] ?? 960);
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
/** Un verso per pagina, in parallelo: `line` 0 verso Losone, 1 verso Gordola. */
const ride = async (line) => {
  const page = await browser.newPage({ viewport: { width: 320, height: 200 } }), errors = []; page.setDefaultTimeout(600000); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`); await page.waitForFunction(() => document.documentElement.dataset.pronto); await page.evaluate(() => window.__gioco.alive);
  await page.evaluate(() => { window.__gioco.input.lock = () => {}; document.querySelector('#play').click(); });
  const out = await page.evaluate(async ([line, total]) => {
    const g = window.__gioco, { bus, ph, RAPIER: R } = g; g.renderer.render = () => {}; if (line) bus.enter(1, 0);
    const o = { fermate: [], blocchi: [], urti: [], vmax: 0, frenata: 0, scatto: 0, fine: null, metri: 0, tempo: 0 }, box = new R.Cuboid(1.2, 1.1, 5.7); let frame = 0; const cost = [0, 0]; let was = bus.phase, block = 0, v0 = bus.speed, p0 = bus.position.clone(), s0 = bus.s;
    const cars = () => [...g.cars.map((c) => ['auto ferma', c.position, c.yaw, c.spec.half]), ...g.traffic.live.map((u) => ['traffico', u.position, u.yaw, u.spec.half])];
    for (let t = 0; t < total; t += 1 / 30) {
      const b = bus.position; g.view.override = { eye: b.clone().add(new g.THREE.Vector3(Math.sin(bus.yaw) * 16, 9, Math.cos(bus.yaw) * 16)), at: b.clone(), hour: 11 };
      const c0 = performance.now(); g.advance(1 / 30, 1 / 30); const c1 = performance.now(); if (++frame % 3 === 0) g.drawBy(0.1); cost[0] += c1 - c0; cost[1] += performance.now() - c1; o.tempo = t;
      if (bus.phase !== was) { if (bus.phase === 'fermata') o.fermate.push(`${bus.stop} ${Math.round(t)}s`); if (bus.phase === 'capolinea') { o.fine = Math.round(t); break; } was = bus.phase; }
      o.vmax = Math.max(o.vmax, bus.speed); o.frenata = Math.max(o.frenata, (v0 - bus.speed) * 30); o.scatto = Math.max(o.scatto, bus.position.distanceTo(p0) - bus.speed / 30 - 0.05); v0 = bus.speed; p0.copy(bus.position); o.metri += Math.max(0, bus.s - s0); s0 = bus.s;
      if (bus.speed < 0.1 && bus.phase === 'corsa') block += 1 / 30; else { if (block > 6) o.blocchi.push([Math.round(t), Math.round(block), bus.by, Math.round(b.x), Math.round(b.z)]); block = 0; }
      if (Math.round(t * 30) % 5 === 0) {
        const fx = -Math.sin(bus.yaw), fz = -Math.cos(bus.yaw), q = bus.body.rotation(), c = bus.body.translation();
        if (Math.abs(b.x) < 740 && Math.abs(b.z) < 490 && ph.world.intersectionWithShape({ x: c.x, y: c.y + 1.85, z: c.z }, q, box, undefined, undefined, undefined, bus.body, (k) => k.parent()?.handle === ph.ground.handle)) o.urti.push(['muro o arredo', Math.round(b.x), Math.round(b.z)]);
        for (const [n, p, yaw, h] of cars()) if (Math.hypot(p.x - b.x, p.z - b.z) < 9) for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1]]) { const x = p.x + Math.cos(yaw) * h.x * i - Math.sin(yaw) * h.z * j - b.x, z = p.z - Math.sin(yaw) * h.x * i - Math.cos(yaw) * h.z * j - b.z; if (Math.abs(x * fx + z * fz) < 5.7 && Math.abs(x * -fz + z * fx) < 1.2) { o.urti.push([n, Math.round(b.x), Math.round(b.z)]); break; } }
        for (const w of g.crowd.walkers) { const x = w.pos.x - b.x, z = w.pos.z - b.z; if (Math.abs(x * fx + z * fz) < 5.6 && Math.abs(x * -fz + z * fx) < 1) o.urti.push(['persona', Math.round(b.x), Math.round(b.z)]); }
      }
    }
    const n = {}; for (const [k, x, z] of o.urti) { const m = `${k} a ${x},${z}`; n[m] = (n[m] ?? 0) + 1; } o.urti = n; o.stretti = g.traffic.narrow.length; o.corsie = Math.round(g.traffic.length); let boxes = 0; g.scene.traverse((k) => { if (k.name === 'autobus') boxes++; }); o.autobus = boxes; o.fermi = g.standing.list.autobus.length; o.metri = Math.round(o.metri); o.calcolo = cost.map(Math.round); return o;
  }, [line, total]);
  await page.close(); return [line ? 'verso Gordola' : 'verso Losone', out, errors];
};
for (const [n, o, e] of await Promise.all([ride(0), ride(1)])) { console.log(n, JSON.stringify(o, null, 1).replace(/\n\s+/g, ' ')); if (e.length) console.log('ERRORI', e); }
await browser.close(); await server.close();
process.exit(0);
