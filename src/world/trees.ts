import * as THREE from 'three';
import { buffer } from './data';
import { random } from './detail';

export interface Tree { x: number; y: number; z: number; h: number; r: number; kind: number; /** Cespuglio che non ferma nessuno. */ soft?: boolean }
/** Specie, nell'ordine scritto da tools/pipeline/trees.py. */
export const enum K { Broad, Conifer, Cypress, Palm, Shrub, Plane, Evergreen, Bloom }
const KINDS = 8;
/** Posti nelle maglie vicine riservati ai boschi che si caricano mentre ci si muove. */
const WOOD = [2600, 1600, 60, 60, 260, 60, 160, 60];
/** Oltre questa distanza, di solito, le piante dei boschi usano la forma piu' leggera. */
const THICK = 130;
/** Valore che distingue gli abeti nello shader: i loro rami lunghi non si ridimensionano. */
const FIR = 0.125;
/** Quota a cui comincia la chioma, in altezze d'albero. */
const LOW = [0.24, FIR, 0.03, 0.72, 0, 0.30, 0.16, 0];

/** Foglio di fronde, due per due: foglie larghe, aghi, palma, foglie piccole e fitte. */
function leafTexture() {
  const n = 256, c = document.createElement('canvas'); c.width = c.height = n * 2;
  const g = c.getContext('2d')!, r = random(3);
  const leaf = (x: number, y: number, a: number, l: number, w: number, v: number, warm = 0) => {
    g.save(); g.translate(x, y); g.rotate(a);
    g.fillStyle = `rgb(${v * (150 + warm)},${v * 184},${v * 96})`; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(l * 0.45, w * 0.62, l, 0); g.quadraticCurveTo(l * 0.45, -w * 0.62, 0, 0); g.fill();
    g.strokeStyle = `rgba(${v * 205},${v * 218},${v * 140},.55)`; g.lineWidth = 0.8; g.beginPath(); g.moveTo(0, 0); g.lineTo(l, 0); g.stroke(); g.restore();
  };
  const spray = (ox: number, oy: number, twigs: number, per: number, l: number, w: number) => {
    // rametti che partono dal centro: le foglie stanno a coppie lungo il ramo, le ultime sono le piu' chiare
    for (let i = 0; i < twigs; i++) {
      const a = (i / twigs) * 6.283 + r() * 0.5, reach = n * (0.30 + r() * 0.16), bend = (r() - 0.5) * 0.9, dim = 0.52 + 0.4 * (i / twigs);
      g.strokeStyle = `rgb(${88 * dim},${74 * dim},${48 * dim})`; g.lineWidth = 2; g.beginPath(); g.moveTo(ox, oy);
      for (let k = 1; k <= per; k++) { const t = k / per, b = a + bend * t; g.lineTo(ox + Math.cos(b) * reach * t, oy + Math.sin(b) * reach * t); } g.stroke();
      for (let k = 1; k <= per; k++) for (const s of [-1, 1]) { const t = k / per, b = a + bend * t, v = dim * (0.75 + 0.35 * r()) + t * 0.12; leaf(ox + Math.cos(b) * reach * t, oy + Math.sin(b) * reach * t, b + s * (0.55 + r() * 0.6), l * (0.75 + r() * 0.5), w, Math.min(1.12, v), r() * 26); }
    }
  };
  spray(n / 2, n / 2, 17, 6, 31, 17);
  for (let i = 0; i < 15; i++) { // ramo d'abete steso: rametti laterali fitti d'aghi, piu' corti verso la punta
    const t = i / 15, x = n + 8 + t * (n - 40);
    for (const s of [-1, 1]) {
      const a = s * (1.02 - t * 0.45), reach = (1 - t * 0.82) * n * (0.40 + r() * 0.07), dim = 0.6 + 0.4 * r();
      for (let k = 0; k <= 20; k++) for (const e of [-1, 1]) { const u = k / 20; leaf(x + Math.cos(a) * reach * u, n / 2 + Math.sin(a) * reach * u, a + e * 0.8, 15 - 6 * u, 4.2, dim * (0.72 + 0.32 * u + 0.15 * r()), -26); }
    }
  }
  // palma di Fortune, quella dei giardini del Verbano: foglia a ventaglio su un lungo picciolo
  g.strokeStyle = 'rgb(112,124,62)'; g.lineWidth = 5; g.beginPath(); g.moveTo(8, n * 1.5); g.lineTo(n * 0.46, n * 1.5); g.stroke();
  for (let i = 0; i <= 30; i++) { const t = i / 15 - 1; leaf(n * 0.46, n * 1.5, t * 2.25, n * (0.5 - 0.16 * Math.abs(t)) * (0.92 + r() * 0.1), 15, 0.6 + r() * 0.36, 4); }
  spray(n * 1.5, n * 1.5, 26, 9, 17, 9);
  // alone del colore delle foglie: evita bordi scuri nelle mipmap
  const img = g.getImageData(0, 0, n * 2, n * 2);
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] < 8) img.data.set([100, 124, 64, 0], i);
  const t = new THREE.DataTexture(new Uint8Array(img.data), n * 2, n * 2);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Accumula carte di foglie e tronchi; altezza e raggio unitari, l'istanza li scala ai valori LiDAR. */
