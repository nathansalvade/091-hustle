// Misure di guida senza disegnare: contatto delle ruote, assetto, cordoli, frenata e stabilita' della telecamera.
// node tools/fisica.mjs [berlina|supercar|suv|compatta|utilitaria|furgone...]
import { createRequire } from 'node:module';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const only = process.argv.slice(2);
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
page.on('pageerror', (e) => console.log('ERRORE', e.message));
await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`);
await page.waitForFunction(() => document.documentElement.dataset.pronto, null, { timeout: 120000 });
await page.click('#play');
await page.evaluate(() => { window.__gioco.input.lock = () => {}; });
await page.evaluate(() => { const g = window.__gioco; g.menu.settings.traffic = 'assente'; ['compatta', 'utilitaria', 'furgone'].forEach((t, i) => g.spawn(t, 205 + i * 6, -290, 0)); });
for (const [i, name] of ['berlina', 'supercar', 'suv', 'compatta', 'utilitaria', 'furgone'].entries()) {
  if (only.length && !only.includes(name)) continue;
  console.log(name, JSON.stringify(await page.evaluate((i) => {
    const g = window.__gioco, c = g.cars[i], V = g.THREE.Vector3, hold = (k, on) => g.input.hold(k, on), tap = (k) => { hold(k, true); g.advance(0.02); hold(k, false); }, out = {}, r = (v, n = 3) => +v.toFixed(n);
    if (g.car && g.car !== c) { hold('Space', true); g.advance(3); hold('Space', false); tap('KeyE'); }
    const put = (x, z, yaw) => { c.start(); c.upright(x, g.height(x, z), z, yaw); };
    put(60, 377.8, 1.857); if (g.car !== c) { g.player.place(61, g.height(61, 380.4) + 0.1, 380.4); tap('KeyE'); } if (g.car !== c) return { errore: 'non sale' };
    const up = () => new V(0, 1, 0).applyQuaternion(c.group.quaternion), nose = () => new V(0, 0, -1).applyQuaternion(c.group.quaternion);
    /** Distanza fra il fondo di ogni ruota disegnata e il suolo. */
    const gaps = () => { c.group.updateMatrixWorld(true); return c.traces.map((t, k) => { const h = new V(); c.model.wheels?.[k]?.hub.getWorldPosition(h); return c.model.wheels ? h.y - c.spec.radius - g.height(h.x, h.z) : NaN; }); };
    // caduta da 0,8 m: tempo per fermarsi
    let t = 0, calm = 0; const y0 = []; while (t < 4 && calm < 0.25) { g.advance(1 / 60); t += 1 / 60; y0.push(c.group.position.y); calm = y0.length > 1 && Math.abs(y0.at(-1) - y0.at(-2)) < 0.0004 ? calm + 1 / 60 : 0; }
    out.assestamento = r(t - calm, 2); out.rimbalzo = r(Math.max(...y0.slice(25)) - y0.at(-1)); out.ruote = gaps().map((v) => r(v)); out.quota = r(c.group.position.y - g.height(60, 377.8));
    // accelerazione e frenata
    const pitch = []; hold('KeyW', true); t = 0; while (c.speed < 13.9 && t < 14) { g.advance(1 / 60); t += 1 / 60; pitch.push(nose().y); } out.da0a50 = r(t, 1); out.dove = [c.group.position.x, c.group.position.z, c.speed].map((v) => r(v, 1)); hold('KeyW', false);
    const a = c.group.position.clone(), v0 = c.speed; hold('KeyS', true); t = 0; const dive = []; while (c.speed > 0.6 && t < 8) { g.advance(1 / 60); t += 1 / 60; dive.push(nose().y); } hold('KeyS', false); out.frenata = [r(v0 * 3.6, 0), r(a.distanceTo(c.group.position), 1)];
    out.beccheggio = [r(Math.max(...pitch) - Math.min(...pitch)), r(Math.max(...dive) - Math.min(...dive))];
    // marciapiede preso di traverso a circa 25 km/h, poi telecamera: scatti verticali per fotogramma
    put(60, 377.8, 1.857 + 0.45); g.advance(1); g.player.yaw = c.yaw; const cam = [], car = [], gap = [], tilt = []; hold('KeyW', true);
    for (t = 0; t < 2.6; t += 1 / 60) { if (c.speed > 7) hold('KeyW', false); g.advance(1 / 60); cam.push(g.eye().y); car.push(c.group.position.y); gap.push(...gaps()); tilt.push(up().y); } hold('KeyW', false);
    const jerk = (l) => { let m = 0; for (let k = 2; k < l.length; k++) m = Math.max(m, Math.abs(l[k] - 2 * l[k - 1] + l[k - 2])); return r(m * 1000, 1); };
    out.cordolo = { ruotaMin: r(Math.min(...gap)), ruotaMax: r(Math.max(...gap)), scattoAuto: jerk(car), scattoTelecamera: jerk(cam), inclinazione: r(Math.acos(Math.min(...tilt)) * 57.3, 1) };
    // urto contro una facciata: nessun attraversamento, nessun salto
    put(60, 377.8, 1.857); g.advance(0.6); hold('KeyW', true); hold('KeyD', true); let top = 0; for (t = 0; t < 5; t += 1 / 60) { g.advance(1 / 60); top = Math.max(top, c.group.position.y - g.height(c.group.position.x, c.group.position.z)); } hold('KeyW', false); hold('KeyD', false);
    out.urto = { altezzaMax: r(top), dritta: up().y > 0.9 };
    c.upright(205 + i * 6, g.height(205 + i * 6, -290), -290, 0); // libera la pista per il prossimo
    return out;
  }, i)));
}
await browser.close(); await server.close();
process.exit(0);
