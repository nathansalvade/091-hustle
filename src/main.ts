import * as THREE from 'three';
import { json, setAnisotropy, type MapData, type PropsData, type WorldMeta } from './world/data';
import { makeDetail } from './world/detail';
import { Terrain } from './world/terrain';
import { Sky } from './world/sky';
import { makeWater } from './world/water';
import { Buildings } from './world/buildings';
import { Trees } from './world/trees';
import { Props } from './world/props';
import { Physics } from './game/physics';
import { Input } from './game/input';
import { Player } from './game/player';
import { Car } from './game/car';
import { Sound } from './game/audio';
import { Hud, type Settings } from './ui/hud';
import { distanceTo, Minimap, streetAt } from './ui/minimap';

const QUALITY = {
  bassa: { ratio: 0.8, shadow: 1024, ground: 40, windows: 45, farWindows: 420, trees: [22, 110] },
  media: { ratio: 1.25, shadow: 2048, ground: 90, windows: 80, farWindows: 800, trees: [45, 190] },
  alta: { ratio: 2, shadow: 4096, ground: 180, windows: 140, farWindows: 2000, trees: [80, 320] },
} as const;

/** Partenza: Piazza Stazione, verso il lago. */
const START = { x: 184, z: -318, yaw: Math.PI * 0.92 };