class Builder {
  p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = []; o: number[] = [];
  quad(o: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, nrm: THREE.Vector3, tile: number, shade: number) {
    const v = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
    for (const [a, b] of v) {
      this.p.push(o.x + x.x * a + y.x * b, o.y + x.y * a + y.y * b, o.z + x.z * a + y.z * b);
      this.n.push(nrm.x, nrm.y, nrm.z);
      this.u.push(((tile & 1) + 0.02 + (a + 1) * 0.48) / 2, ((tile >> 1) + 0.02 + (b + 1) * 0.48) / 2);
      this.c.push(shade, shade, shade, 1);
      this.o.push(o.x, o.y, o.z);
    }
  }
  trunk(h: number, r0: number, r1: number, seg: number, col = [0.3, 0.24, 0.18]) {
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * 6.2832, b = ((i + 1) / seg) * 6.2832;
      const q = [[a, 0, r0], [b, h, r1], [b, 0, r0], [a, 0, r0], [a, h, r1], [b, h, r1]];
      for (const [t, y, r] of q) {
        this.p.push(Math.cos(t) * r, y, Math.sin(t) * r); this.n.push(Math.cos(t), 0, Math.sin(t)); this.u.push(-1, -1); this.c.push(col[0], col[1], col[2], 0); this.o.push(0, 0, 0);
      }
    }
  }
  /** Ramo dritto fra due punti, a sezione triangolare. */
  limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, col: number[]) {
    const d = b.clone().sub(a).normalize(), x = new THREE.Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize(), y = new THREE.Vector3().crossVectors(d, x);
    const at = (o: THREE.Vector3, t: number, r: number) => { const n = x.clone().multiplyScalar(Math.cos(t)).addScaledVector(y, Math.sin(t)); return [o.clone().addScaledVector(n, r), n] as const; };
    for (let i = 0; i < 4; i++) { const t0 = (i / 4) * 6.2832, t1 = ((i + 1) / 4) * 6.2832; for (const [o, t, r] of [[a, t0, r0], [b, t1, r1], [a, t1, r0], [a, t0, r0], [b, t0, r1], [b, t1, r1]] as const) { const [q, n] = at(o, t, r); this.p.push(q.x, q.y, q.z); this.n.push(n.x, n.y, n.z); this.u.push(-1, -1); this.c.push(col[0], col[1], col[2], 0); this.o.push(0, 0, 0); } }
  }
  /** `low`: quota a cui comincia la chioma, in altezze d'albero. */
  build(low: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 4));
    g.setAttribute('aCtr', new THREE.Float32BufferAttribute(this.o, 3));
    g.setAttribute('aLow', new THREE.Float32BufferAttribute(new Float32Array(this.p.length / 3).fill(low), 1));
    return g;
  }
}

/** Le carte di foglie restano proporzionate anche quando altezza e raggio dell'albero sono molto diversi. */
const UNSTRETCH = `
  if(aCol.a>.5&&aLow!=.125&&aLow!=.72){ vec3 sc=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
    float k=mix(sc.x,sqrt(sc.x*sc.y),.5)*.86; transformed=aCtr+(transformed-aCtr)*k/sc; }`;

/** Boschi: qui si disegnano solo le piante lontane; quelle vicine hanno la loro maglia, quelle remote diventano chioma del paesaggio. */
const STAND = `
  #ifdef STAND
  { float sd=distance(instanceMatrix[3].xz,uStand.xy); float keep=step(uStand.z,sd)*(1.-smoothstep(uStand.w-60.,uStand.w,sd)); transformed*=keep; }
  #endif`;

