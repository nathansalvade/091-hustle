// Collaudo del territorio: un'auto guidata da un bot percorre la strada vera da Locarno a Sonogno, senza caricamenti ne' salti.
// node tools/viaggio.mjs [tratto...]   tratti: 0..5 (tutti insieme se non indicati), da-a (numeri delle tappe) | intero (un solo viaggio continuo)
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';

/** Tappe in coordinate svizzere LV95, sulla strada. */
const STOPS = [
  ['Stazione di Locarno', 2705260, 1114270], ['Minusio', 2706300, 1114650], ['Tenero', 2708900, 1115200], ['Gordola', 2710010, 1115400], ['Diga di Contra', 2709030, 1117030], ['Vogorno', 2709650, 1119990],
  ['Bivio per Corippo', 2708560, 1121750], ['Lavertezzo', 2707900, 1124080], ['Brione Verzasca', 2704300, 1128000], ['Gerra Verzasca', 2705130, 1130500], ['Frasco', 2705200, 1132600], ['Sonogno', 2703830, 1134040],
];
const LEGS = { 0: [0, 2], 1: [2, 4], 2: [4, 6], 3: [6, 7], 4: [7, 9], 5: [9, 11], intero: [0, 11] };
const { chromium } = createRequire(import.meta.url)('playwright');
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
mkdirSync('shots', { recursive: true });

