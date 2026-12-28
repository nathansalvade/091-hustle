// Screenshot di verifica: node tools/shots.mjs <cartella> [nome...]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
// x,z in metri locali; y sopra il terreno; ora del giorno
const VIEWS = {
  piazza: { e: [-215, 1.7, -30], a: [-160, 8, -62], h: 10.5 }, piazza2: { e: [-110, 1.7, -35], a: [-190, 9, -58], h: 10.5 },
  portici: { e: [-172, 1.7, -46], a: [-140, 3, -58], h: 11 }, torre: { e: [-215, 1.7, -40], a: [-280, 24, 14], h: 10 }, strisce: { e: [-88, 7, -20], a: [-95, 0, -34], h: 11 }, auto: { e: [187, 2.0, -302], a: [191, 0.4, -307], h: 11 }, corte: { e: [-335, 12, 215], a: [-365, 9, 160], h: 11 }, castello: { e: [-330, 1.7, 215], a: [-376, 10, 165], h: 11 },
  stazione: { e: [184, 1.7, -318], a: [230, 5, -345], h: 10.5 }, lungolago: { e: [208, 1.7, -60], a: [330, 6, 100], h: 17.5 },
  vicolo: { e: [-435, 1.7, -60], a: [-400, 4, -20], h: 12 }, viale: { e: [60, 1.7, 60], a: [120, 5, 200], h: 15 },
  alto: { e: [-60, 90, 190], a: [-200, 0, -40], h: 11 }, zenit: { e: [-180, 420, 1], a: [-180, 0, 0], h: 13 }, nord: { e: [300, 60, 150], a: [-200, 60, -500], h: 16 },
  staz_a: { e: [236, 1.7, -300], a: [236, 7, -338], h: 14 }, staz_b: { e: [205, 1.7, -372], a: [300, 3, -358], h: 11 }, staz_c: { e: [330, 60, -300], a: [270, 0, -350], h: 12 }, staz_d: { e: [300, 1.7, -368], a: [230, 4, -352], h: 11 },
  staz_e: { e: [234, 2.6, -318], a: [235, 6.5, -338], h: 11 }, staz_f: { e: [225, 2.7, -352], a: [290, 3, -352], h: 11 }, staz_g: { e: [235, 2.6, -333.5], a: [238, 2.8, -344], h: 11 }, staz_h: { e: [508, 3.5, -341], a: [545, 5, -339], h: 14 }, staz_i: { e: [275, 26, -400], a: [285, 0, -355], h: 15 }, staz_j: { e: [420, 3, -350.5], a: [380, 4, -349], h: 15 }, staz_k: { e: [172, 1.7, -340], a: [215, 4, -350], h: 15 }, staz_l: { e: [290, 2.5, -360], a: [250, 3.5, -361], h: 11 }, staz_t: { e: [205, 4, -306], a: [231, 7, -338], h: 6.8 }, staz_n: { e: [196, 2, -310], a: [228, 6, -338], h: 22 },
  sera: { e: [-215, 1.7, -30], a: [-160, 8, -62], h: 20.7 }, notte: { e: [-110, 1.7, -35], a: [-190, 9, -58], h: 23 }, tetti: { e: [-480, 45, 120], a: [-380, 0, -20], h: 9 },
  torre2: { e: [-262, 36, 25], a: [-286, 24, -17], h: 11 }, torre3: { e: [-240, 26, -40], a: [-286, 25, -17], h: 10 },
  margine: { e: [-350, 45, -330], a: [-420, 5, -560], h: 11 }, margine2: { e: [560, 40, -330], a: [820, 5, -420], h: 11 },
  // strade alla quota di chi guida
  luini: { e: [120, 1.5, 68], a: [20, 2, 98], h: 10.5 }, luini2: { e: [-215, 1.5, 168], a: [-300, 2, 194], h: 15 }, balli: { e: [180, 1.5, -118], a: [140, 3, -180], h: 11 }, balli2: { e: [128, 1.6, -222], a: [175, 2, -120], h: 16 },
  viastazione: { e: [150, 1.5, -282], a: [172, 3, -365], h: 11 }, viastazione2: { e: [175, 1.5, -368], a: [240, 3, -418], h: 15 }, incrocio: { e: [112, 9, 62], a: [90, 0, 76], h: 11 }, incrocio2: { e: [30, 1.5, 104], a: [42, 0.5, 70], h: 11 }, piazzast: { e: [165, 1.6, -296], a: [235, 3, -312], h: 10.5 },
  cordolo: { e: [96, 1.1, 78], a: [104, 0, 72], h: 11 }, castelloroad: { e: [-350, 1.5, 198], a: [-440, 2, 232], h: 14 },
  nordnotte: { e: [220, 60, 90], a: [60, 40, -200], h: 22 }, viale2: { e: [178, 1.6, -122], a: [140, 3, -180], h: 22 },
  stazionenotte: { e: [184, 1.7, -318], a: [230, 5, -345], h: 22 },
  luini3: { e: [-509, 1.7, 277], a: [-548, 3, 286], h: 11 },
  parco: { e: [40, 1.7, -60], a: [70, 5, -110], h: 11 }, lungolago2: { e: [236, 1.7, -90], a: [246, 4, -20], h: 10 }, bosco: { e: [-345, 3, 235], a: [-376, 8, 190], h: 16 },
  palme: { e: [134, 1.8, -170], a: [124, 5.5, -184], h: 14 },
  duomo: { e: [-240, 1.7, 20], a: [-262, 6, -30], h: 14 }, lago: { e: [330, 25, 60], a: [200, 5, -250], h: 9 },
};
const [dir = 'shots', ...names] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().includes('GPU stall') && console.log(m.type(), m.text().slice(0, 600)));
page.on('pageerror', (e) => console.log('ERRORE', e.message));
await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`);
await page.waitForFunction(() => document.documentElement.dataset.pronto || document.querySelector('.error'), null, { timeout: 120000 });
if (await page.$('.error')) { console.log(await page.textContent('.error')); process.exit(1); }
await page.addStyleTag({ content: '#menu,#hud{display:none!important}' });
for (const n of names.length ? names : Object.keys(VIEWS)) {
  const info = await page.evaluate(async (v) => {
    const g = window.__gioco, V = g.THREE.Vector3;
    g.view.override = { eye: new V(v.e[0], g.height(v.e[0], v.e[2]) + v.e[1], v.e[2]), at: new V(v.a[0], g.height(v.a[0], v.a[2]) + v.a[1], v.a[2]) };
    g.hour = v.h;
    g.draw();
    while (g.terrain.pending) await new Promise((r) => setTimeout(r, 60));
    const t = performance.now();
    g.draw();
    return { ms: Math.round(performance.now() - t), calls: g.renderer.info.render.calls, tri: g.renderer.info.render.triangles };
  }, VIEWS[n]);
  await page.screenshot({ path: `${dir}/${n}.png` });
  console.log(n, JSON.stringify(info));
}
await browser.close();
await server.close();
process.exit(0);
