// Screenshot di verifica: node tools/shots.mjs <cartella> [nome...]
// un nome puo' anche essere una vista libera in LV95: nome=est,nord,alto:est,nord,alto[:ora]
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
  // luoghi rifatti nella 0.2.1
  cpt: { e: [-532, 1.7, 415], a: [-521, 5, 441], h: 11 }, cpt2: { e: [-560, 14, 415], a: [-521, 6, 455], h: 16 }, cpt3: { e: [-478, 3, 442], a: [-500, 9, 440], h: 10 }, cpt4: { e: [-526, 1.7, 429.5], a: [-521.7, 5, 441], h: 13 }, spai: { e: [-521.85, 4.75, 440.5], a: [-520.67, 4.5, 443.35], h: 11 }, spai2: { e: [-523.5, 4.9, 437], a: [-520.67, 4.4, 443.35], h: 14 }, spainotte: { e: [-521.85, 4.75, 440.5], a: [-520.67, 4.5, 443.35], h: 21.5 }, cpt6: { e: [-543, 1.7, 436], a: [-538, 9, 451], h: 13 }, cpt5: { e: [-570, 30, 520], a: [-525, 8, 470], h: 15 },
  palacinema: { e: [-303, 5, 192], a: [-283, 7, 145], h: 15 }, palacinema2: { e: [-296, 2, 170], a: [-283, 9, 145], h: 17 }, palacinema3: { e: [-318, 1.7, 141], a: [-290, 9, 128], h: 17 }, palacinema4: { e: [-247, 1.7, 163], a: [-262, 9, 140], h: 10 }, palacinema5: { e: [-291, 1.7, 157], a: [-283, 15, 144], h: 16 }, palanotte: { e: [-303, 5, 192], a: [-283, 7, 145], h: 22 },
  rotonda: { e: [-438, 14, 280], a: [-368, 2, 278], h: 15 }, rotonda2: { e: [-368, 1.7, 290], a: [-340, 4, 232], h: 14 }, rotonda3: { e: [-368, 75, 350], a: [-355, 0, 260], h: 13 }, rotonda4: { e: [-380, 1.7, 262], a: [-420, 4, 285], h: 10 },
  sotto: { e: [-348, 1.7, 178], a: [-326, 2, 192], h: 14 }, sotto2: { e: [-328, -1.4, 193], a: [-336, -2, 215], h: 14 }, sotto3: { e: [-345, -1.4, 224], a: [-335, -2, 200], h: 14 }, sotto4: { e: [-300, 1.7, 168], a: [-322, 2, 188], h: 14 }, scala: { e: [-306, 1.7, 180], a: [-318, 1, 188], h: 11 }, sotto5: { e: [-325, 1.7, 178], a: [-326.5, -0.5, 191], h: 14 }, sotto6: { e: [-347, -1.4, 210], a: [-333, -2, 206], h: 14 }, sottonotte: { e: [-328, -1.4, 193], a: [-336, -2, 215], h: 23 },
  // espansione: coordinate svizzere LV95 [est, nord, altezza sul terreno, o quota se supera 180]
  ...Object.fromEntries(Object.entries({
    v_giunta: [[2705700, 1114330, 30], [2706000, 1114420, 5], 11], v_minusio: [[2705950, 1114560, 60], [2706250, 1114780, 0], 10], v_rivapiana: [[2706420, 1114290, 12], [2706560, 1114400, 3], 16], v_tenero: [[2708850, 1115000, 60], [2709050, 1115230, 0], 11], v_gordola: [[2709900, 1115250, 40], [2710060, 1115480, 5], 11],
    v_diga: [[2708730, 1116850, 470], [2708810, 1117110, 400], 11], v_diga2: [[2708640, 1117060, 520], [2708830, 1117115, 460], 15], v_vogorno: [[2709450, 1119850, 40], [2709660, 1120030, 0], 11], v_corippo: [[2708360, 1121330, 90], [2708170, 1121450, 0], 11],
    v_lavertezzo: [[2708060, 1123900, 35], [2707930, 1124060, 0], 11], v_salti: [[2707766, 1124112, 541], [2707732, 1124136, 540], 12], v_salti2: [[2707697, 1124160, 542], [2707732, 1124136, 540], 15], v_brione: [[2704330, 1127960, 40], [2704180, 1128130, 0], 11], v_gerra: [[2705180, 1130520, 35], [2705030, 1130670, 0], 11], v_frasco: [[2705260, 1132600, 35], [2705140, 1132740, 0], 11], v_sonogno: [[2703900, 1133980, 35], [2703730, 1134110, 0], 11],
  }).map(([k, [e, a, h]]) => [k, { e: [e[0] - 2705000, e[2], 1114000 - e[1]], a: [a[0] - 2705000, a[2], 1114000 - a[1]], h, lv: true }])),
  duomo: { e: [-240, 1.7, 20], a: [-262, 6, -30], h: 14 }, lago: { e: [330, 25, 60], a: [200, 5, -250], h: 9 },
};
const free = (n) => { const [e, a, h = '11'] = n.split('=')[1].split(':'), p = (s) => { const [x, y, z] = s.split(',').map(Number); return [x - 2705000, z, 1114000 - y]; }; return { e: p(e), a: p(a), h: +h, lv: true }; };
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
    const g = window.__gioco, V = g.THREE.Vector3, up = ([x, y, z]) => new V(x, y > 180 && v.lv ? y - 193 : g.height(x, z) + y, z);
    await g.region.settle(new V(v.e[0], 0, v.e[2]));
    g.view.override = { eye: up(v.e), at: up(v.a) };
    g.hour = v.h;
    g.draw();
    while (g.terrain.pending) await new Promise((r) => setTimeout(r, 60));
    for (let i = 0; i < 60; i++) { g.region.update(new V(v.e[0], 0, v.e[2])); await new Promise((r) => setTimeout(r, 6)); } // la mappa delle luci arriva da un altro filo
    const t = performance.now();
    g.draw();
    return { ms: Math.round(performance.now() - t), calls: g.renderer.info.render.calls, tri: g.renderer.info.render.triangles };
  }, VIEWS[n] ?? free(n));
  await page.screenshot({ path: `${dir}/${n.split('=')[0]}.png` });
  console.log(n, JSON.stringify(info));
}
await browser.close();
await server.close();
process.exit(0);
