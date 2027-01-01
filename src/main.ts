import * as THREE from 'three';
import { json, release, setAnisotropy, type MapData, type PropsData, type WorldMeta } from './world/data';
import { makeDetail } from './world/detail';
import { Terrain } from './world/terrain';
import { awake, Sky } from './world/sky';
import { makeWater } from './world/water';
import { Buildings } from './world/buildings';
import { K, Trees } from './world/trees';
import { Props } from './world/props';
import { Streets } from './world/streets';
import { Station } from './world/station';
import { siteMaterials } from './world/site';
import { Rotonda } from './world/rotonda';
import { Palacinema } from './world/palacinema';
import { Cpt } from './world/cpt';
import { covered, taken } from './world/sites';
import { inside } from './world/railway';
import { lanterns } from './world/lanterns';
import { Region } from './world/region/region';
import { Physics, RAPIER } from './game/physics';
import { Input } from './game/input';
import { apart, Player } from './game/player';
import { BEAM, beam, Car } from './game/car';
import { Dials, garage, RIDE } from './game/carmodel';
import { CARS, type CarType } from './game/carspec';
import { Pace } from './game/pace';
import { Parked, type Spot } from './game/parked';
import { Figure } from './game/figure';
import { look } from './game/folk';
import { bustle, Sight } from './game/sight';
import { Traffic } from './game/traffic';
import { ahead, touch } from './game/bumps';
import { SpaiNpc } from './game/spai';
import { Bus, type Around } from './game/bus';
import { Crowd } from './game/crowd';
import { lanes, quiet, walkways } from './game/paths';
import { Fauna } from './game/fauna';
import { Riders } from './game/riders';
import { Standing } from './game/standing';
import { sit } from './game/gait';
import { Skids, Smoke } from './game/tyres';
import { Sound, tolls, type Ground } from './game/audio';
import { Atlas } from './ui/atlas';
import { Hud } from './ui/hud';
import { Menu, type Settings } from './ui/menu';
import { Dissolve, Tour, type View } from './ui/tour';
import { LandMap } from './ui/landmap';
import { distanceTo, Minimap } from './ui/minimap';

const QUALITY = {
  bassa: { range: { plots: 330, land: 1500, trees: 230, ground: 40, small: 130 }, ratio: 0.8, shadow: 1024, ground: 40, windows: 45, farWindows: 420, trees: [22, 110], parked: 130, people: 14, riders: 1, traffic: 5, animals: 0.4 },
  media: { range: { plots: 480, land: 2300, trees: 340, ground: 90, small: 220 }, ratio: 1.25, shadow: 2048, ground: 90, windows: 80, farWindows: 800, trees: [45, 190], parked: 220, people: 26, riders: 3, traffic: 8, animals: 0.75 },
  alta: { range: { plots: 680, land: 3400, trees: 480, ground: 180, small: 320 }, ratio: 2, shadow: 4096, ground: 180, windows: 140, farWindows: 2000, trees: [80, 320], parked: 360, people: 40, riders: 4, traffic: 10, animals: 1 },
} as const;

/** Partenza: Piazza Stazione, davanti alla facciata. */
const START = { x: 233, z: -314, yaw: 0, hour: 10.5 };

/** Distanza fissa della telecamera in terza persona dall'auto, in metri. */
const CAR_DISTANCE = 7;
/** Da quanto lontano si sale in auto. */
const REACH = 3.6;
/** Per quanti secondi un salto chiesto in aria vale ancora all'atterraggio. */
const BUFFER = 0.13;
/** Campanile piu' vicino al centro della zona: Santa Maria Assunta, la Chiesa Nuova. */
const TOWER = { x: -345, z: -16 };
const CROWDS = { assente: 0, poco: 0.5, normale: 1 } as const;