/**
 * Trasparenza della pianta fra telecamera e auto: distanza fra la linea di vista e la chioma (o il tronco), trattati come cilindri.
 * Dipende solo dalla distanza, percio' cresce e cala senza scatti.
 */
const CLEAR = `
  { vec3 b=instanceMatrix[3].xyz, D=uCar-uEye; float h=length(instanceMatrix[1].xyz), w=length(instanceMatrix[0].xyz);
    float lo=b.y+(aCol.a>.5?aLow*h:0.), hi=b.y+h, rad=aCol.a>.5?w:.06*w;
    float dy=abs(D.y)<1e-3?1e-3:D.y, t1=(lo-uEye.y)/dy, t2=(hi-uEye.y)/dy;
    float t=clamp(dot(b.xz-uEye.xz,D.xz)/max(dot(D.xz,D.xz),1e-4),clamp(min(t1,t2),0.,1.),clamp(max(t1,t2),0.,1.));
    vec3 p=uEye+D*t; float gap=length(vec2(max(length(p.xz-b.xz)-rad,0.),max(max(lo-p.y,p.y-hi),0.)));
    vSee=uClear*(1.-smoothstep(.35,1.5,gap)); }`;

function model(kind: K, lod: number): THREE.BufferGeometry {
  const b = new Builder(), r = random(kind * 7 + 1), v = () => new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const seg = [9, 5, 3][lod], n = (a: number) => [a, Math.round(a * 0.36), Math.round(a * 0.1)][lod], grow = [1, 1.55, 2.75][lod];
  /** Una fronda: carta di foglie rivolta all'incirca verso `q`, con la luce calcolata come se la chioma fosse un volume. */
  const card = (o: THREE.Vector3, q: THREE.Vector3, light: THREE.Vector3, size: number, squash: number, tile: number, shade: number) => {
    const x = v().crossVectors(Math.abs(q.y) > 0.95 ? v().set(1, 0, 0) : up, q).normalize(), y = v().crossVectors(q, x), a = r() * 6.283;
    b.quad(o, x.clone().multiplyScalar(Math.cos(a) * size).addScaledVector(y, Math.sin(a) * size), y.clone().multiplyScalar(Math.cos(a) * size * squash).addScaledVector(x, -Math.sin(a) * size * squash), light, tile, shade);
  };
  /**
   * Chioma a masse: ciuffi distribuiti su una sagoma, ognuno con le sue fronde. Fra un ciuffo e l'altro resta ombra,
   * cosi' si leggono i rami invece di una palla uniforme.
   */
  const crown = (tufts: number, per: number, size: number, shape: (t: number) => [y: number, rad: number], o: { tile?: number; squash?: number; loose?: number; core?: number }) => {
    const { tile = 0, squash = 0.8, loose = 0.22, core = 0.62 } = o, bend = kind === K.Conifer ? -0.25 : 0.35;
    for (let i = 0; i < tufts; i++) {
      const a = i * 2.39996 + r() * 0.5, t = (i + 0.5) / tufts, [y, rad] = shape(t), d = rad * (core + (1 - core) * r()), c = v().set(Math.cos(a) * d, y, Math.sin(a) * d);
      const out = v().set(Math.cos(a), bend + (y - 0.55) * 1.6, Math.sin(a)).normalize(), tone = 0.82 + r() * 0.3;
      for (let k = 0; k < per; k++) {
        const j = v().set(r() - 0.5, (r() - 0.5) * 0.7, r() - 0.5).multiplyScalar(loose * 2), p = c.clone().add(j), q = v().set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.5).add(out).normalize();
        const depth = Math.min(1, Math.hypot(p.x, p.z) / Math.max(rad, 0.05)), light = out.clone().add(j.clone().multiplyScalar(2.2)).normalize();
        card(p, q, light, size * grow * (0.8 + r() * 0.45), squash, tile, tone * (0.42 + 0.34 * depth + 0.3 * y + j.y * 0.5));
      }
    }
  };
  const dome = (lo: number, flat = 1) => (t: number): [number, number] => { const y = lo + (0.97 - lo) * t, k = (y - lo) / (0.97 - lo); return [y, Math.sin(Math.min(1, k * 0.94 + 0.06) ** (0.72 * flat) * Math.PI) ** 0.62 * 0.80]; };
  const limbs = (count: number, from: number, to: number, reach: number, w: number, col: number[]) => { if (lod < 2) for (let i = 0; i < (lod ? Math.ceil(count / 2) : count); i++) { const a = i * 2.39996 + 0.6, y = from + (to - from) * (i / count); b.limb(v().set(0, y, 0), v().set(Math.cos(a) * reach, y + 0.24, Math.sin(a) * reach), w, w * 0.4, col); } };
  if (kind === K.Broad) { const bark = [0.115, 0.092, 0.07]; b.trunk(0.55, 0.05, 0.028, seg, bark); limbs(6, 0.26, 0.5, 0.42, 0.022, bark); crown(n(62), lod ? 4 : 6, 0.155, dome(0.24), { loose: 0.17 }); }
  else if (kind === K.Plane) { const bark = [0.33, 0.31, 0.24]; b.trunk(0.52, 0.062, 0.036, seg, bark); limbs(7, 0.28, 0.48, 0.55, 0.026, bark); crown(n(66), lod ? 4 : 6, 0.15, dome(0.30, 0.8), { loose: 0.2 }); }
  else if (kind === K.Evergreen) { const bark = [0.13, 0.115, 0.10]; b.trunk(0.45, 0.055, 0.04, seg, bark); limbs(4, 0.18, 0.3, 0.3, 0.024, bark); crown(n(70), lod ? 4 : 6, 0.145, dome(0.16, 1.05), { tile: 3, loose: 0.14, core: 0.75 }); }
  else if (kind === K.Conifer) { // palchi di rami che calano verso l'esterno; i primi sono potati, come lungo le strade
    b.trunk(0.95, 0.055, 0.006, seg, [0.13, 0.095, 0.07]);
    const tiers = [19, 11, 6][lod], ring = [6, 5, 4][lod];
    for (let i = 0; i < tiers; i++) for (let k = 0; k < ring; k++) {
      const t = (i + (k / ring) * 0.8) / tiers, y = 0.27 + 0.69 * t, l = ((1 - t) ** 0.85 * 0.8 + 0.07) * (0.82 + r() * 0.3), a = (k / ring) * 6.283 + i * 1.9 + r() * 0.35, drop = 0.055 * (1 - t) + 0.01;
      const d = v().set(Math.cos(a), 0, Math.sin(a)), side = v().set(-d.z, 0, d.x), half = d.clone().multiplyScalar(l / 2); half.y = -drop;
      const o = v().set(0, y, 0).add(half), light = v().set(d.x, 0.55, d.z).normalize(), shade = 0.62 + 0.3 * t + r() * 0.16;
      b.quad(o, half, side.clone().multiplyScalar(l * [0.42, 0.5, 0.62][lod]).add(v().set(0, 0.012, 0)), light, 1, shade);
      if (lod < 2) b.quad(o, half, v().set(side.x * l * 0.12, -0.045 - 0.03 * (1 - t), side.z * l * 0.12), light, 1, shade * 0.86); // aghi che pendono sotto il ramo
    }
    b.quad(v().set(0, 0.965, 0), v().set(0, 0.04, 0), v().set(0.07, 0, 0), up, 1, 1);
  } else if (kind === K.Cypress) { b.trunk(0.12, 0.09, 0.08, seg, [0.15, 0.12, 0.09]); crown(n(64), lod ? 3 : 4, 0.27, (t) => { const y = 0.04 + 0.92 * t; return [y, Math.sin(Math.min(1, t * 0.82 + 0.18) * Math.PI) ** 0.55 * 0.62]; }, { tile: 3, squash: 0.42, loose: 0.12, core: 0.8 }); }
  else if (kind === K.Shrub || kind === K.Bloom) crown(n(30), lod ? 4 : 6, 0.24, (t) => { const y = 0.12 + 0.76 * t; return [y, Math.sqrt(Math.max(0.05, 1 - (y * 0.98) ** 2)) * 0.74]; }, { tile: 3, loose: 0.2, core: 0.7 });
  else {
    b.trunk(0.88, 0.10, 0.12, seg, [0.15, 0.115, 0.08]);
    const m = [34, 24, 13][lod], wide = [0.40, 0.46, 0.62][lod];
    for (let i = 0; i < m; i++) { // le foglie alte sono erette, quelle basse pendono e seccano contro il tronco
      const t = i / m, a = i * 2.39996 + r() * 0.3, e = 1.25 - t * 2.2, out = Math.cos(e), d = v().set(Math.cos(a) * out, Math.sin(e) * 0.24, Math.sin(a) * out);
      const half = d.clone().multiplyScalar(0.46 + r() * 0.08), side = v().set(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(wide);
      side.applyAxisAngle(d.clone().normalize(), (r() - 0.5) * 2.2);
      b.quad(v().set(0, 0.885, 0).add(half), half, side, v().set(d.x * 0.7, 0.65 - t * 0.5, d.z * 0.7).normalize(), 2, (0.98 - 0.42 * t) * (0.9 + r() * 0.2));
    }
  }
  return b.build(LOW[kind]);
}

