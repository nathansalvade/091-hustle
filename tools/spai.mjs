// Persona davanti al Centro professionale: urti ripetuti a varie velocita' e direzioni, poi la prova che nessun altro passante ha un corpo fisico.
// node tools/spai.mjs     (serve Playwright e una build aggiornata)
import { createRequire } from 'node:module';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 320, height: 200 } }), errors = []; page.setDefaultTimeout(300000); page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`); await page.waitForFunction(() => document.documentElement.dataset.pronto);
const out = await page.evaluate(async () => {
  const g = window.__gioco, { spai, ph, traffic } = g; await g.alive; while (!spai.ready) await new Promise((r) => setTimeout(r, 50)); g.input.lock = () => {}; document.querySelector('#play').click(); g.renderer.render = () => {};
  const run = (s) => { for (let i = 0; i < s * 10; i++) { g.advance(0.1 - 1e-9, 1 / 60); g.drawBy(0.1); } }, count = () => { let dolls = 0, inside = 0; ph.world.bodies.forEach((b) => { if (b.userData?.ragdoll) { dolls++; if (spai.ragdoll && Object.values(spai.ragdoll.limbs).some((l) => l.body.handle === b.handle)) inside++; } }); return { corpi: ph.world.bodies.len(), collider: ph.world.colliders.len(), giunture: ph.world.impulseJoints.len(), snodati: dolls, suoi: inside }; };
  const p = spai.pos.clone(); g.player.place(p.x + 9, g.height(p.x + 9, p.z) + 0.1, p.z + 4); run(1); const c = g.spawn('berlina', p.x + 6, p.z + 6, 0); run(1); const o = { prima: count(), urti: [] };
  for (const [k, v] of [3, 5, 8, 11, 14, 18, 22, 27].entries()) {
    const q = spai.pos, a = 0.39 + [0, Math.PI, 0.35, Math.PI - 0.4][k % 4], x = q.x + Math.sin(a) * 6.5, z = q.z + Math.cos(a) * 6.5; c.start(); c.upright(x, g.height(x, z), z, a); g.advance(0.2); c.body.setLinvel({ x: -Math.sin(a) * v, y: 0, z: -Math.cos(a) * v }, true);
    const r = { v, cade: false, giuntura: 0, testa: 0, sotto: 0 }, at = q.clone(); let t = 0, most = null;
    let hit = false; for (; t < 40; t += 1 / 60) { hit ||= spai.phase !== 'fermo'; if (!hit && t < 3) c.body.setLinvel({ x: -Math.sin(a) * v, y: c.body.linvel().y, z: -Math.cos(a) * v }, true); g.advance(1 / 60 - 1e-9, 1 / 60); if (spai.ragdoll) { r.cade = true; most ??= count(); r.giuntura = Math.max(r.giuntura, spai.ragdoll.gap()); for (const l of Object.values(spai.ragdoll.limbs)) { const h = l.p1.y - g.height(l.p1.x, l.p1.z); r.testa = Math.max(r.testa, l.p1.y - at.y); r.sotto = Math.min(r.sotto, h); } r.lontano = spai.pos.distanceTo(at); } else if (r.cade && !spai.down) break; }
    r.inPiedi = +t.toFixed(1); r.durante = most && `${most.snodati} corpi, ${most.giunture} giunture, tutti suoi ${most.suoi === most.snodati}`; c.start(); c.upright(p.x + 8, g.height(p.x + 8, p.z + 8), p.z + 8, 0); for (let i = 0; i < 60 && spai.phase !== 'fermo'; i++) run(1); r.posto = +Math.hypot(spai.pos.x - p.x, spai.pos.z - p.z).toFixed(2); r.fase = spai.phase;
    for (const n of ['giuntura', 'testa', 'sotto', 'lontano']) r[n] = +(r[n] ?? 0).toFixed(2); o.urti.push(r);
  }
  o.dopo = count();
  // la stessa auto contro i passanti: si scansano, nessuno diventa un corpo snodato
  let tries = 0, dolls = 0, joints = 0, near = 9; for (let i = 0; i < 25; i++) { const w = g.crowd.walkers.filter((w) => !w.seat)[i % 8]; if (!w) { run(0.5); continue; } const a = i, x = w.pos.x + Math.sin(a) * 6, z = w.pos.z + Math.cos(a) * 6; if (!ph.free(x, g.height(x, z) + 0.1, z)) { run(0.2); continue; } c.start(); c.upright(x, g.height(x, z), z, a); c.body.setLinvel({ x: -Math.sin(a) * 12, y: 0, z: -Math.cos(a) * 12 }, true); tries++; for (let k = 0; k < 10; k++) { run(0.1); near = Math.min(near, w.pos.distanceTo(c.position)); if (!spai.ragdoll) { const n = count(); dolls = Math.max(dolls, n.snodati); joints = Math.max(joints, n.giunture); } } }
  // messa di proposito davanti all'autobus e alle auto del traffico: chi investe si ferma, lei si rialza
  const { bus } = g; o.mezzi = []; c.start(); c.upright(p.x + 8, g.height(p.x + 8, p.z + 8), p.z + 8, 0);
  const hit = (what, m, front) => {
    const x = m.position.x - Math.sin(m.yaw) * front, z = m.position.z - Math.cos(m.yaw) * front, y = g.height(x, z), r = { mezzo: what, v: +m.speed.toFixed(1), cade: false, giuntura: 0 }; spai.reset(); spai.pos.set(x, y, z); spai.body.setTranslation({ x, y: y + 0.88, z }, true); spai.body.setNextKinematicTranslation({ x, y: y + 0.88, z }); spai.phase = 'torna'; for (const q of spai.posts) q.pos.copy(spai.pos);
    let t = 0; for (; t < 45 && !(r.cade && !spai.down) && (r.cade || t < 6); t += 1 / 60) { g.advance(1 / 60 - 1e-9, 1 / 60); g.drawBy(1 / 60); if (spai.ragdoll) { r.cade = true; r.giuntura = Math.max(r.giuntura, +spai.ragdoll.gap().toFixed(2)); } }
    r.inPiedi = +t.toFixed(1); r.fase = spai.phase; o.mezzi.push(r); spai.reset();
  };
  g.player.place(bus.position.x + 15, g.height(bus.position.x + 15, bus.position.z) + 0.2, bus.position.z + 8);
  for (const d of [6.4, 7.2]) { for (let i = 0; i < 900 && bus.speed < 6; i++) run(0.1); hit('autobus', bus, d); }
  g.player.place(-190, g.height(-190, -28) + 0.1, -28); for (let k = 0; k < 4; k++) { let u; for (let i = 0; i < 600 && !(u = traffic.live.find((q) => q.speed > 5)); i++) run(0.1); if (u) hit('traffico', u, 2.8 + k * 0.3); }
  o.passanti = { prove: tries, 'corpi snodati': dolls, giunture: joints, 'distanza minima dal centro auto': +near.toFixed(2) }; o.traffico = traffic.live.length; return o;
});
console.log('prima', JSON.stringify(out.prima)); for (const r of out.urti) console.log('  ', JSON.stringify(r)); for (const r of out.mezzi) console.log('  ', JSON.stringify(r)); console.log('dopo', JSON.stringify(out.dopo)); console.log('altri passanti', JSON.stringify(out.passanti));
const bad = out.urti.filter((r) => !r.cade || r.giuntura > 0.25 || r.sotto < -0.25 || r.fase !== 'fermo' || r.posto > 0.3).length + out.mezzi.filter((r) => !r.cade || r.fase === 'cade' || r.giuntura > 0.25).length + +(out.mezzi.length < 4) + errors.length + +(out.dopo.giunture > 0 || out.dopo.snodati > 0 || out.passanti['corpi snodati'] > 0 || out.passanti.giunture > 0);
if (out.urti.some((r) => r.testa > 3.6)) console.log('vola troppo in alto'); if (errors.length) console.log('ERRORI', errors); console.log(bad ? `PROBLEMI: ${bad}` : 'OK'); await browser.close(); await server.close();
process.exit(bad ? 1 : 0);
