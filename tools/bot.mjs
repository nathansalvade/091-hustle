// Collaudo del percorso: un bot va dalla stazione a Piazza Grande e al castello, a piedi e in auto;
// un altro attraversa la stazione: gradinata, atrio, marciapiedi 1 e 2/3, cavalcavia; un altro i luoghi modellati a mano.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const url = `${server.resolvedUrls.local[0]}?manuale=1`;
mkdirSync('shots', { recursive: true });

async function run(mode) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
  page.setDefaultTimeout(120000); // tre pagine insieme senza scheda grafica: il primo fotogramma puo' tardare
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => document.documentElement.dataset.pronto, null, { timeout: 120000 });
  await page.click('#play');
  const res = await page.evaluate(async (mode) => {
    const g = window.__gioco, map = await (await fetch('data/map.json')).json();
    g.input.lock = () => {};
    const drive = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service']);
    const nodes = new Map(), key = (p) => `${p[0].toFixed(1)}_${p[1].toFixed(1)}`;
    const node = (p) => { const k = key(p); if (!nodes.has(k)) nodes.set(k, { p, e: [] }); return nodes.get(k); };
    for (const r of map.roads) {
      if (r.u || (mode === 'auto' && (!drive.has(r.k) || r.w < 3.5)) || r.k === 'steps') continue;
      for (let i = 1; i < r.p.length; i++) {
        const a = node(r.p[i - 1]), b = node(r.p[i]), l = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]) * (mode === 'auto' && r.k === 'service' ? 3 : 1);
        if (r.o !== '-1') a.e.push([b, l]);
        if (mode === 'piedi' || !['yes', '-1'].includes(r.o) || r.k === 'living_street') b.e.push([a, l]);
        if (r.o === '-1') b.e.push([a, l]);
      }
    }
    const all = [...nodes.values()], near = (x, z, ok = () => true) => all.filter(ok).reduce((m, n) => (Math.hypot(n.p[0] - x, n.p[1] - z) < Math.hypot(m.p[0] - x, m.p[1] - z) ? n : m));
    const path = (s, t) => {
      const d = new Map([[s, 0]]), prev = new Map(), open = new Set([s]), done = new Set();
      while (open.size) {
        let n; for (const o of open) if (!n || d.get(o) < d.get(n)) n = o;
        if (n === t) break;
        open.delete(n); done.add(n);
        for (const [m, l] of n.e) { const v = d.get(n) + l; if (!done.has(m) && v < (d.get(m) ?? 1e9)) { d.set(m, v); prev.set(m, n); open.add(m); } }
      }
      if (!d.has(t)) return null;
      const out = [t]; while (out[0] !== s) out.unshift(prev.get(out[0])); return out.map((n) => n.p);
    };
    const targets = mode === 'auto' ? [['Piazza Grande', -125, -18], ['Castello', -300, 215]] : [['Piazza Grande', -190, -25], ['Castello', -345, 95]];
    const log = [], trace = [];
    if (mode === 'auto') { const c = g.cars[0].position; g.player.place(c.x + 1.9, g.height(c.x + 1.9, c.z) + 0.05, c.z); g.advance(0.3); g.input.hold('KeyE', true); g.advance(0.02); g.input.hold('KeyE', false); if (!g.car) return { ok: false, log: ['non sale in auto'] }; }
    const gaze = () => { g.draw(); return g.camera.getWorldDirection(new g.THREE.Vector3()); }, gaze0 = gaze();
    const pos = () => (g.car ? g.car.position : g.player.pos);
    for (const [name, x, z] of targets) {
      const flood = (n0) => { const r = new Set(), st = [n0]; while (st.length) { const n = st.pop(); if (r.has(n)) continue; r.add(n); n.e.forEach(([m]) => st.push(m)); } return r; };
      // si parte dal nodo vicino da cui l'intera rete e' raggiungibile, rispettando i sensi unici
      const starts = all.map((n) => [Math.hypot(n.p[0] - pos().x, n.p[1] - pos().z), n]).sort((m, n) => m[0] - n[0]).slice(0, 40);
      let start, reach; for (const [, n] of starts) { const r = flood(n); if (!reach || r.size > reach.size * 1.5) { start = n; reach = r; } }
      const goal = near(x, z, (n) => reach.has(n)), pts = path(start, goal), miss = Math.hypot(goal.p[0] - x, goal.p[1] - z);
      if (!pts || miss > 60) { log.push(`${name}: nessun percorso (nodo a ${miss.toFixed(0)} m)`); return { ok: false, log }; }
      log.push(`percorso ${pts.reduce((l, p, k) => (k ? l + Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1]) : 0), 0).toFixed(0)} m da ${start.p} a ${goal.p}`);
      // infittisce il percorso
      const w = [pts[0]]; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2)); for (let k = 1; k <= n; k++) w.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
      let i = 0, t = 0, stuck = 0, stucks = 0, lx = pos().x, lz = pos().z, rev = 0, vmax = 0;
      const press = (k, on) => g.input.hold(k, on);
      while (i < w.length - 1 && t < 400) {
        const p = pos(), look = mode === 'auto' ? 3.5 + Math.abs(g.car.speed) * 0.45 : 1.6;
        let best = 1e9; for (let k = i; k < Math.min(w.length, i + 14); k++) { const d = Math.hypot(w[k][0] - p.x, w[k][1] - p.z); if (d < best) { best = d; i = k; } }
        const a = w[Math.min(w.length - 1, i + Math.ceil(look / 2))], yaw = Math.atan2(-(a[0] - p.x), -(a[1] - p.z));
        if (Math.hypot(w.at(-1)[0] - p.x, w.at(-1)[1] - p.z) < (mode === 'auto' ? 5 : 2)) break;
        if (mode === 'auto') {
          let e = yaw - g.car.yaw; e = Math.atan2(Math.sin(e), Math.cos(e));
          const v = g.car.speed, target = Math.max(2.5, 9 - Math.abs(e) * 14); vmax = Math.max(vmax, v);
          press('KeyA', rev > 0 ? e < 0 : e > 0.05); press('KeyD', rev > 0 ? e > 0 : e < -0.05);
          press('KeyW', rev <= 0 && v < target); press('KeyS', rev > 0 || v > target + 1.5);
        } else { g.player.yaw = yaw; press('KeyW', true); press('ShiftLeft', true); }
        g.advance(0.05); t += 0.05; rev -= 0.05; stuck += 0.05;
        if (stuck > 2) { if (Math.hypot(pos().x - lx, pos().z - lz) < 0.8) { stucks++; log.push(`bloccato a ${pos().x.toFixed(0)},${pos().z.toFixed(0)} verso ${name}`); if (mode === 'auto') rev = 1.6; else { g.player.yaw += 1.2 * (stucks % 2 ? 1 : -1); g.advance(0.7); } if (stucks > 6) break; } stuck = 0; lx = pos().x; lz = pos().z; trace.push([Math.round(lx), Math.round(pos().y), Math.round(lz)]); }
      }
      ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft'].forEach((k) => press(k, false));
      const d = Math.hypot(w.at(-1)[0] - pos().x, w.at(-1)[1] - pos().z), under = g.height(pos().x, pos().z) - pos().y;
      log.push(`${name}: distanza finale ${d.toFixed(1)} m in ${t.toFixed(0)} s, blocchi ${stucks}, vmax ${(vmax * 3.6).toFixed(0)} km/h, via «${g.street}», scarto dal suolo ${under.toFixed(2)}`);
      if (d > 8) return { ok: false, log, trace };
      if (mode === 'auto') { const a = gaze().angleTo(gaze0); log.push(`visuale ruotata di ${a.toFixed(4)} rad senza mouse`); if (a > 0.001) return { ok: false, log }; }
      if (mode === 'auto') { press('Space', true); g.advance(1.5); press('Space', false); }
    }
    if (mode === 'auto') { g.input.hold('KeyE', true); g.advance(0.02); g.input.hold('KeyE', false); log.push(g.car ? 'NON scende dall’auto' : 'sceso dall’auto'); if (g.car) return { ok: false, log }; }
    g.advance(0.5); g.draw(); while (g.terrain.pending) await new Promise((r) => setTimeout(r, 60)); g.draw();
    return { ok: true, log };
  }, mode);
  await page.screenshot({ path: `shots/bot-${mode}.png` });
  await page.close();
  console.log(`== ${mode}`, res.ok && !errors.length ? 'OK' : 'FALLITO', '\n' + res.log.join('\n'), errors.join('\n'), res.ok ? '' : JSON.stringify(res.trace?.slice(-8)));
  return res.ok && !errors.length;
}