async function main() {
  const hud = new Hud(), canvas = document.querySelector<HTMLCanvasElement>('#view')!, sound = new Sound();
  let q = QUALITY[hud.settings.quality];
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.8;
  setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(62, 1, 0.12, 30000);
  const resize = () => { renderer.setPixelRatio(Math.min(devicePixelRatio, q.ratio)); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
  addEventListener('resize', resize);
  resize();

  let done = 0;
  const step = async <T>(p: Promise<T> | T, weight = 0.12) => { const r = await p; done += weight; hud.progress(done); await new Promise((f) => setTimeout(f)); return r; };
  const [meta, map, propsData, prints] = await step(Promise.all([json<WorldMeta>('world.json'), json<MapData>('map.json'), json<PropsData>('props.json'), json<[number, number][][]>('footprints.json')]));
  const detail = await step(makeDetail());
  const ph = await step(Physics.create());
  const terrain = new Terrain(meta, detail);
  await step(terrain.load());
  const buildings = new Buildings(meta, detail, terrain.overviewTexture);
  await step(buildings.load(), 0.2);
  const far = await step(buildings.loadFar());
  const trees = new Trees();
  await step(trees.load());
  const props = new Props(terrain.heights, ph);
  props.build(propsData, map);
  await step(props.markings());
  const water = makeWater(map.lakeY, detail);
  const sky = new Sky(renderer, scene, q.shadow);
  scene.add(terrain.group, buildings.group, far, trees.group, props.group, water.mesh);
  for (const m of far.children as THREE.Mesh[]) if (m.name === 'near' || m.name === 'horizon') { const c = new THREE.Mesh(m.geometry, m.material); c.position.copy(m.position); c.scale.copy(m.scale); sky.addToReflections(c); }

  terrain.heights.all().forEach((t) => ph.heightfield(t));
  buildings.solids.forEach((s) => ph.mesh(s));
  for (const t of trees.list) ph.cylinder(t.x, t.y - 0.5, t.z, t.kind === 4 ? 0.3 : Math.min(0.5, Math.max(0.14, t.r * 0.05)), t.kind === 4 ? t.h + 0.5 : 4);
  const { area: a, origin: o } = meta, W = a.eMin - o.e + 1, E = a.eMax - o.e - 1, N = -(a.nMax - o.n) + 1, S = -(a.nMin - o.n) - 1;
  ph.wall([W, N], [E, N], -20, 260, 1); ph.wall([W, S], [E, S], -20, 260, 1); ph.wall([W, N], [W, S], -20, 260, 1); ph.wall([E, N], [E, S], -20, 260, 1);

  const height = (x: number, z: number) => terrain.heights.at(x, z) ?? 0;
  const slope = (x: number, z: number) => new THREE.Vector3(height(x - 1, z) - height(x + 1, z), 2, height(x, z - 1) - height(x, z + 1)).normalize();
  const player = new Player(ph);
  scene.add(player.model.g);
  // un'auto pronta accanto alla partenza, le altre nei parcheggi OSM
  const spots: [number, number, number][] = [[191, -307, 0.35 + Math.PI], ...propsData.cars.map(([x, , z, yaw]) => [x, z, yaw] as [number, number, number])];
  const cars = spots.map(([x, z, yaw], i) => { const c = new Car(ph, x, height(x, z), z, yaw, slope(x, z), i); scene.add(c.group); return c; });
  const headlight = new THREE.SpotLight(0xfff0d0, 0, 70, 0.52, 0.55, 1.3);
  scene.add(headlight, headlight.target);
  player.place(START.x, height(START.x, START.z) + 0.1, START.z, START.yaw);
  ph.world.step();

  const minimap = new Minimap(meta, map, propsData, prints), input = new Input(canvas);
  let playing = false, showMap = false, first = false, pitch = 0.12, car: Car | null = null, hour = 10.5, acc = 0, last = performance.now(), camDist = 4, camYawOffset = 0, idle = 0, elapsed = 0, streetTimer = 0, street = '', edge = 0, shore = 100;
  const focus = new THREE.Vector3(), eye = new THREE.Vector3(), dir = new THREE.Vector3(), at = new THREE.Vector3(), view = { override: null as null | { eye: THREE.Vector3; at: THREE.Vector3 } };

  const apply = (s: Settings) => {
    q = QUALITY[s.quality]; input.sensitivity = s.sensitivity; sound.setVolume(s.volume);
    sky.setShadow(q.shadow); resize(); trees.update(focus, q.trees[0], q.trees[1], true);
  };
  const setPlaying = (on: boolean) => { playing = on; input.enabled = on; hud.menu(!on, hour); sound.pause(!on); if (on) { sound.start(); input.lock(); } else { input.unlock(); showMap = false; hud.map(false); } };
  hud.onPlay = () => setPlaying(true);
  hud.onChange = apply;
  hud.onHour = (h) => { hour = h; };
  canvas.addEventListener('click', () => { if (playing) input.lock(); });
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && playing && !navigator.webdriver) setPlaying(false); });

  const enter = () => {
    const near = cars.map((c) => [c.position.distanceTo(player.pos), c] as const).sort((x, y) => x[0] - y[0])[0];
    if (!near || near[0] > 3.6) return;
    car = near[1]; car.start(); player.setActive(false); sound.door(); camYawOffset = 0; pitch = 0.12;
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
      player.setActive(true); player.place(x, y + 0.05, z, yw); car = null; sound.door(); return;
    }
    hud.note('Non c’è spazio per scendere qui');
  };

  const update = (dt: number) => {
    const act = input.read();
    if (act.pause && (playing || input.padActive)) { setPlaying(!playing); return; }
    if (!playing) return;
    if (act.map) { showMap = !showMap; hud.map(showMap); }
    if (act.view) first = !first;
    if (act.time) hour = (hour + 1) % 24;
    if (act.use) { if (car) leave(); else enter(); }
    if (act.reset && car) car.upright(car.position.x, Math.max(height(car.position.x, car.position.z), car.position.y - 1), car.position.z, car.yaw);
    if (hud.settings.dayMinutes) hour = (hour + (dt * 24) / (hud.settings.dayMinutes * 60)) % 24;
    pitch = Math.max(-1.2, Math.min(1.35, pitch + act.lookY));
    if (car) { camYawOffset -= act.lookX; idle = act.lookX || act.lookY ? 0 : idle + dt; if (idle > 1.2) { camYawOffset = Math.atan2(Math.sin(camYawOffset), Math.cos(camYawOffset)) * Math.exp(-dt * 2.5); pitch += (0.12 - pitch) * (1 - Math.exp(-dt * 2)); } }
    else player.yaw -= act.lookX;
    acc = Math.min(acc + dt, 0.1);
    let jump = act.jump;
    while (acc >= Physics.STEP) {
      acc -= Physics.STEP;
      for (const c of cars) if (c.active) c.step(c === car ? act : null, Physics.STEP);
      if (!car) { player.step({ ...act, jump }, Physics.STEP); jump = false; if (player.stepped) sound.step(act.run); }
      ph.world.step();
      for (const c of cars) if (c.active) { c.sync(); if (c.impact > 0) sound.crash(c.impact); }
      if (car && car.position.y < height(car.position.x, car.position.z) - 6) car.upright(car.position.x, height(car.position.x, car.position.z), car.position.z, car.yaw);
      if (!car && player.pos.y < height(player.pos.x, player.pos.z) - 6) player.place(player.pos.x, height(player.pos.x, player.pos.z) + 0.2, player.pos.z);
    }
    const alpha = acc / Physics.STEP, night = sky.night;
    for (const c of cars) if (c.active) c.render(alpha, c === car && night > 0.25, c === car && act.brake > 0 && c.speed > 0.3);
    if (car) focus.copy(car.group.position); else player.render(alpha, focus);

    const yw = car ? car.yaw + camYawOffset : player.yaw, head = car ? 1.05 : 1.62;
    dir.set(-Math.sin(yw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yw) * Math.cos(pitch));
    at.copy(focus); at.y += head;
    if (first) {
      if (car) eye.set(-0.34, 0.68, 0.1).applyQuaternion(car.group.quaternion).add(car.group.position); else eye.copy(at);
      at.copy(eye).add(dir);
    } else {
      const want = car ? 6 + Math.min(2.5, Math.abs(car.speed) * 0.07) : 3.6;
      if (car) at.y += 0.25; else at.addScaledVector(new THREE.Vector3(Math.cos(yw), 0, -Math.sin(yw)), 0.38);
      const back = dir.clone().negate(), hit = ph.ray(at, back, want + 0.3, car ? car.body : player.body);
      const free = Math.max(0.4, hit === null ? want : Math.min(want, hit - 0.25));
      camDist = free < camDist ? free : camDist + (free - camDist) * (1 - Math.exp(-dt * 5));
      eye.copy(at).addScaledVector(back, camDist);
    }
    player.model.g.visible = !car && !first;
    if (car) { headlight.intensity = 260 * night; headlight.position.set(0, 0.35, -2.1).applyQuaternion(car.group.quaternion).add(car.group.position); headlight.target.position.set(0, -0.6, -14).applyQuaternion(car.group.quaternion).add(car.group.position); } else headlight.intensity = 0;

    streetTimer -= dt; edge -= dt;
    if (streetTimer < 0) { streetTimer = 0.4; street = streetAt(minimap.roads, focus.x, focus.z); shore = Math.min(...map.lake.map((l) => distanceTo(l, focus.x, focus.z))); }
    if (edge < 0 && (focus.x < W + 3 || focus.x > E - 3 || focus.z < N + 3 || focus.z > S - 3)) { hud.note('Qui finisce la zona della prima versione'); edge = 6; }
    hud.text('street', street); hud.text('clock', `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`);
    const close = !car && cars.some((c) => c.position.distanceTo(player.pos) < 3.6);
    hud.text('hint', close ? (input.padActive ? 'Y: sali in auto' : 'E: sali in auto') : ''); hud.dash(car ? car.speed * 3.6 : null, !!car && car.speed < -0.5);
    sound.update(dt, { car: car ? { speed: car.speed, throttle: car.throttle, slip: act.handbrake && Math.abs(car.speed) > 4 } : null, horn: act.horn, shore, night });
  };

  const draw = (dt: number) => {
    elapsed += dt;
    if (view.override) { eye.copy(view.override.eye); at.copy(view.override.at); }
    camera.position.copy(eye); camera.lookAt(at);
    const c = view.override ? view.override.eye : focus;
    sky.update(hour, view.override ? view.override.at : focus, elapsed);
    terrain.update(c.x, c.z, q.ground); trees.update(c, q.trees[0], q.trees[1]); trees.wind.value = elapsed;
    buildings.windows.night.value = sky.night; buildings.windows.update(c.x, c.z, q.windows, q.farWindows);
    props.update(c, sky.night); water.time.value = elapsed;
    renderer.render(scene, camera);
    const y = car ? car.yaw : player.yaw, dots = cars.filter((k) => k !== car).map((k) => ({ x: k.position.x, z: k.position.z }));
    if (playing) minimap.draw(hud.mini, focus.x, focus.z, y, 220, dots);
    if (showMap) minimap.draw(hud.big, focus.x, focus.z, y, 0, dots, true);
  };

  // vista del menu: Piazza Grande dall'alto
  view.override = { eye: new THREE.Vector3(-60, 62, 95), at: new THREE.Vector3(-215, 8, -55) };
  const play = hud.onPlay;
  hud.onPlay = () => { view.override = null; play(); };
  apply(hud.settings);
  setPlayingSilently();
  function setPlayingSilently() { input.enabled = false; }
  hud.progress(1); hud.ready();

  const auto = !new URLSearchParams(location.search).has('manuale');
  const loop = (now: number) => { const dt = Math.min(0.1, (now - last) / 1000); last = now; update(dt); draw(dt); if (auto) requestAnimationFrame(loop); };
  if (auto) requestAnimationFrame(loop);

  // appiglio per i test automatici e gli screenshot di verifica
  Object.assign(window, { __gioco: {
    THREE, renderer, scene, player, cars, ph, input, trees, height, terrain, view,
    get car() { return car; }, get hour() { return hour; }, set hour(h: number) { hour = h; }, get street() { return streetAt(minimap.roads, focus.x, focus.z); },
    advance: (s: number) => { for (let t = 0; t < s; t += 1 / 60) update(1 / 60); }, draw: () => draw(1 / 60),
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