/** Piante di un tassello che si carica e si scarica. */
interface Stand { list: Tree[]; colors: THREE.Color[]; meshes: THREE.InstancedMesh[]; x: number; z: number; size: number }

const TINT = [0xbccb84, 0x7f9a6c, 0x708a5e, 0xb9c784, 0xa9ba74, 0xc9d48c, 0x86a066, 0xe0a4b4];
const V = new THREE.Vector3(), O = new THREE.Vector3(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
/** Posizione, giro e misure di una pianta: `i` da' a ognuna un aspetto un poco diverso. */
const place = (t: Tree, i: number, m: THREE.Matrix4) => m.compose(O.set(t.x, t.y - 0.1, t.z), Q.setFromAxisAngle(UP, i * 1.7), V.set(t.r * (0.92 + ((i * 7) % 13) / 80), t.h, t.r * (0.92 + ((i * 5) % 11) / 68)));
/** Una geometria nuova che usa gli stessi vertici di un'altra. */
const shared = (from: THREE.BufferGeometry) => { const to = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(from.attributes)) to.setAttribute(k, a); return to; };

export class Trees {
  readonly group = new THREE.Group();
  list: Tree[] = [];
  readonly wind = { value: 0 };
  private readonly clear = { uEye: { value: new THREE.Vector3() }, uCar: { value: new THREE.Vector3() }, uClear: { value: 0 } };
  private meshes: THREE.InstancedMesh[][] = [];
  private last = new THREE.Vector3(1e9, 0, 0);
  private colors: THREE.Color[] = [];
  private readonly stands = new Map<string, Stand>();
  /** Centro, inizio e fine della fascia in cui i boschi si disegnano con le istanze fisse. */
  readonly band = { value: new THREE.Vector4(0, 0, THICK, 500) };
  private far: THREE.BufferGeometry[] = [];
  private wood!: THREE.MeshStandardMaterial;

