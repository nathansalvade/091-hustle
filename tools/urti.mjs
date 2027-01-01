// Prova gli urti nel gioco vero: facciate, arredo, auto in sosta, auto ferme, traffico e autobus, a piu' velocita'.
// node tools/urti.mjs [muri arredo auto mezzi] [--tutto]     (serve una build aggiornata)
import { createRequire } from 'node:module';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const jobs = {
  muri: async () => {
    const { g, hit, H, roomy } = window.__prova, out = []; let n = 0;
    for (let k = 0; k < 500 && n < 60; k++) {
      const x = -650 + ((k * 137.3) % 1300), z = -400 + ((k * 91.7) % 800), a = k * 1.1, y = H(x, z); if (y < -0.5 || !roomy(x, z, a)) continue; // non nel lago: da li' il gioco riporta a riva
      const d = g.ph.ray({ x, y: y + 1, z }, { x: -Math.sin(a), y: 0, z: -Math.cos(a) }, 60); if (d === null || d < 12 || d > 40) continue;
      out.push(hit('muro', x, z, a, 10 + (n % 5) * 8, d)); n++;
    }
    return out;
  },
  arredo: async () => {
    // pali, alberi, panchine e cestini: tutto cio' che sta in strada
    const { g, hit, roomy } = window.__prova, out = [], P = g.trees.list.filter((t) => !t.soft).map((t) => ['albero', t.x, t.z]).concat(g.arredo.props.lamp.map(([x, , z]) => ['lampione', x, z]), g.arredo.props.bench.map(([x, , z]) => ['panchina', x, z])); let n = 0;
    for (let k = 0; k < 900 && n < 40; k++) { const [name, px, pz] = P[(k * 211) % P.length], a = k * 0.9, x = px + Math.sin(a) * 14, z = pz + Math.cos(a) * 14; if (Math.abs(px) > 700 || Math.abs(pz) > 460) continue; if (!roomy(x, z, a)) continue; if (![0, 0.33, 0.66].every((t) => g.ph.free(x + (px - x) * t, g.height(x + (px - x) * t, z + (pz - z) * t) + 0.1, z + (pz - z) * t)) || Math.abs(g.height(x, z) - g.height(px, pz)) > 0.5) continue; out.push(hit(name, x, z, a, 8 + (n % 4) * 8, 14)); n++; }
    return out;
  },
  auto: async () => {
    // auto in sosta e auto vere ferme: di fronte, di lato e di spigolo
    const { g, hit, roomy } = window.__prova, out = [], lot = g.parked.list.slice(); let n = 0;
    for (let k = 0; k < 900 && n < 26; k++) { const s = lot[(k * 37) % lot.length], a = k * 0.7, x = s.x + Math.sin(a) * 12, z = s.z + Math.cos(a) * 12; if (Math.abs(s.x) > 700 || Math.abs(s.z) > 460 || !g.parked.list.includes(s)) continue; if (!roomy(x, z, a)) continue; if (![0, 0.25, 0.5].every((t) => g.ph.free(x + (s.x - x) * t, g.height(x + (s.x - x) * t, z + (s.z - z) * t) + 0.1, z + (s.z - z) * t))) continue; const was = g.cars.length, r = hit('auto in sosta', x, z, a, 5 + (n % 5) * 6, 12); r.sveglia = g.cars.length - was; out.push(r); n++; }
    return out;
  },
  mezzi: async () => {
    // traffico e autobus in movimento
    const { g, hit, roomy } = window.__prova, out = [];
    for (let k = 0; k < 14; k++) {
      const b = g.bus, side = k % 2 ? 1 : -1, yaw = b.yaw + side * (0.6 + (k % 4) * 0.5), x = b.position.x + Math.sin(yaw) * 14, z = b.position.z + Math.cos(yaw) * 14; if (!roomy(x, z, yaw)) { g.advance(6, 1 / 30); continue; }
      const r = hit('autobus', x, z, yaw, 8 + (k % 4) * 6, 14); r.fermo = +(b.speed.toFixed(1)); r.sfasato = +Math.hypot(b.body.translation().x - b.position.x, b.body.translation().z - b.position.z).toFixed(2); for (let i = 0; i < 40; i++) { g.advance(0.25, 1 / 30); if (i === 8) g.car.upright(x, g.height(x, z), z, yaw); } r.riparte = b.speed > 0.5 || b.phase !== 'corsa'; out.push(r);
    }
    for (let k = 0, n = 0; k < 40 && n < 9; k++) { g.draw(); g.advance(1, 1 / 30); const u = g.traffic.live.filter((u) => !u.car)[k % Math.max(1, g.traffic.live.length)]; if (!u) continue; const a = u.yaw + 1.2 + (k % 3), x = u.position.x + Math.sin(a) * 9, z = u.position.z + Math.cos(a) * 9; if (!roomy(x, z, a)) continue; const r = hit('traffico', x, z, a, 10 + (n % 3) * 6, 9); r.sveglia = +!!u.car; for (let i = 0; i < 100 && (i < 20 || u.car); i++) { g.advance(0.1 - 1e-9, 1 / 30); g.drawBy(0.1); } r.riparte = !u.car; out.push(r); n++; }
    return out;
  },
};
const results = await Promise.all(Object.entries(jobs).filter(([k]) => !only.length || only.includes(k)).map(async ([name, job]) => {
  const page = await browser.newPage({ viewport: { width: 320, height: 200 } }), errors = []; page.setDefaultTimeout(300000); page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`); await page.waitForFunction(() => document.documentElement.dataset.pronto);
  await page.evaluate(async () => {
    const g = window.__gioco; await g.alive; g.input.lock = () => {}; document.querySelector('#play').click(); g.renderer.render = () => {}; g.arredo = await (await fetch('data/props.json')).json();
    const c0 = g.cars[0].position; g.player.place(c0.x + 1.9, g.height(c0.x + 1.9, c0.z) + 0.05, c0.z); g.advance(0.3); g.input.hold('KeyE', true); g.advance(0.02); g.input.hold('KeyE', false); const c = g.car, H = g.height;
    /** C'e' posto per l'auto intera, non solo per una persona? */
    const roomy = (x, z, a) => !g.ph.world.intersectionWithShape({ x, y: H(x, z) + 1.05, z }, { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }, new g.RAPIER.Cuboid(1.05, 0.6, 2.5), undefined, undefined, undefined, c.body);
    /** Lancia l'auto a `v` m/s verso qualcosa a `d` metri e guarda che cosa fa nei tre secondi dopo. */
    const hit = (what, x, z, a, v, d) => {
      c.start(); c.upright(x, H(x, z), z, a); g.input.hold('KeyW', false); g.advance(0.25); c.body.setLinvel({ x: -Math.sin(a) * v, y: 0, z: -Math.cos(a) * v }, true); g.input.hold('KeyW', true);
      let top = -9, spin = 0, blow = 0, low = 9, up = 1, jump = 0, p = c.position.clone(), base = p.y, floor = H(x, z), drop = 0; const r = { what, v, d: +d.toFixed(1), a: `${x.toFixed(0)},${z.toFixed(0)}` };
      for (let i = 0; i < 130; i++) { if (i === 60) g.input.hold('KeyW', false); g.advance(1 / 60 - 1e-9, 1 / 60); const q = c.position, soil = H(q.x, q.z), h = q.y - soil, s = c.body.linvel(); base = Math.max(base, soil + 0.63); drop = Math.max(drop, floor - soil); top = Math.max(top, q.y - base); low = Math.min(low, h); up = Math.min(up, new g.THREE.Vector3(0, 1, 0).applyQuaternion(c.body.rotation()).y); spin = Math.max(spin, Math.hypot(...Object.values(c.body.angvel()))); blow = Math.max(blow, c.impact); jump = Math.max(jump, q.distanceTo(p) - Math.hypot(s.x, s.y, s.z) / 60); p = q.clone(); }
      const q = c.position, m = c.body.translation(), box = new g.RAPIER.Cuboid(0.35, 0.2, 1); r.dentro = !!g.ph.world.intersectionWithShape({ x: m.x, y: m.y + 0.35, z: m.z }, c.body.rotation(), box, undefined, undefined, undefined, c.body);
      return Object.assign(r, { corsa: +Math.hypot(q.x - x, q.z - z).toFixed(1), colpo: +blow.toFixed(1), sale: +top.toFixed(2), dislivello: +drop.toFixed(1), basso: +low.toFixed(2), giro: +spin.toFixed(1), dritta: +up.toFixed(2), salto: +jump.toFixed(2) });
    };
    window.__prova = { g, hit, H, roomy };
  });
  const list = await page.evaluate(job); await page.close(); return [name, list, errors];
}));
let bad = 0;
for (const [name, list, errors] of results) {
  const odd = list.filter((r) => r.sale > 1 || r.basso < -0.6 || (r.dritta < 0.5 && r.dislivello < 0.8) || r.giro > 8 || r.dentro || r.salto > 0.6 || r.fermo > 12), max = (k) => Math.max(...list.map((r) => r[k] ?? 0)); bad += odd.length + errors.length;
  console.log(`${name}: ${list.length} urti, colpo massimo ${max('colpo')} m/s, salita massima ${max('sale')} m, rotazione massima ${max('giro')} rad/s, anomalie ${odd.length}`); for (const r of odd) console.log('  ', JSON.stringify(r)); if (errors.length) console.log('  ERRORI', errors);
  const w = list.filter((r) => 'sveglia' in r); if (w.length) console.log(`   svegliate ${w.reduce((s, r) => s + r.sveglia, 0)}`); const k = list.filter((r) => 'riparte' in r); if (k.length) console.log(`   ripartiti ${k.filter((r) => r.riparte).length} su ${k.length}`);
  if (process.argv.includes('--tutto')) for (const r of list) console.log('  ', JSON.stringify(r));
}
console.log(bad ? `ANOMALIE: ${bad}` : 'OK');
await browser.close(); await server.close();
process.exit(0);