async function station() {
  const page = await browser.newPage({ viewport: { width: 1200, height: 700 } }), errors = [];
  page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => document.documentElement.dataset.pronto, null, { timeout: 120000 });
  await page.click('#play');
  const res = await page.evaluate(() => {
    const g = window.__gioco, p = g.player, log = []; g.input.lock = () => {};
    const go = (name, pts, y) => {
      for (const [x, z] of pts) {
        let t = 0;
        while (Math.hypot(x - p.pos.x, z - p.pos.z) > 0.4 && t < 40) { p.yaw = Math.atan2(-(x - p.pos.x), -(z - p.pos.z)); g.input.hold('KeyW', true); g.advance(0.05); t += 0.05; }
        if (t >= 40) { log.push(`${name}: bloccato a ${p.pos.x.toFixed(1)},${p.pos.y.toFixed(2)},${p.pos.z.toFixed(1)} verso ${x},${z}`); return false; }
      }
      g.input.hold('KeyW', false); g.advance(0.3);
      const ok = Math.abs(p.pos.y - y) < 0.15; log.push(`${name}: quota ${p.pos.y.toFixed(2)} (attesa ${y}) ${ok ? 'ok' : 'ERRATA'}`); return ok;
    };
    const ok = [
      go('atrio', [[235.9, -325], [235.75, -329.5], [236.1, -337]], 12.07),
      go('marciapiede 1', [[236.42, -344.5], [236.5, -348.5]], 12.07),
      go('marciapiede 2/3', [[215, -350.2], [204.5, -350], [204.5, -361], [212, -360.2], [243, -359.2], [300, -356.2]], 12.15),
    ];
    p.place(540.5, 18.2, -322, 0); g.advance(0.5); ok.push(go('cavalcavia', [[539.5, -327], [540.5, -340]], 17.8));
    // la partenza da dentro l'atrio fino alla piazza
    p.place(236.1, 12.2, -337, 0); g.advance(0.3); ok.push(go('uscita', [[235.75, -329.5], [235.9, -322]], g.height(235.9, -322)));
    // visuale a ridosso degli archi, in tutte le direzioni: fra la testa e la telecamera non deve mai esserci un muro
    let tried = 0, through = 0;
    for (const [x, z] of [[220.2, -330.6], [226, -330.35], [230.3, -330.6], [233.9, -330.4], [237.5, -330.2], [243, -329.9], [250, -329]]) for (let k = 0; k < 18; k++) for (const tilt of [-0.35, 0.12, 0.7]) {
      p.place(x, 12.12, z, (k * Math.PI) / 9); g.look(tilt); g.advance(0.02);
      const h = p.pos.clone(); h.y += 1.62; const d = g.eye().sub(h), l = d.length(); tried++;
      if (l > 0.03 && g.ph.ray(h, d.divideScalar(l), l, p.body) !== null) through++;
    }
    log.push(`telecamera agli archi: ${tried} visuali, ${through} oltre un muro`); ok.push(through === 0);
    return { ok: ok.every(Boolean), log };
  });
  await page.close();
  console.log('== stazione', res.ok && !errors.length ? 'OK' : 'FALLITO', '\n' + res.log.join('\n'), errors.join('\n'));
  return res.ok && !errors.length;
}
/** Luoghi della 0.2.1: sottopasso a piedi e in auto fino alla rotonda, scala di Via Luini, passerella del Centro professionale, piazza del Palacinema. */
async function places() {
  const page = await browser.newPage({ viewport: { width: 1200, height: 700 } }), errors = [];
  page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => document.documentElement.dataset.pronto, null, { timeout: 120000 });
  await page.click('#play');
  const res = await page.evaluate(async () => {
    const g = window.__gioco, p = g.player, log = []; g.input.lock = () => {};
    const hold = (k, on) => g.input.hold(k, on), tap = (k) => { hold(k, true); g.advance(0.05); hold(k, false); g.advance(0.1); };
    const check = (name, y, want) => { const ok = Math.abs(y - want) < 0.2; log.push(`${name}: quota ${y.toFixed(2)} (attesa ${want}) ${ok ? 'ok' : 'ERRATA'}`); return ok; };
    const walk = (name, [first, ...pts], y, y0) => {
      p.place(first[0], y0, first[1], 0); g.advance(0.4);
      for (const [x, z] of pts) {
        let t = 0;
        while (Math.hypot(x - p.pos.x, z - p.pos.z) > 0.4 && t < 40) { p.yaw = Math.atan2(-(x - p.pos.x), -(z - p.pos.z)); hold('KeyW', true); g.advance(0.05); t += 0.05; }
        hold('KeyW', false);
        if (t >= 40) { log.push(`${name}: bloccato a ${p.pos.x.toFixed(1)},${p.pos.y.toFixed(2)},${p.pos.z.toFixed(1)} verso ${x},${z}`); return false; }
      }
      g.advance(0.3); return check(name, p.pos.y, y);
    };
    const under = [[-323, 183], [-325.5, 190.5], [-324.8, 196], [-328.5, 203], [-330.2, 209], [-332.8, 215], [-335.6, 222.5], [-338.6, 229.3], [-338, 238], [-345, 248]];
    const ok = [
      walk('sottopasso a piedi', under, 3.65, 4.6),
      walk('scala di Via Luini', [[-309.5, 183], [-311.8, 184.9], [-319.1, 187.2], [-319.8, 190.2]], g.height(-319.8, 190.2), 5.2),
      walk('ingresso del Centro professionale', [[-528, 425], [-525.1, 432.5], [-521.6, 441.6]], 7.56, 8.4),
      walk('piazza del Palacinema', [[-297, 160], [-289, 150], [-283.6, 146.4]], g.height(-283.6, 146.4) + 0.03, 6),
    ];
    // la stessa strada in auto, con un rimetti-in-strada a meta' sala: l'auto deve restare sotto la soletta
    const c = g.cars[0], [a, b] = under; c.start(); c.upright(a[0], g.height(...a), a[1], Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]))); g.advance(0.5);
    p.place(c.position.x - 1.9, c.position.y + 0.3, c.position.z, 0); g.advance(0.3); tap('KeyE');
    if (!g.car) return { ok: false, log: [...log, 'non sale in auto'] };
    let t = 0;
    for (const [i, [x, z]] of under.entries()) {
      while (i && Math.hypot(x - g.car.position.x, z - g.car.position.z) > 2.2 && t < 60) {
        const q = g.car.position; let e = Math.atan2(-(x - q.x), -(z - q.z)) - g.car.yaw; e = Math.atan2(Math.sin(e), Math.cos(e));
        hold('KeyA', e > 0.05); hold('KeyD', e < -0.05); hold('KeyW', g.car.speed < 3); hold('KeyS', g.car.speed > 4); g.advance(0.05); t += 0.05;
      }
      if (i === 5) { ['KeyA', 'KeyD', 'KeyW', 'KeyS'].forEach((k) => hold(k, false)); const y = g.car.position.y; tap('KeyR'); g.advance(1); ok.push(check('auto rimessa in strada nel sottopasso', g.car.position.y, +y.toFixed(2))); }
    }
    ['KeyA', 'KeyD', 'KeyW', 'KeyS'].forEach((k) => hold(k, false));
    log.push(`sottopasso in auto: ${t.toFixed(0)} s, a ${g.car.position.x.toFixed(1)},${g.car.position.y.toFixed(2)},${g.car.position.z.toFixed(1)}`); ok.push(t < 60 && g.car.position.y < 5);
    g.advance(0.2); g.draw(); while (g.terrain.pending) await new Promise((r) => setTimeout(r, 60)); g.draw();
    return { ok: ok.every(Boolean), log };
  });
  await page.waitForTimeout(1200); // finisce la dissolvenza del menu
  await page.screenshot({ path: 'shots/bot-luoghi.png' });
  await page.close();
  console.log('== luoghi', res.ok && !errors.length ? 'OK' : 'FALLITO', '\n' + res.log.join('\n'), errors.join('\n'));
  return res.ok && !errors.length;
}
/** M apre la mappa; Esc la chiude e si continua a giocare; un altro Esc apre la pausa. */
async function bigMap() {
  const page = await browser.newPage({ viewport: { width: 1200, height: 700 } }), errors = [];
  page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => document.documentElement.dataset.pronto, null, { timeout: 120000 });
  await page.click('#play');
  const state = (key) => page.evaluate((k) => {
    const g = window.__gioco; g.input.lock = async () => true; if (k) { window.dispatchEvent(new window.KeyboardEvent('keydown', { code: k })); window.dispatchEvent(new window.KeyboardEvent('keyup', { code: k })); } g.advance(0.01);
    return `${g.playing ? 'gioco' : 'pausa'}${document.querySelector('#big').hidden ? '' : ' + mappa'}`;
  }, key);
  const seen = [], want = ['gioco', 'gioco + mappa', 'gioco', 'gioco + mappa', 'gioco', 'pausa'];
  for (const k of ['', 'KeyM', 'Escape', 'KeyM', 'KeyM', 'Escape']) seen.push(await state(k));
  await page.close();
  const ok = seen.join() === want.join() && !errors.length;
  console.log('== mappa', ok ? 'OK' : 'FALLITO', '\n' + seen.join(' → '), errors.join('\n'));
  return ok;
}
const only = process.argv.slice(2), modes = only.length ? only : ['piedi', 'auto', 'stazione', 'luoghi', 'mappa'];
const ok = await Promise.all(modes.map((m) => (m === 'stazione' ? station() : m === 'mappa' ? bigMap() : m === 'luoghi' ? places() : run(m))));
await browser.close();
await server.close();
process.exit(ok.every(Boolean) ? 0 : 1);