  /** `sort` corregge la specie o scarta (null) una pianta dei dati; `more` aggiunge quelle dei luoghi modellati. */
  async load(sort: (t: Tree) => Tree | null = (t) => t, more: Tree[] = []) {
    const f = new Float32Array(await buffer('trees.bin'));
    for (let i = 0; i < f.length; i += 6) { const t = sort({ x: f[i], y: f[i + 1], z: f[i + 2], h: f[i + 3], r: f[i + 4], kind: f[i + 5] }); if (t) this.list.push(t); }
    this.list.push(...more);
    const map = leafTexture();
    const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.82, envMapIntensity: 0.75 });
    const wind = this.wind;
    const compile: THREE.Material['onBeforeCompile'] = (s) => {
      s.uniforms.uT = wind; s.uniforms.uStand = this.band; Object.assign(s.uniforms, this.clear);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; attribute vec3 aCtr; attribute float aLow; varying vec4 vC; varying float vSee; varying vec3 vB; uniform vec3 uEye,uCar; uniform float uT,uClear; uniform vec4 uStand;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vC=aCol; vB=vec3(position.xz*length(instanceMatrix[0].xyz),position.y*length(instanceMatrix[1].xyz)); ${UNSTRETCH} float ph=instanceMatrix[3].x*.13+instanceMatrix[3].z*.17;
          transformed.xz+=aCol.a*position.y*vec2(sin(uT*1.1+ph+position.y*3.),cos(uT*.9+ph))*.022; ${CLEAR} ${STAND}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vC; varying float vSee; varying vec3 vB;
        float bh(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
        float bn(vec2 p){ vec2 i=floor(p), f=fract(p); f*=f*(3.-2.*f); return mix(mix(bh(i),bh(i+vec2(1.,0.)),f.x),mix(bh(i+vec2(0.,1.)),bh(i+1.),f.x),f.y); }`)
        // retino ordinato: trasparenza senza ordinare migliaia di foglie
        .replace('#include <map_fragment>', `if(vSee>.001&&fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))<vSee*1.02) discard; if(vC.a>.5){ vec4 t=texture2D(map,vMapUv);
          // una fronda vista di taglio sarebbe una lama: si dirada; da lontano la trasparenza media cala e va compensata
          vec3 fn=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition))); float side=abs(dot(fn,normalize(vViewPosition))), lod=max(0.,log2(max(length(dFdx(vMapUv)),length(dFdy(vMapUv)))*512.));
          t.a*=(1.+lod*.22)*smoothstep(.05,.42,side); diffuseColor*=vec4(t.rgb*vC.rgb,t.a); } else { // corteccia: solchi lungo il fusto, chiazze chiare sui platani
            float turn=atan(vB.y,vB.x)*3., far=smoothstep(12.,45.,length(vViewPosition)), groove=bn(vec2(turn*4.,vB.z*2.2))*.6+bn(vec2(turn*9.,vB.z*7.))*.4, patch_=smoothstep(.5,.6,bn(vec2(turn*1.3,vB.z*2.6)+7.));
            float pale=step(.25,vC.r); diffuseColor=vec4(vC.rgb*mix(mix(.5+1.*groove,.72+.5*patch_+.15*groove,pale),1.,far),1.); }`)
        .replace('#include <color_fragment>', 'if(vC.a>.5) diffuseColor.rgb*=vColor.rgb;')
        // la luce filtra attraverso le foglie: niente facce posteriori nere
        .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;')
        // controluce: attraverso le foglie passa una parte del sole
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#if NUM_DIR_LIGHTS>0\nif(vC.a>.5) totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.05,1.1,.55)*directionalLights[0].color*pow(max(dot(normalize(-vViewPosition),directionalLights[0].direction),0.),3.)*.10;\n#endif');
    };
    mat.onBeforeCompile = compile;
    this.wood = mat.clone(); this.wood.defines = { ...this.wood.defines, STAND: '' }; this.wood.onBeforeCompile = compile;
    const depth = new THREE.MeshDepthMaterial({ map, alphaTest: 0.4, side: THREE.DoubleSide });
    depth.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; attribute vec3 aCtr; attribute float aLow;').replace('#include <begin_vertex>', `#include <begin_vertex>\n${UNSTRETCH}`);
      s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'if(vMapUv.x>=0.) diffuseColor*=texture2D(map,vMapUv);');
    };
    const count = new Array<number>(KINDS).fill(0);
    for (const t of this.list) count[t.kind]++;
    const tint = TINT, r = random(9);
    this.colors = this.list.map((t) => new THREE.Color(tint[t.kind]).multiplyScalar(0.78 + r() * 0.4).offsetHSL((r() - 0.5) * 0.045, (r() - 0.5) * 0.12, 0));
    for (let k = 0; k < KINDS; k++) {
      this.meshes.push([0, 1, 2].map((lod) => {
        const m = new THREE.InstancedMesh(model(k, lod), mat, Math.max(1, count[k] + (lod < 2 ? WOOD[k] : 0)));
        m.frustumCulled = false;
        m.castShadow = lod < 2;
        m.receiveShadow = lod < 2;
        m.customDepthMaterial = depth;
        m.setColorAt(0, new THREE.Color(1, 1, 1));
        m.count = 0;
        this.group.add(m);
        if (lod === 2) this.far.push(m.geometry);
        return m;
      }));
    }
  }

  /** Aggiunge il bosco di un tassello: angolo nord-ovest e lato servono a non disegnarlo quando e' alle spalle. */
  plant(key: string, list: Tree[], x: number, z: number, size: number) {
    const tint = TINT, r = random(list.length + Math.round(x + z)), s: Stand = { list, meshes: [], x: x + size / 2, z: z + size / 2, size, colors: list.map((t) => new THREE.Color(tint[t.kind]).multiplyScalar(0.7 + r() * 0.42).offsetHSL((r() - 0.5) * 0.05, (r() - 0.5) * 0.12, 0)) };
    const m = new THREE.Matrix4(), box = new THREE.Box3();
    for (let k = 0; k < KINDS; k++) {
      const own = list.flatMap((t, i) => (t.kind === k ? [i] : [])); if (!own.length) continue;
      const mesh = new THREE.InstancedMesh(shared(this.far[k]), this.wood, own.length); box.makeEmpty();
      own.forEach((i, j) => { mesh.setMatrixAt(j, place(list[i], i, m)); mesh.setColorAt(j, s.colors[i]); const t = list[i]; box.expandByPoint(V.set(t.x - t.r, t.y, t.z - t.r)).expandByPoint(V.set(t.x + t.r, t.y + t.h, t.z + t.r)); });
      mesh.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); mesh.castShadow = false; mesh.receiveShadow = false;
      this.group.add(mesh); s.meshes.push(mesh);
    }
    this.stands.set(key, s); this.last.set(1e9, 0, 0);
  }

  uproot(key: string) {
    const s = this.stands.get(key); if (!s) return;
    for (const m of s.meshes) { this.group.remove(m); m.dispose(); for (const n of Object.keys(m.geometry.attributes)) m.geometry.deleteAttribute(n); m.geometry.dispose(); }
    this.stands.delete(key); this.last.set(1e9, 0, 0);
  }

  /** Fin dove i boschi sono fatti di alberi: oltre, il terreno si alza a fare da chioma. */
  set reach(m: number) { this.band.value.w = m; }

  /** Piante attorno a un punto, bosco compreso; `town`: anche quelle della citta'. */
  *around(x: number, z: number, r: number, town = true): Generator<Tree> {
    if (town) for (const t of this.list) if (Math.abs(t.x - x) < r && Math.abs(t.z - z) < r) yield t;
    for (const s of this.stands.values()) if (Math.abs(s.x - x) < s.size / 2 + r && Math.abs(s.z - z) < s.size / 2 + r) for (const t of s.list) if (Math.abs(t.x - x) < r && Math.abs(t.z - z) < r) yield t;
  }

  /** Rende trasparenti le piante che coprono l'auto o la telecamera; `null` le lascia tutte piene. */
  reveal(eye: THREE.Vector3 | null, car?: THREE.Vector3) {
    this.clear.uClear.value = eye ? 1 : 0;
    if (eye && car) { this.clear.uEye.value.copy(eye); this.clear.uCar.value.copy(car); }
  }

  update(p: THREE.Vector3, near: number, mid: number, force = false) {
    if (!force && this.last.distanceToSquared(p) < 36) return;
    this.last.copy(p);
    const n = this.meshes.map(() => [0, 0, 0]), m = new THREE.Matrix4();
    this.list.forEach((t, i) => {
      const d = Math.hypot(t.x - p.x, t.z - p.z, (t.y - p.y) * 0.7), lod = d < near ? 0 : d < mid ? 1 : 2, mesh = this.meshes[t.kind][lod];
      const j = n[t.kind][lod]++;
      mesh.setMatrixAt(j, place(t, i, m));
      mesh.setColorAt(j, this.colors[i]);
    });
    // dei boschi qui passano solo le piante vicine: le altre stanno nelle istanze del tassello, e lo shader non le ripete
    const thick = Math.min(mid, THICK), close = Math.min(near, 45); let edge = thick;
    for (const w of this.stands.values()) {
      if (Math.max(Math.abs(w.x - p.x), Math.abs(w.z - p.z)) > w.size / 2 + thick) continue;
      w.list.forEach((t, i) => {
        const d = Math.hypot(t.x - p.x, t.z - p.z); if (d >= thick) return;
        const lod = d < close ? 0 : 1, mesh = this.meshes[t.kind][lod], j = n[t.kind][lod];
        if (j >= mesh.instanceMatrix.count) { edge = Math.min(edge, d); return; }
        n[t.kind][lod]++; mesh.setMatrixAt(j, place(t, i, m)); mesh.setColorAt(j, w.colors[i]);
      });
    }
    this.band.value.set(p.x, p.z, edge, this.band.value.w);
    for (const w of this.stands.values()) { const on = Math.hypot(Math.max(0, Math.abs(w.x - p.x) - w.size / 2), Math.max(0, Math.abs(w.z - p.z) - w.size / 2)) < this.band.value.w; for (const m of w.meshes) m.visible = on; }
    this.meshes.forEach((a, k) => a.forEach((x, l) => { x.count = n[k][l]; x.instanceMatrix.needsUpdate = true; x.instanceColor!.needsUpdate = true; }));
  }
}
