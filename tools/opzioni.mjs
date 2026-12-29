/* global navigator, Event, localStorage */
// Muove ogni impostazione dai controlli veri del menu e misura se il gioco cambia davvero; prova anche il gamepad con un controller finto.
// node tools/opzioni.mjs [cartella degli screenshot]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright'), dir = process.argv[2] ?? 'shots'; mkdirSync(dir, { recursive: true });
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); page.setDefaultTimeout(110000);
let bad = 0; const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(() => {
  const pad = window.__pad = { connected: true, mapping: 'standard', index: 0, id: 'finto', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
  window.__padOn = false; navigator.getGamepads = () => (window.__padOn ? [pad] : []);
});
await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`);
await page.waitForFunction(() => document.documentElement.dataset.pronto);
const results = await page.evaluate(async () => {
  const g = window.__gioco, out = [], ok = (name, pass, data) => out.push([name, !!pass, data]), wait = (ms) => new Promise((f) => setTimeout(f, ms));
  g.input.lock = async () => true; await g.alive; const real = g.renderer.render; g.renderer.render = () => {};
  const set = (k, v) => { const r = document.querySelector(`#s-${k}`), i = r ?? document.querySelector(`[name=s-${k}][value="${v}"]`); if (!i) throw new Error(`manca ${k}`); if (r) r.value = v; else i.checked = true; i.dispatchEvent(new Event('input', { bubbles: true })); };
  const run = (s) => { for (let t = 0; t < s; t += 1 / 60) { g.advance(1 / 61); g.draw(); } };
  document.querySelector('#play').click(); g.player.place(-40, g.height(-40, 0) + 0.1, 0); run(1);
  set('fov', 50); run(1.5); const f1 = g.camera.fov; set('fov', 80); run(1.5); ok('campo visivo', g.camera.fov - f1 > 25, [f1, g.camera.fov]); set('fov', 62);
  const turn = (dy) => { const a = g.camera.rotation.clone(), v = new g.THREE.Vector3(); g.look(0); run(0.4); g.camera.getWorldDirection(v); const y = v.y; g.input.dy = dy; run(0.1); g.camera.getWorldDirection(v); void a; return v.y - y; };
  set('invert', 'false'); const n = turn(60); set('invert', 'true'); const i = turn(60); ok('verticale invertita', n * i < 0, [n, i]); set('invert', 'false');
  const yaw = (dx) => { const a = g.player.yaw; g.input.dx = dx; run(0.05); return Math.abs(g.player.yaw - a); }; set('sensitivity', 0.5); const s1 = yaw(50); set('sensitivity', 1.5); const s2 = yaw(50); ok('sensibilita', s2 / s1 > 2, [s1, s2]); set('sensitivity', 1);
  set('fps', 'true'); run(0.6); const el = document.querySelector('#fps'); ok('fotogrammi a schermo', el && !el.hidden, el?.textContent); set('fps', 'false'); ok('fotogrammi nascosti', document.querySelector('#fps').hidden);
  const live = () => g.traffic.units.filter((u) => u.live).length; g.hour = 12; set('traffic', 'normale'); run(20); const t1 = live(); set('traffic', 'assente'); run(25); const t0 = live(); ok('traffico', t1 >= 4 && t0 < t1, [t1, t0]); set('traffic', 'normale');
  g.player.place(-190, g.height(-190, -28) + 0.1, -28); const people = () => g.crowd.walkers.length, m = {}; for (const q of ['bassa', 'alta']) { set('quality', q); run(6); m[q] = [people(), g.renderer.getPixelRatio(), g.renderer.shadowMap.enabled, g.scene.children.flatMap((o) => (o.isDirectionalLight ? [o.shadow.mapSize.x] : []))[0]]; } ok('qualita', JSON.stringify(m.bassa) !== JSON.stringify(m.alta) && m.alta[0] > m.bassa[0], m); set('quality', 'media');
  const level = async (v, a) => { set('volume', v); set('ambience', a); await wait(400); return [g.sound.master.gain.value, g.sound.city.gain.value]; }; const v1 = await level(1, 1), v0 = await level(0.2, 0); ok('volumi', v1[0] > v0[0] + 0.5 && v1[1] > v0[1] + 0.2, [v1, v0]); await level(0.7, 1);
  // Livello all'uscita con molti suoni insieme: non deve saturare.
  const c = g.sound.ctx, tap = c.createAnalyser(), data = new Float32Array(tap.fftSize = 8192); g.sound.master.connect(tap); set('volume', 1); let peak = 0, sq = 0, k = 0; g.player.place(g.cars[0].position.x + 2, g.cars[0].position.y, g.cars[0].position.z); g.input.hold('KeyE', true); g.advance(0.02); g.input.hold('KeyE', false); g.input.hold('KeyW', true); g.input.hold('KeyH', true);
  for (let r = 0; r < 25; r++) { run(0.1); await wait(60); tap.getFloatTimeDomainData(data); for (const x of data) { peak = Math.max(peak, Math.abs(x)); sq += x * x; k++; } } ok('audio senza saturazione', c.state === 'running' && peak > 0.02 && peak <= 1, { stato: c.state, picco: +peak.toFixed(3), efficace: +Math.sqrt(sq / k).toFixed(3) }); g.input.hold('KeyW', false); g.input.hold('KeyH', false); set('volume', 0.7);
  // Gamepad finto: guida, mappa con zoom e spostamento, uscita, a piedi.
  window.__padOn = true; const pad = window.__pad, press = (b) => { pad.buttons[b] = { pressed: true, touched: true, value: 1 }; run(0.05); pad.buttons[b] = { pressed: false, touched: false, value: 0 }; run(0.05); };
  ok('in auto', g.car); g.traffic.units.forEach((u) => { u.live = false; }); const v = g.car?.speed ?? 0, back = 6; pad.buttons[back] = { pressed: true, touched: true, value: 1 }; run(1.5); pad.buttons[back] = { pressed: false, touched: false, value: 0 }; ok('gamepad: retromarcia dal muro', Math.abs((g.car?.speed ?? 0) - v) > 1, [v, g.car?.speed]);
  for (let t = 0; t < 8 && Math.abs(g.car?.speed ?? 0) > 0.3; t++) { pad.buttons[0] = { pressed: true, touched: true, value: 1 }; run(0.6); } pad.buttons[0] = { pressed: false, touched: false, value: 0 }; run(0.2);
  press(8); const z0 = g.atlas.scale ?? g.atlas.zoom, open = !document.querySelector('#big')?.hidden; pad.axes[0] = 0.9; run(0.4); pad.axes[0] = 0; pad.buttons[7] = { pressed: true, touched: true, value: 1 }; run(0.4); pad.buttons[7] = { pressed: false, touched: false, value: 0 }; const z1 = g.atlas.scale ?? g.atlas.zoom; press(8); ok('gamepad: mappa', open && z1 !== z0, [z0, z1]);
  press(3); ok('gamepad: scende', !g.car); const p = g.player.pos.clone(); pad.axes[1] = -1; run(1); pad.axes[1] = 0; ok('gamepad: cammina', g.player.pos.distanceTo(p) > 0.8, g.player.pos.distanceTo(p)); press(9); ok('gamepad: pausa', !g.playing);
  window.__padOn = false; g.renderer.render = real; return out;
});
for (const [name, pass, data] of results) { if (!pass) bad++; console.log(`${pass ? 'OK ' : 'NO '} ${name} ${JSON.stringify(data ?? '')}`); }
if (errors.length) { bad++; console.log(errors.join(' | ')); }
await page.evaluate(() => document.querySelector('[data-tab=settings], [data-tab=options], [data-tab=impostazioni]')?.click()); await page.waitForTimeout(700); await page.screenshot({ path: `${dir}/impostazioni.png` });
await page.evaluate(() => { document.querySelector('.indietro:not([hidden])')?.click(); document.querySelector('[data-tab=controls], [data-tab=comandi], [data-tab=keys]')?.click(); }); await page.waitForTimeout(700); await page.screenshot({ path: `${dir}/comandi.png` });
// Il contatore vive nel ciclo normale, che la prova manuale non usa: si controlla in una pagina a parte.
const live = await browser.newPage({ viewport: { width: 480, height: 300 } }); live.setDefaultTimeout(110000); await live.addInitScript(() => localStorage.setItem('locarno3d.impostazioni', JSON.stringify({ quality: 'bassa', fps: true })));
await live.goto(server.resolvedUrls.local[0]); await live.waitForFunction(() => document.documentElement.dataset.pronto); await live.evaluate(() => document.querySelector('#play').click());
const fps = await live.waitForFunction(() => /\d/.test(document.querySelector('#fps')?.textContent ?? '') && document.querySelector('#fps').textContent, null, { timeout: 60000 }).then((h) => h.jsonValue(), () => null); console.log(`${fps ? 'OK ' : 'NO '} contatore nel ciclo normale ${fps}`); if (!fps) bad++;
await browser.close(); await server.close(); process.exit(bad ? 1 : 0);