async function leg(name) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } }), errors = [];
  page.setDefaultTimeout(1800000);
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`);
  await page.waitForFunction(() => document.documentElement.dataset.pronto);
  await page.click('#play');
  const [a, b] = LEGS[name] ?? name.split('-').map(Number), r = await page.evaluate(async ({ stops }) => {
    const g = window.__gioco, V = g.THREE.Vector3, [city, land] = await Promise.all(['data/map.json', 'data/regione/mappa.json'].map(async (u) => (await fetch(u)).json()));
    g.input.lock = () => {};
    // rete stradale: citta' e valle si toccano dove i nodi coincidono
    const DRIVE = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street']), nodes = new Map();
    let part = 0; const node = (x, z) => { const k = `${Math.round(x)}_${Math.round(z)}`; let n = nodes.get(k); if (!n) nodes.set(k, n = { x, z, e: [], part }); return n; };
    const link = (p, cost, way, big) => { for (let i = 1; i < p.length; i++) { const u = node(...p[i - 1]), v = node(...p[i]), l = Math.hypot(u.x - v.x, u.z - v.z) * cost; if (big) u.big = v.big = true; if (way !== '-1') u.e.push([v, l]); if (way !== 'yes') v.e.push([u, l]); } };
    for (const w of city.roads) if (!w.u && DRIVE.has(w.k.replace('_link', ''))) link(w.p, w.k === 'trunk' ? 9 : w.w < 5 || w.k === 'living_street' ? 4 : 1, w.o, true);
    part = 1;
    for (const [k, , , , , f] of land.vie) if (DRIVE.has(k)) { const p = []; for (let i = 0; i < f.length; i += 2) p.push([f[i] / 2, f[i + 1] / 2]); link(p, { trunk: 9, primary: 1, secondary: 1, tertiary: 1.05 }[k] ?? 1.4, '', ['primary', 'secondary', 'tertiary'].includes(k)); }
    const all = [...nodes.values()];
    // i capi delle vie tagliate al confine distano qualche metro: si uniscono
    const loose = all.filter((n) => n.e.length === 1); for (const n of loose) for (const m of all) if (m.part !== n.part && Math.hypot(m.x - n.x, m.z - n.z) < 7) { n.e.push([m, 1]); m.e.push([n, 1]); }
    const main = all.filter((n) => n.big), near = (x, z) => main.reduce((m, n) => (Math.hypot(n.x - x, n.z - z) < Math.hypot(m.x - x, m.z - z) ? n : m));
    const path = (s, t) => {
      const d = new Map([[s, 0]]), prev = new Map(), heap = [[0, s]], done = new Set();
      while (heap.length) { let k = 0; for (let i = 1; i < heap.length; i++) if (heap[i][0] < heap[k][0]) k = i; const [c, n] = heap.splice(k, 1)[0]; if (done.has(n)) continue; done.add(n); if (n === t) break; for (const [m, l] of n.e) if (c + l < (d.get(m) ?? 1e9)) { d.set(m, c + l); prev.set(m, n); heap.push([c + l, m]); } }
      if (!d.has(t)) return null; const o = [t]; while (o[0] !== s) o.unshift(prev.get(o[0])); return o;
    };
    const at = stops.map(([n, e, y]) => [n, near(e - 2705000, 1114000 - y)]), route = [at[0][1]], marks = [];
    for (let i = 1; i < at.length; i++) { const p = path(at[i - 1][1], at[i][1]); if (!p) return { ok: false, log: [`nessuna strada da ${at[i - 1][0]} a ${at[i][0]}`] }; route.push(...p.slice(1)); marks.push([at[i][0], route.length - 1]); }
    // punti ogni due metri
    const w = [], stop = new Map(); route.forEach((n, i) => { if (i) { const p = route[i - 1], k = Math.max(1, Math.ceil(Math.hypot(n.x - p.x, n.z - p.z) / 2)); for (let j = 1; j <= k; j++) w.push([p.x + ((n.x - p.x) * j) / k, p.z + ((n.z - p.z) * j) / k]); } else w.push([n.x, n.z]); for (const [m, q] of marks) if (q === i) stop.set(w.length - 1, m); });
    const [x0, z0] = w[0], yaw0 = Math.atan2(-(w[3][0] - x0), -(w[3][1] - z0));
    await g.region.settle(new V(x0, 0, z0));
    g.player.place(x0 + 2, g.height(x0 + 2, z0) + 0.1, z0);
    const c = g.spawn('compatta', x0, z0, yaw0); g.advance(0.3); g.player.place(c.position.x + 1.9, c.position.y, c.position.z); g.advance(0.1); g.input.hold('KeyE', true); g.advance(0.02); g.input.hold('KeyE', false);
    if (!g.car) return { ok: false, log: ['non sale in auto'] };
    let i = 0, t = 0, still = 0, lx = x0, lz = z0, rev = 0, stucks = 0, vmax = 0, slowest = 0, jump = 0, low = 0, last = null, frames = 0, sum = 0; const press = (k, on) => g.input.hold(k, on), seen = [], trouble = [];
    while (i < w.length - 2 && stucks < 12) {
      const p = g.car.position, v = g.car.speed; let best = 1e9; for (let k = i; k < Math.min(w.length, i + 25); k++) { const d = Math.hypot(w[k][0] - p.x, w[k][1] - p.z); if (d < best) { best = d; i = k; } }
      if (best > 25) { trouble.push(`fuori strada ${best.toFixed(0)} m a ${(p.x + 2705000).toFixed(0)}/${(1114000 - p.z).toFixed(0)}`); stucks++; g.car.upright(w[i][0], g.region.floor(w[i][0], p.y, w[i][1], g.height(w[i][0], w[i][1])) + 0.3, w[i][1], Math.atan2(-(w[i + 1][0] - w[i][0]), -(w[i + 1][1] - w[i][1]))); }
      const a = w[Math.min(w.length - 1, i + Math.ceil((3 + Math.abs(v) * 0.42) / 2))], turn = (u) => { let e = u - g.car.yaw; return Math.atan2(Math.sin(e), Math.cos(e)); }, e = turn(Math.atan2(-(a[0] - p.x), -(a[1] - p.z)));
      // rallenta per le curve che vede arrivare
      let bend = 0; for (let k = i; k < Math.min(w.length - 6, i + 6 + Math.ceil(v * 1.1)); k += 3) { const q = Math.atan2(w[k + 3][0] - w[k][0], w[k + 3][1] - w[k][1]) - Math.atan2(w[k + 6][0] - w[k + 3][0], w[k + 6][1] - w[k + 3][1]); bend = Math.max(bend, Math.abs(Math.atan2(Math.sin(q), Math.cos(q)))); }
      const want = Math.max(3, Math.min(15, 15 - bend * 17, 15 - Math.abs(e) * 16));
      press('KeyA', rev > 0 ? e < 0 : e > 0.04); press('KeyD', rev > 0 ? e > 0 : e < -0.04); press('KeyW', rev <= 0 && v < want); press('KeyS', rev > 0 || v > want + 1.5);
      const t0 = performance.now(); g.advance(0.05); g.region.update(g.car.position); const ms = performance.now() - t0; slowest = Math.max(slowest, ms); sum += ms; frames++;
      t += 0.05; rev -= 0.05; still += 0.05; vmax = Math.max(vmax, v);
      const n = g.car.position; if (last) { const dy = Math.abs(n.y - last.y); jump = Math.max(jump, dy); if (dy > 1.5) trouble.push(`salto da ${(last.x + 2705000).toFixed(0)}/${(1114000 - last.z).toFixed(0)} quota ${(last.y + 193).toFixed(1)} a ${(n.y + 193).toFixed(1)}`); } last = { x: n.x, y: n.y, z: n.z };
      const ground = g.region.floor(n.x, n.y, n.z, g.height(n.x, n.z)); low = Math.min(low, n.y - ground);
      if (still > 2.5) { if (Math.hypot(n.x - lx, n.z - lz) < 0.8) { stucks++; trouble.push(`bloccato a ${(n.x + 2705000).toFixed(0)}/${(1114000 - n.z).toFixed(0)}, quota ${(n.y + 193).toFixed(0)}`); rev = 1.8; } still = 0; lx = n.x; lz = n.z; }
      for (const [k, m] of stop) if (k <= i) { seen.push(`${m} a ${(t / 60).toFixed(1)} min, quota ${(n.y + 193).toFixed(0)} m`); stop.delete(k); }
      if (frames % 40 === 0) await new Promise((f) => setTimeout(f)); // i dati arrivano mentre si guida, come nel gioco
    }
    const len = (i * 2) / 1000; g.draw();
    return { ok: i >= w.length - 3, km: +len.toFixed(1), di: +((w.length * 2) / 1000).toFixed(1), minuti: +(t / 60).toFixed(1), vmax: Math.round(vmax * 3.6), tappe: seen, guai: trouble, balzo: +jump.toFixed(2), sotto: +low.toFixed(2), passoMedio: +(sum / frames).toFixed(1), passoPeggiore: Math.round(slowest), ...g.region.tally };
  }, { stops: STOPS.slice(a, b + 1) });
  await page.screenshot({ path: `shots/viaggio-${name}.png` });
  await page.close();
  return { tratto: name, ...r, errori: [...new Set(errors)].slice(0, 5) };
}
const pick = process.argv.slice(2), todo = pick.length ? pick : ['0', '1', '2', '3', '4', '5'];
let bad = 0;
await Promise.all([0, 1, 2].map(async () => { while (todo.length) { const r = await leg(todo.shift()); if (!r.ok || r.errori.length) bad++; console.log(JSON.stringify(r, null, 1)); } }));
await browser.close(); await server.close(); process.exit(bad ? 1 : 0);