async function main() {
  const canvas = document.querySelector<HTMLCanvasElement>('#view')!, hud = new Hud(), menu = new Menu(), pace = new Pace(), veil = new Dissolve(canvas), tour = new Tour(), sound = new Sound();
  let q = QUALITY[menu.settings.quality], still = 0; // fotogrammi ancora da disegnare in pausa
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.8;
  setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1, 0.12, 30000);
  const resize = () => { renderer.setPixelRatio(Math.min(devicePixelRatio, q.ratio) * pace.scale); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); still = 3; };
  addEventListener('resize', resize);
  resize();

  let done = 0;
  const step = async <T>(p: Promise<T> | T, weight = 0.12) => { const r = await p; done += weight; menu.progress(done); await new Promise((f) => setTimeout(f)); return r; };
  const [meta, map, propsData, prints] = await step(Promise.all([json<WorldMeta>('world.json'), json<MapData>('map.json'), json<PropsData>('props.json'), json<[number, number][][]>('footprints.json')]));
  const detail = await step(makeDetail());
  const ph = await step(Physics.create());
  const terrain = new Terrain(meta, detail);
  await step(terrain.load());
  // luoghi modellati a mano: portano le proprie piante, quindi vengono prima degli alberi
  const paints = siteMaterials(detail), ground = { ph, detail, heights: terrain.heights, lids: terrain.lids };
  await Promise.all(["800 60px 'Bodoni Moda'", '600 60px Jost', '800 60px Jost'].map((k) => document.fonts.load(k))).catch(() => undefined); // le insegne si disegnano una volta sola
  const sites = [Rotonda, Palacinema, Cpt].map((S) => new S(ground, paints));
  const buildings = new Buildings(meta, detail, terrain.overviewTexture);
  const trees = new Trees(), props = new Props(ph, detail), streets = new Streets(meta, terrain.heights, detail, ph);
  // letture e decodifiche partono insieme: mentre una aspetta il disco, le altre lavorano
  const loads = [buildings.load(), trees.load((t) => (taken(t.x, t.z) ? null : Math.hypot(t.x + 368, t.z - 281) < 50 ? { ...t, kind: K.Plane } : t), sites.flatMap((s) => s.plants)), streets.load()] as const;
  for (const l of loads) l.catch(() => undefined); // l'errore arriva comunque all'attesa qui sotto
  await step(loads[0], 0.2);
  await step(loads[1]); await step(loads[2]);
  const extra = lanterns({
    roads: map.roads, lamps: propsData.props.lamp.map(([x, , z]) => [x, z]), prints, openings: buildings.windows.openings(), shops: buildings.windows.shops, floor: (x, z) => streets.floor(x, z),
    busy: (x, z) => taken(x, z) || covered(x, z) || trees.list.some((t) => Math.hypot(t.x - x, t.z - z) < 1.6) || propsData.stalls.some(([a, , b]) => Math.hypot(a - x, b - z) < 3) || Object.values(propsData.props).some((l) => l.some(([a, , b]) => Math.hypot(a - x, b - z) < 1.6)) || prints.some((p) => inside(p, x, z)),
  });
  propsData.props.lantern = extra.wall; propsData.props.lamp.push(...extra.pole.map(([x, y, z, a]): [number, number, number, number] => [x, y - streets.lift(x, z), z, a]));
  props.build(propsData, map, (x, z) => streets.lift(x, z));
  const station = await step(new Station(detail, ph), 0.04);
  props.lamps.push(...station.lamps, ...sites.flatMap((s) => s.lamps)); props.under.push(...sites.flatMap((s) => s.under));
  props.bake(meta, prints, buildings.windows.shops, trees.list, (x, z) => streets.floor(x, z));
  const places = new THREE.Group(); places.add(...sites.map((s) => s.group));
  const water = makeWater(map.lakeY, detail), { area: a, origin: o } = meta, W = a.eMin - o.e + 1, E = a.eMax - o.e - 1, N = -(a.nMax - o.n) + 1, S = -(a.nMin - o.n) - 1;
  const region = await step(Region.open({ ph, detail, heights: terrain.heights, streets, buildings, trees, props }, { x0: W - 1, x1: E + 1, z0: N - 1, z1: S + 1 }), 0.02);
  const sky = new Sky(renderer, scene, q.shadow);
  Object.entries({ terreno: terrain.group, strade: streets.group, edifici: buildings.group, territorio: region.group, alberi: trees.group, arredo: props.group, stazione: station.group, luoghi: places, lago: water.mesh }).forEach(([n, o]) => { o.name = n; });
  scene.add(terrain.group, streets.group, buildings.group, region.group, trees.group, props.group, station.group, places, water.mesh);

  terrain.heights.all().forEach((t) => ph.heightfield(t));
  terrain.lids.splice(0).forEach((p) => ph.mesh({ positions: p, indices: Uint32Array.from({ length: p.length / 3 }, (_, i) => i) }));
  buildings.solids.splice(0).forEach((s) => ph.mesh(s));
  for (const g of [streets.group, buildings.group, station.group, places]) release(g);
  canvas.addEventListener('webglcontextrestored', () => location.reload()); // le maglie liberate si possono solo ricaricare
  for (const t of trees.list) if (!t.soft) ph.cylinder(t.x, t.y - 0.5, t.z, t.kind === 4 || t.kind === 7 ? 0.3 : Math.min(0.5, Math.max(0.14, t.r * 0.05)), t.kind === 4 || t.kind === 7 ? t.h + 0.5 : 4);
  // oltre la citta' il mondo continua: Minusio, Tenero, Gordola e la Valle Verzasca si caricano attorno a chi gioca
  region.quality = q.range;
  await step(region.settle(new THREE.Vector3(START.x, 0, START.z)), 0.1);
  for (const m of region.mirrors()) sky.addToReflections(m);

  const height = (x: number, z: number) => streets.floor(x, z);
  /** Quota sotto i piedi di chi sta in (x, y, z): in galleria e' la strada, non il monte. */
  const floor = (p: { x: number; y: number; z: number }) => region.floor(p.x, p.y, p.z, height(p.x, p.z));
  const gaze = new THREE.Vector3(), rest = new THREE.Vector3();
  const slope = (x: number, z: number) => new THREE.Vector3(height(x - 1, z) - height(x + 1, z), 2, height(x, z - 1) - height(x, z + 1)).normalize();
  const [hero] = await step(Promise.all([look('eroe'), garage()]), 0.04), player = new Player(ph, hero);
  scene.add(player.model.g);
  // una berlina, una supercar e un SUV pronti accanto alla partenza; le altre stanno negli stalli e nei parcheggi OSM
  const spots: [number, number, number, CarType][] = [[191, -307, 0.35 + Math.PI, 'berlina'], [209.8, -307.2, 1.85, 'supercar'], [219.4, -313.2, 1.85, 'suv']];
  const cars = spots.map(([x, z, yaw, type]) => { const c = new Car(ph, x, height(x, z), z, yaw, slope(x, z), 0, type); scene.add(c.group); return c; });
  const lots = propsData.cars.filter(([x, , z]) => !taken(x, z) && propsData.stalls.every(([a, , b]) => Math.hypot(a - x, b - z) > 14));
  const parked = new Parked(ph, propsData.stalls, lots, height, slope, spots);
  await parked.show();
  region.onChange = (p, on) => (on ? parked.add(p.key, p.stalls, p.lots) : parked.remove(p.key));
  for (const p of region.ready) region.onChange(p, true);
  parked.group.name = 'sosta'; scene.add(parked.group);
  const standing = new Standing(ph, height, slope); standing.bikes(parked.empty()); await standing.show();
  // persone: la rete pedonale viene dalla mappa, gli aspetti si caricano mentre si gioca gia'
  const closed = (x: number, z: number) => taken(x, z) || covered(x, z) || x < W + 6 || x > E - 6 || z < N + 6 || z > S - 6;
  const walks = walkways(map.roads, propsData.signs.pedoni, (x, z) => streets.lift(x, z) > 0.03), crowd = new Crowd(ph, walks, propsData.props.bench.map(([x, y, z, yaw]) => ({ x, y, z, yaw: yaw + Math.PI })), height, (x, z) => x > W && x < E && z > N && z < S && closed(x, z), (x, z) => region.firm(x, z)), sight = new Sight(ph), riders = new Riders(ph, lanes(map.roads), height, closed, sight), traffic = new Traffic(ph, map.roads, height, closed, sight);
  const framed = (x: number, y: number, z: number, r: number) => sight.framed(x, y, z, r);
  const fauna = new Fauna(ph, crowd, walks, quiet(walks, map.roads), map.lake, map.lakeY, height, closed);
  fauna.group.name = 'animali'; standing.group.name = 'mezzi'; crowd.group.name = 'passanti'; riders.group.name = 'ciclisti'; traffic.group.name = 'traffico'; scene.add(traffic.group, standing.group, crowd.group, riders.group, fauna.group);
  const bus = new Bus(ph, (x, z) => height(Math.max(W, Math.min(E, x)), Math.max(N, Math.min(S, z)))), alive = bus.load().then(() => crowd.load()).then(() => fauna.load()).then(() => riders.load(['turista', 'ragazza', 'studente', 'sportiva'])).then(() => traffic.load(['signore', 'donna', 'impiegato', 'manager', 'operaio'])); alive.catch((e) => console.error(e));
  const spai = new SpaiNpc(ph, height); scene.add(spai.group); spai.load().catch((e) => console.error(e)); spai.onThud = (v, x, z) => sound.thud(v, Math.hypot(x - focus.x, z - focus.z)); crowd.posts = traffic.posts = spai.posts;
  scene.add(bus.group); traffic.bus = { mover: bus, sweep: () => bus.sweep() };
  bus.onAir = (k) => sound.air(k, Math.hypot(bus.position.x - focus.x, bus.position.z - focus.z)); bus.onHorn = () => { sound.beep(Math.hypot(bus.position.x - focus.x, bus.position.z - focus.z)); honk = 0.6; };
  const dials = new Dials(), driver = new Figure(hero), skids = new Skids((x, y, z) => ph.surface(x, y, z)), smoke = new Smoke();
  driver.g.visible = false;
  scene.add(skids.mesh, smoke.points);
  const headlight = new THREE.SpotLight(0xfff0d0, 0, 70, 0.52, 0.55, 1.3);
  scene.add(headlight, headlight.target);
  player.place(START.x, height(START.x, START.z) + 0.1, START.z, START.yaw);
  ph.world.step(); traffic.survey(bus.routes.flatMap((r) => r.poses));

  const land = await step(LandMap.open(region.places), 0.02), minimap = new Minimap(meta, map, propsData, prints, land), atlas = new Atlas(hud.big, minimap), input = new Input(canvas);
  void region.walkways(land.open, land.centres()).then((n) => crowd.extend(n)).catch((e) => console.error(e));
  region.surroundings = { homes: (x, z) => land.homesAt(x, z), lamps: props.lamps, shops: buildings.windows.shops };
  let playing = false, opening = true, pausedAt = 0, showMap = false, first = false, pitch = 0.12, car: Car | null = null, hour = START.hour, acc = 0, last = performance.now(), camDist = 4, elapsed = 0, streetTimer = 0, street = '', edge = 0, shore = 100, river = 0, heading: number | null = null, reach = 180, pivot: number | null = null, gap = BEAM, leap = 0, skip = 0, lens = 62, soil: Ground = 'pietra', green = 0, settled = 1, chime = Math.floor(START.hour), count = 0, span = 0;
  const viewed = new THREE.Vector3(START.x, 0, START.z), town = [terrain.group, station.group, places];
  const focus = new THREE.Vector3(), eye = new THREE.Vector3(), dir = new THREE.Vector3(), at = new THREE.Vector3(), view = { override: null as null | View };

  let honk = 0; let horn: { x: number; z: number; yaw: number } | null = null, fresh = true;
  traffic.onHorn = (x, z) => sound.beep(Math.hypot(x - focus.x, z - focus.z)); fauna.onFlush = (x, z) => sound.wings(Math.hypot(x - focus.x, z - focus.z));
  /** Nei laghi non si nuota e le auto affondano: dopo poco si torna all'ultimo punto asciutto. */
  const dry = { x: START.x, y: 0, z: START.z, yaw: START.yaw, wet: 0, wait: 0 };
  const swim = (dt: number) => {
    const p = car ? car.position : player.pos;
    if (p.y < map.lakeY - 1 && region.tubes.floor(p.x, p.y, p.z) === null || region.drowned(p.x, p.y + 1, p.z)) {
      if ((dry.wet += dt) < 1.4) return;
      dry.wet = 0; dissolve(0.7); hud.note(car ? 'L’auto torna a riva' : 'Torni a riva');
      if (car) car.upright(dry.x, dry.y, dry.z, dry.yaw); else player.place(dry.x, dry.y + 0.1, dry.z);
      return;
    }
    dry.wet = 0; dry.wait -= dt;
    if (dry.wait > 0 || (car ? Math.abs(car.speed) < 1 && dry.y !== 0 : !player.grounded)) return;
    const y = floor(p); if (Math.abs(p.y - y) > 2.5 || [[5, 0], [-5, 0], [0, 5], [0, -5]].some(([a, b]) => { const h = height(p.x + a, p.z + b); return h < map.lakeY + 0.3 || region.drowned(p.x + a, h, p.z + b); })) return;
    Object.assign(dry, { x: p.x, y, z: p.z, yaw: car ? car.yaw : player.yaw, wait: 0.5 });
  };
  /** Che cosa si calpesta, dalle vie della mappa, e quanto verde c'e' attorno. */
  const footing = (x: number, z: number): { ground: Ground; green: number } => {
    let kind = '', best = Infinity; for (const r of minimap.near(x, z)) if (!r.u) { const d = distanceTo(r.p, x, z) - r.w / 2; if (d < best) { best = d; kind = r.k; } }
    const lush = Math.min(1, [...trees.around(x, z, 25)].length / 12);
    if (map.decks.some((d) => inside(d.o, x, z))) return { ground: 'legno', green: lush };
    if (covered(x, z) || taken(x, z) || best < 2.2) return { ground: ['path', 'track'].includes(kind) ? 'ghiaia' : ['pedestrian', 'living_street', 'steps'].includes(kind) || covered(x, z) || taken(x, z) ? 'pietra' : 'asfalto', green: lush };
    return { ground: lush > 0.25 && ![...prints, ...land.homesAt(x, z)].some((p) => distanceTo(p, x, z) < 3) ? 'erba' : 'pietra', green: lush };
  };
  const apply = (s: Settings) => {
    if (q !== QUALITY[s.quality]) pace.reset();
    q = QUALITY[s.quality]; input.sensitivity = s.sensitivity; sound.setVolume(s.volume, s.ambience); input.inverted = s.invert; hud.frames(s.fps ? '–' : null); tour.calm = s.calm;
    sky.setShadow(q.shadow); resize(); region.quality = q.range; trees.update(focus, q.trees[0], q.trees[1], true);
  };
  const pending = () => terrain.pending || region.pending(viewed.x, viewed.z);
  const dissolve = (seconds: number) => { draw(0); veil.start(pending, menu.settings.calm ? 0.01 : seconds); };
  const capture = async () => {
    // dopo Esc il browser rifiuta il mouse per circa un secondo: si riprova una volta, poi basta un clic
    if (await input.lock() !== false) return;
    await new Promise((f) => setTimeout(f, 1300));
    if (playing && !showMap && !document.pointerLockElement && await input.lock() === false && playing) hud.note('Fai clic per guidare la visuale col mouse');
  };
  /** Con la mappa aperta il mouse e' libero: altrimenti Esc lo libererebbe e il browser non passerebbe il tasto al gioco. */
  const openMap = (on: boolean) => { showMap = on; hud.map(on, input.padActive); if (on) { atlas.open(); input.unlock(); } else void capture(); };
  const setPlaying = (on: boolean) => {
    if (on && opening) { dissolve(0.4); view.override = null; opening = false; }
    playing = on; input.enabled = on; hud.show(on); sound.menu(!on); canvas.classList.toggle('sfocato', !on);
    if (on) { menu.close(); sound.start(); void capture(); return; }
    input.unlock(); showMap = false; hud.map(false); pausedAt = performance.now(); still = 1;
    menu.pause(hour, minimap.street(focus.x, focus.z));
  };
  /** Torna all'apertura: la prossima partita ricomincia dalla stazione. */
  const goHome = () => {
    dissolve(0.4);
    car = null; dials.mount(null); driver.g.visible = false; skids.clear(); first = false; pitch = 0.12; hour = chime = START.hour; skip = 0; traffic.clear(); opening = true; canvas.classList.remove('sfocato');
    driver.g.removeFromParent(); dials.mesh.removeFromParent();
    cars.splice(spots.length).forEach((c) => c.remove()); parked.fill(); cars.forEach((c) => c.model.mend()); spai.reset(); bus.reset();
    cars.forEach((c, i) => { const [x, z, yaw] = spots[i]; if (c.active || Math.hypot(c.position.x - x, c.position.z - z) > 0.5) { c.start(); c.upright(x, height(x, z), z, yaw); } });
    player.setActive(true); player.place(START.x, height(START.x, START.z) + 0.1, START.z, START.yaw); trees.reveal(null);
    tour.restart(); view.override = tour.frame(0); menu.home(hour);
  };
  menu.onPlay = () => setPlaying(true);
  menu.onHome = goHome;
  menu.onChange = (s) => { apply(s); still = 3; };
  menu.onHour = (h) => { hour = h; skip = 0; chime = Math.floor(h); if (opening) tour.hour = h; still = 3; };
  menu.onSound = (k) => sound.ui(k);
  canvas.addEventListener('click', () => { if (playing) input.lock(); });
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && !input.freed() && playing && !navigator.webdriver) setPlaying(false); });

  /** Un'auto in sosta diventa un'auto vera, al suo posto. */
  const awaken = (s: Spot) => {
    parked.take(s);
    const c = new Car(ph, s.x, s.y, s.z, s.yaw, slope(s.x, s.z), CARS[s.type].colors.indexOf(s.color) + CARS[s.type].colors.length * cars.length, s.type);
    scene.add(c.group); cars.push(c); return c;
  };
  const enter = () => {
    let near = cars.map((c) => [c.position.distanceTo(player.pos), c] as const).sort((x, y) => x[0] - y[0])[0];
    if (!near || near[0] > REACH) {
      // un'auto in sosta diventa vera quando ci si sale
      const s = parked.near(player.pos, REACH);
      if (!s) return;
      near = [0, awaken(s)];
    }
    car = near[1]; heading = null; dials.mount(car.model); if (first) { player.yaw = car.yaw; pitch = car.spec.gaze; } car.start(); car.model.driver.add(driver.g); driver.g.scale.setScalar(car.spec.half.x < 0.7 ? 0.88 : 1); player.setActive(false); sound.door();
  };
  const leave = () => {
    if (!car) return;
    if (Math.abs(car.speed) > 3) { hud.note('Fermati prima di scendere'); return; }
    const p = car.position, yw = car.yaw;
    for (const [side, back] of [[-1.55, 0], [1.55, 0], [-1.55, 1.8], [1.55, 1.8], [0, 3], [0, -3]]) {
      const x = p.x + Math.cos(yw) * side + Math.sin(yw) * back, z = p.z - Math.sin(yw) * side + Math.cos(yw) * back;
      const down = ph.ray({ x, y: p.y + 1.2, z }, { x: 0, y: -1, z: 0 }, 4, car.body);
      if (down === null) continue;
      const y = p.y + 1.2 - down;
      const l = Math.hypot(x - p.x, z - p.z), open = ph.ray({ x: p.x, y: p.y + 0.3, z: p.z }, { x: (x - p.x) / l, y: 0, z: (z - p.z) / l }, l, car.body) === null;
      if (!open || !ph.free(x, y + 0.08, z)) continue;
      player.setActive(true); player.place(x, y + 0.05, z); car = null; dials.mount(null); driver.g.visible = false; sound.door(); return;
    }
    hud.note('Non c’è spazio per scendere qui');
  };

  /** Auto in sosta e del traffico restano leggere finche' qualcuno non sta per urtarle: allora prendono peso, gomme e sospensioni. */
  const wake = () => {
    for (const c of [...cars, ...traffic.wrecks]) {
      if (!c.active) continue; const v = c.body.linvel(), s = Math.hypot(v.x, v.z); if (s < 0.5) continue;
      const next = ahead(c, v.x, v.z, Physics.STEP * 3);
      for (const o of [...cars, ...traffic.wrecks]) if (o !== c && !o.active && Math.abs(o.position.y - c.position.y) < 2 && touch(next, ahead(o, 0, 0, 0), 0.1)) o.start();
      for (const u of traffic.units) if (u.live && !u.car && Math.abs(u.position.y + RIDE - c.position.y) < 2 && touch(next, ahead(u, -Math.sin(u.yaw) * u.speed, -Math.cos(u.yaw) * u.speed, Physics.STEP * 3), 0.1)) traffic.loosen(u);
      if (s > 1.2) { const k = parked.touched(next, 0.1); if (k && Math.abs(k.y + RIDE - c.position.y) < 1.5) { const n = awaken(k); n.start(); } }
    }
  };
  /** Troppe auto urtate in giro: le piu' lontane tornano fra quelle in sosta, dove sono finite. */
  const settle = () => {
    if (cars.length - spots.length <= 10) return; let far = 110, at = -1;
    cars.forEach((c, i) => { if (i < spots.length || c === car || c.active) return; const d = Math.hypot(c.position.x - focus.x, c.position.z - focus.z); if (d > far && !sight.sees(c.position.x, c.position.y + 0.5, c.position.z, 2.5)) { far = d; at = i; } });
    if (at >= 0) { const [c] = cars.splice(at, 1), p = c.position; if (!bus.crosses(p.x, p.z, 3)) parked.put(c.type, c.tint, p.x, p.z, c.yaw); c.remove(); }
  };
  const moving = () => [...[...cars, ...traffic.wrecks].filter((c) => c.active).map((c) => { const v = c.body.linvel(); return { mover: c, vx: v.x, vz: v.z }; }), ...traffic.units.filter((u) => u.live && !u.car).map((u) => ({ mover: u, vx: -Math.sin(u.yaw) * u.speed, vz: -Math.cos(u.yaw) * u.speed })), { mover: bus, vx: -Math.sin(bus.yaw) * bus.speed, vz: -Math.cos(bus.yaw) * bus.speed }];
  /** Tutto cio' per cui l'autobus frena: veicoli con il loro ingombro, persone, bici. */
  const around = (): Around => ({
    cars: [...cars.map((c) => { const v = c.active ? c.body.linvel() : { x: 0, z: 0 }; return { print: ahead(c, 0, 0, 0), vx: v.x, vz: v.z }; }), ...traffic.live.map((u) => ({ print: ahead(u, 0, 0, 0), vx: -Math.sin(u.yaw) * u.speed, vz: -Math.cos(u.yaw) * u.speed, clear: () => traffic.yield(u) }))],
    people: [...(car ? [] : [{ x: player.pos.x, z: player.pos.z, r: 0.3 }]), ...crowd.walkers.filter((w) => !w.seat).map((w) => ({ x: w.pos.x, z: w.pos.z, r: 0.25 })), ...spai.posts.map((p) => ({ x: p.pos.x, z: p.pos.z, r: 0.35 })), ...riders.bikes.filter((b) => b.live).map((b) => ({ x: b.pos.x, z: b.pos.z, r: 0.6 }))],
  });
  const spotted = (x: number, y: number, z: number) => Math.hypot(x - eye.x, z - eye.z) < 330 && sight.sees(x, y, z, 6, 330);

  const update = (dt: number) => {
    let act = input.read(dt);
    if (playing && act.pause) { if (showMap) openMap(false); else setPlaying(false); return; }
    if (!playing) {
      const m = input.menu;
      if (Object.values(m).some(Boolean)) menu.device(true);
      // Esc, P, Start e B tornano indietro di un livello; il primo Esc, che libera il mouse, non deve anche riprendere
      if (act.pause || m.back) { if (!menu.back() && !opening && performance.now() - pausedAt > 250) setPlaying(true); } else menu.move(m);
      if (opening && !playing) view.override = tour.frame(dt, veil.busy);
      return;
    }
    if (act.map) openMap(!showMap);
    if (showMap) {
      // con la mappa aperta i comandi muovono la mappa: chi cammina si ferma, l'auto frena
      atlas.move(dt, act.x, act.y, act.zoom); if (act.jump) atlas.centre(focus.x, focus.z);
      act = { ...act, x: 0, y: 0, gas: 0, brake: 0, handbrake: true, run: false, jump: false, use: false, view: false, reset: false, horn: false, lookX: 0, lookY: 0 };
    }
    if (act.view) { first = !first; if (first && car) { player.yaw = car.yaw; pitch = car.spec.gaze; } }
    // un'ora in un secondo: la luce scorre invece di scattare
    if (act.time) skip += 1;
    if (skip > 0) { const h = menu.settings.calm ? skip : Math.min(skip, dt * Math.max(1, skip)); hour = (hour + h) % 24; skip -= h; if (skip < 1e-6) skip = 0; chime = Math.floor(hour); }
    if (act.use) { if (car) leave(); else enter(); }
    if (act.reset && car) {
      // marciapiedi e ponti stanno sopra il terreno: conta la superficie sotto l'auto
      const p = car.position, drop = ph.ray({ x: p.x, y: p.y + 0.6, z: p.z }, { x: 0, y: -1, z: 0 }, 4, car.body);
      const under = drop === null ? p.y - 1 : p.y + 0.6 - drop, up = floor(p);
      car.upright(p.x, drop !== null && covered(p.x, p.z) && under < up - 2 ? under : Math.max(up, under), p.z, car.yaw);
    }
    if (menu.settings.dayMinutes) hour = (hour + (dt * 24) / (menu.settings.dayMinutes * 60)) % 24;
    pitch = Math.max(-1.2, Math.min(1.35, pitch + act.lookY));
    // direzione nel mondo, a piedi e in auto: la cambiano solo mouse e levetta destra, mai il movimento dell'auto
    player.yaw -= act.lookX;
    acc = Math.min(acc + dt, 0.1);
    if (act.jump) leap = BUFFER; if (car) leap = 0;
    while (acc >= Physics.STEP) {
      acc -= Physics.STEP;
      wake(); for (const c of cars) if (c.active) c.step(c === car ? act : null, Physics.STEP);
      for (const c of traffic.wrecks) if (c.active) c.step(traffic.helm(c, Physics.STEP), Physics.STEP);
      bus.step(Physics.STEP, around, spotted); spai.sense(moving(), Physics.STEP);
      if (!car) { const jump = leap > 0 && player.grounded; player.step({ ...act, jump }, Physics.STEP); leap = jump ? 0 : leap - Physics.STEP; if (player.landed) sound.land(player.landed, soil); else if (player.stepped) sound.step(act.run, soil); }
      ph.world.step();
      spai.step(Physics.STEP, (x, z, own) => ph.free(x, height(x, z) + 0.05, z, undefined, own) && !moving().some(({ mover: m, vx, vz }) => Math.hypot(vx, vz) > 1 && Math.hypot(m.position.x - x, m.position.z - z) < 9));
      for (const c of [...cars, ...traffic.wrecks]) if (c.active) { c.feel(Physics.STEP); c.sync(); if (c.impact > 0.8 && touch(ahead(c, 0, 0, 0), ahead(bus, 0, 0, 0), 0.35)) bus.struck(c.impact, Math.sign((c.position.x - bus.position.x) * Math.cos(bus.yaw) - (c.position.z - bus.position.z) * Math.sin(bus.yaw)) || 1); if (c.impact > 0) sound.crash(c.impact, c === car ? 0 : Math.hypot(c.position.x - focus.x, c.position.z - focus.z)); for (const t of c.traces) { skids.track(t); smoke.emit(t, Physics.STEP); } }
      if (car && car.position.y < floor(car.position) - 6) car.upright(car.position.x, floor(car.position), car.position.z, car.yaw);
      if (!car && player.pos.y < floor(player.pos) - 6) player.place(player.pos.x, floor(player.pos) + 0.2, player.pos.z);
      swim(Physics.STEP);
    }
    // la minimappa si allarga con la velocita', per vedere in tempo il prossimo incrocio
    reach += ((car ? 190 + Math.min(150, Math.abs(car.speed) * 6) : 150) - reach) * (1 - Math.exp(-dt * 1.2));
    const alpha = acc / Physics.STEP, night = sky.night;
    for (const c of cars) if (c.active) c.render(alpha, c === car && night > 0.25, c === car && act.brake > 0 && c.speed > 0.3, c === car);
    for (const c of traffic.wrecks) if (c.active) c.render(alpha, night > 0.15, true, true);
    spai.render(alpha, eye); bus.render(alpha, eye, night);
    if (car) { driver.g.visible = !first; if (!first) sit(driver, car.steer, car.spec.cabin.y < 0.2 ? 1 : car.spec.seat[1] < 0.4 ? 0.35 : 0, car.spec.floor - car.spec.seat[1]); }
    smoke.update(dt, renderer.domElement.height, 1 - night * 0.8);
    if (car) focus.copy(car.group.position); else player.render(alpha, focus);

    // dentro l'abitacolo la testa gira con l'auto: si guarda sempre dal parabrezza, il mouse sposta lo sguardo
    if (car) {
      const f = dir.set(0, 0, -1).applyQuaternion(car.group.quaternion), now = Math.atan2(-f.x, -f.z);
      if (first && heading !== null) player.yaw += Math.atan2(Math.sin(now - heading), Math.cos(now - heading));
      heading = now;
      if (first) dials.update(Math.round(Math.abs(car.speed) * 3.6), car.gear, car.revs);
    }
    const yw = player.yaw, head = car ? 1.05 : 1.62, calm = menu.settings.calm;
    lens += (menu.settings.fov + (car && !calm ? 7 * Math.min(1, Math.max(0, Math.abs(car.speed) - 8) / 30) : 0) - lens) * (1 - Math.exp(-dt * 4));
    dir.set(-Math.sin(yw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yw) * Math.cos(pitch));
    at.copy(focus); at.y += head;
    if (!car) {
      // gradini e cordoli alzano il corpo di scatto: la testa li segue con dolcezza, in volo resta incollata
      pivot = pivot === null || Math.abs(pivot - at.y) > 0.7 ? at.y : pivot + (at.y - pivot) * (1 - Math.exp(-dt * (player.grounded ? 13 : 40))); at.y = pivot;
    } else if (first) pivot = null;
    if (first) {
      if (car) eye.set(...car.spec.eye).setY(car.spec.eye[1] - RIDE).applyQuaternion(car.group.quaternion).add(car.group.position); else { eye.copy(at); if (!calm) { const [up, side] = player.sway(); eye.y += up; eye.x += Math.cos(yw) * side; eye.z -= Math.sin(yw) * side; } }
      if (car) { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(car.group.quaternion); dir.y += f.y * 0.8; dir.normalize(); } // in salita lo sguardo sale con l'auto
      at.copy(eye).add(dir);
    } else {
      const want = car ? CAR_DISTANCE : 3.6;
      if (car) {
        // il punto inquadrato segue la quota dell'auto con dolcezza: sospensioni e cordoli non fanno tremare l'immagine
        const y = at.y + 0.25;
        pivot = pivot === null || Math.abs(pivot - y) > 0.5 ? y : pivot + (y - pivot) * (1 - Math.exp(-dt * 11)); at.y = pivot;
      } else {
        // sopra la spalla, ma solo quanto lo spazio di fianco permette: a ridosso di un muro il punto finirebbe al di la'
        const side = new THREE.Vector3(Math.cos(yw), 0, -Math.sin(yw)); at.addScaledVector(side, ph.clearance(at, side, 0.38, player.body));
      }
      const back = dir.clone().negate();
      let room = ph.clearance(at, back, want, car ? car.body : player.body);
      if (car) { if (back.y < 0) room = Math.min(room, (at.y - map.lakeY - 0.35) / -back.y); } // mai sotto il pelo dell'acqua
      else { const hit = ph.ray(at, back, want + 0.3, player.body); if (hit !== null) room = Math.min(room, hit - 0.25); } // a piedi fermano la vista anche tronchi e pali
      const free = Math.max(0.02, Math.min(want, room)); // quasi zero, non zero: serve una direzione in cui guardare
      camDist = free < camDist ? free : camDist + (free - camDist) * (1 - Math.exp(-dt * 5));
      eye.copy(at).addScaledVector(back, camDist);
    }
    (car ? driver : player.model).detail(eye.distanceTo(focus) - (car ? 0 : 0.8));
    trees.reveal(car ? eye : null, first ? eye : at);
    // con le spalle al muro la telecamera arriva addosso al personaggio: meglio non disegnarlo che mostrarne l'interno
    player.model.g.visible = !car && !first && apart(eye, focus) > 0.55;
    if (car) {
      headlight.position.set(0, 0.35, -2.1).applyQuaternion(car.group.quaternion).add(car.group.position);
      if (night > 0) {
        // davanti a un muro vicino il fascio si allarga e si attenua: altrimenti lascia un disco bianco che sembra sospeso sopra l'auto
        const body = car.body, turn = car.group.quaternion, near = Math.min(...[-0.35, 0, 0.35].map((a) => ph.clearance(headlight.position, new THREE.Vector3(Math.sin(a), 0, -Math.cos(a)).applyQuaternion(turn), BEAM, body)));
        gap += (near - gap) * (1 - Math.exp(-dt * 10)); const b = beam(gap); headlight.intensity = 260 * night * b.power; headlight.angle = b.angle;
      } else headlight.intensity = 0;
      headlight.target.position.set(0, -0.6, -14).applyQuaternion(car.group.quaternion).add(car.group.position);
    } else headlight.intensity = 0;

    streetTimer -= dt; edge -= dt; settle();
    if (streetTimer < 0) { streetTimer = 0.4; ({ ground: soil, green } = footing(focus.x, focus.z)); street = minimap.street(focus.x, focus.z); settled = focus.x > W && focus.x < E && focus.z > N && focus.z < S ? 1 : Math.min(0.55, land.lived(focus.x, focus.z) / 500); river = region.rush(focus.x, focus.z); shore = Math.min(land.shore(focus.x, focus.z), ...map.lake.map((l) => distanceTo(l, focus.x, focus.z))); }
    if (edge < 0) { edge = 0.5; if ([[12, 0], [-12, 0], [0, 12], [0, -12]].some(([dx, dz]) => !region.allowed(focus.x + dx, focus.z + dz))) { hud.note('Qui finisce il territorio esplorabile'); edge = 6; } }
    hud.text('street', street); hud.text('clock', `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`);
    const close = !car && (cars.some((c) => c.position.distanceTo(player.pos) < REACH) || !!parked.near(player.pos, REACH));
    hud.text('hint', close ? (input.padActive ? 'Y: sali in auto' : 'E: sali in auto') : ''); hud.dash(car && { kmh: car.speed * 3.6, max: Math.ceil(car.spec.vmax * 3.6 / 20) * 20, revs: car.revs, gear: car.gear });
    const near = crowd.walkers.reduce((n, w) => n + 1 / (1 + ((w.pos.x - focus.x) ** 2 + (w.pos.z - focus.z) ** 2) / 90), 0);
    sound.update(dt, { car: car ? { speed: car.speed, throttle: car.throttle, slip: car.skid, revs: car.revs, shifting: car.box.shifting, voice: car.spec.voice, cabin: first } : null, horn: act.horn, shore, night, river, up: eye.y - map.lakeY, people: Math.min(1, near / 5), green, passing: traffic.passing(eye, rest.set(Math.cos(yw), 0, -Math.sin(yw))), bus: { d: bus.position.distanceTo(eye), v: bus.speed, load: bus.effort, side: ((bus.position.x - eye.x) * Math.cos(yw) - (bus.position.z - eye.z) * Math.sin(yw)) / Math.max(1, bus.position.distanceTo(eye)) } });
    rest.set(0, 0, 0); horn = act.horn && car ? { x: car.position.x, z: car.position.z, yaw: car.yaw } : null;
    if (Math.floor(hour) !== chime) { chime = Math.floor(hour); if (chime > 6 && chime < 23) sound.bells(tolls(chime), Math.hypot(focus.x - TOWER.x, focus.z - TOWER.z)); }
  };

  const draw = (dt: number) => {
    elapsed += dt;
    if (view.override) { eye.copy(view.override.eye); at.copy(view.override.at); }
    camera.position.copy(eye); camera.lookAt(at);
    const c = view.override ? view.override.eye : focus;
    region.update(viewed.copy(c), veil.busy); region.time.value = elapsed; region.night(sky.night > 0.03); for (const g of town) g.visible = region.inTown;
    const fov = view.override ? view.override.fov ?? 62 : lens;
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    sky.update(view.override?.hour ?? hour, view.override ? view.override.at : focus, view.override ? rest : camera.getWorldDirection(gaze), elapsed);
    terrain.update(c.x, c.z, q.ground); streets.update(c.x, c.z, q.ground); trees.update(c, q.trees[0], q.trees[1]); trees.wind.value = elapsed; parked.update(c.x, c.z, q.parked); standing.update(c.x, c.z, q.parked);
    sight.aim(camera); if (!playing) { spai.render(1, eye); bus.render(1, eye, sky.night); } spai.tidy((x, y, z) => sight.sees(x, y, z, 1)); parked.view(framed); standing.view(framed); const now = view.override?.hour ?? hour, busy = bustle(now), seen = { x: c.x, z: c.z, camera, player: view.override && opening ? null : player, cars, horn: horn ?? (honk > 0 ? { x: bus.position.x, z: bus.position.z, yaw: bus.yaw } : null) }, all = { ...seen, cars: [...cars, bus, ...traffic.units.filter((u) => u.live)] };
    honk -= dt; crowd.limit = Math.ceil(q.people * busy * settled); riders.limit = Math.round(q.riders * Math.min(1, busy * 1.3)); crowd.update(dt, all); riders.update(dt, all);
    traffic.limit = Math.round(q.traffic * CROWDS[menu.settings.traffic] * (0.15 + 0.85 * busy)); traffic.update(dt, seen, crowd.walkers, riders.bikes, sky.night, fresh); fresh = false; fauna.limit = q.animals; fauna.update(dt, all);
    buildings.windows.night.value = sky.night; buildings.windows.awake.value = awake(now); buildings.windows.hands.value.set((now % 12) / 12, now % 1).multiplyScalar(Math.PI * 2); buildings.windows.update(c.x, c.z, q.windows, q.farWindows);
    props.update(c, sky.night); props.cull(c.x, c.z, q.parked); station.update(view.override?.hour ?? hour, sky.night); water.time.value = elapsed; station.cull(c); for (const s of sites) s.update(c, sky.night); buildings.cull(c.x, c.z);
    renderer.render(scene, camera);
    const y = car ? car.yaw : player.yaw, dots = cars.filter((k) => k !== car).map((k) => ({ x: k.position.x, z: k.position.z }));
    if (playing) minimap.draw(hud.mini, focus.x, focus.z, y, reach, dots, player.yaw, bus.position);
    if (showMap) atlas.draw(dt, { x: focus.x, z: focus.z, yaw: y }, dots, bus.position);
  };

  view.override = tour.frame(0);
  apply(menu.settings);
  menu.progress(1); menu.ready(hour);
  // nel browser l'audio parte solo dopo un gesto; in Electron subito
  if (navigator.userAgent.includes('Electron')) sound.start(); else for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => sound.start(), { once: true });

  const auto = !new URLSearchParams(location.search).has('manuale');
  const loop = (now: number) => { const real = (now - last) / 1000, dt = Math.min(0.1, real); last = now; update(dt);
    if (menu.settings.fps) { count++; span += real; if (span > 0.5) { hud.frames(`${Math.round(count / span)} fps`); count = span = 0; } }
    if (playing && pace.frame(real)) resize();
    // in pausa la scena e' ferma: si ridisegna solo se cambia qualcosa
    if (playing || opening || still > 0 || pending()) { if (pending()) still = 2; else still--; draw(playing || opening ? dt : 0); }
    if (opening && tour.due && !veil.busy) { veil.start(pending, menu.settings.calm ? 0.01 : 1.8); tour.next(); }
    if (auto) requestAnimationFrame(loop); };
  if (auto) requestAnimationFrame(loop);

  // appiglio per i test automatici e gli screenshot di verifica
  Object.assign(window, { __gioco: {
    THREE, RAPIER, renderer, scene, camera, traffic, atlas, sound, player, cars, parked, standing, crowd, spai, bus, riders, fauna, alive, ph, input, trees, height, terrain, region, streets, buildings, view, tour, menu, eye: () => eye.clone(),
    skids, get car() { return car; }, get playing() { return playing; }, get hour() { return hour; }, set hour(h: number) { hour = h; }, get street() { return minimap.street(focus.x, focus.z); },
    advance: (s: number, h = 1 / 60) => { for (let t = 0; t < s; t += h) update(h); }, draw: () => draw(1 / 60), drawBy: draw,
    spawn: (type: CarType, x: number, z: number, yaw: number) => { const c = new Car(ph, x, height(x, z), z, yaw, slope(x, z), 0, type); scene.add(c.group); cars.push(c); return c; },
    look: (p: number) => { pitch = p; }, first: (v: boolean) => { first = v; },
  } });
  document.documentElement.dataset.pronto = '1';
}

main().catch((e) => {
  console.error(e);
  document.querySelector('#play')?.replaceChildren('Errore di caricamento');
  const p = document.createElement('p'); p.className = 'error'; p.textContent = e instanceof Error ? e.message : String(e);
  document.querySelector('#menu nav')?.after(p);
});
