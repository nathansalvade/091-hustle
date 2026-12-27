import * as THREE from 'three';
import { buffer } from './data';
import { random } from './detail';

export interface Tree { x: number; y: number; z: number; h: number; r: number; kind: number }
const enum K { Broad, Conifer, Cypress, Palm, Shrub }

function leafTexture() {
  const n = 256, c = document.createElement('canvas');
  c.width = n * 2; c.height = n;
  const g = c.getContext('2d')!, r = random(3);
  const leaf = (x: number, y: number, a: number, l: number, w: number, col: string) => {
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = col; g.beginPath(); g.ellipse(l / 2, 0, l / 2, w / 2, 0, 0, 7); g.fill(); g.restore();
  };
  for (let i = 0; i < 230; i++) { // fronda di latifoglia
    const a = r() * 6.28, d = Math.sqrt(r()) * n * 0.38, v = 0.5 + r() * 0.5;
    leaf(n / 2 + Math.cos(a) * d, n / 2 + Math.sin(a) * d, r() * 6.28, 24 + r() * 16, 12 + r() * 7, `rgb(${v * 165},${v * 190},${v * 105})`);
  }
  for (let i = 0; i < 46; i++) { // foglia di palma / ramo di conifera
    const t = i / 46, v = 0.55 + r() * 0.4;
    for (const s of [-1, 1]) leaf(n + 14 + t * (n - 40), n / 2, s * (1.15 - t * 0.6), (1 - t * 0.7) * n * 0.44, 7, `rgb(${v * 150},${v * 185},${v * 105})`);
  }
  // alone del colore delle foglie: evita bordi scuri nelle mipmap
  const img = g.getImageData(0, 0, c.width, n);
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i + 3] < 8) img.data.set([105, 125, 68, 0], i);
  const t = new THREE.DataTexture(new Uint8Array(img.data), c.width, n);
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
      this.u.push((tile + (a + 1) / 2) / 2, (b + 1) / 2);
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
  if(aCol.a>.5){ vec3 sc=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
    float k=mix(sc.x,sqrt(sc.x*sc.y),.5)*.86; transformed=aCtr+(transformed-aCtr)*k/sc; }`;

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
  const seg = [8, 5, 3][lod];
  const cards = (count: number, size: number, shape: (t: number) => [number, number, number], squash: number) => {
    for (let i = 0; i < count; i++) {
      const a = i * 2.39996 + r() * 0.4, t = (i + 0.5) / count, [y, rad, shell] = shape(t);
      const d = rad * (shell + (1 - shell) * r());
      const o = v().set(Math.cos(a) * d, y, Math.sin(a) * d);
      const n = v().set(Math.cos(a) * 1.0, 0.35 + (y - 0.5) * 1.4, Math.sin(a) * 1.0).normalize();
      const q = v().set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.3).add(n).normalize();
      const x = v().crossVectors(up, q).normalize().multiplyScalar(size), yv = v().crossVectors(q, x).normalize().multiplyScalar(size * squash);
      x.applyAxisAngle(q, r() * 6.28); yv.applyAxisAngle(q, r() * 6.28).cross(q).normalize().multiplyScalar(size * squash);
      const yy = v().crossVectors(q, x).normalize().multiplyScalar(size * squash);
      b.quad(o, x, yy, n, 0, 0.5 + 0.55 * Math.min(1, (d / Math.max(rad, 0.01)) * 0.6 + y * 0.5));
    }
  };
  const n = (a: number) => [a, Math.round(a * 0.3), Math.round(a * 0.09)][lod], s = [1, 1.6, 2.7][lod];
  if (kind === K.Broad) {
    b.trunk(0.42, 0.055, 0.035, seg);
    cards(n(260), 0.19 * s, (t) => { const y = 0.26 + 0.7 * t; return [y, Math.sin(Math.min(1, (y - 0.2) / 0.8 * 1.02) ** 0.75 * Math.PI) * 0.86, 0.55]; }, 0.45);
  } else if (kind === K.Conifer) {
    b.trunk(0.9, 0.06, 0.01, seg, [0.27, 0.2, 0.15]);
    cards(n(260), 0.16 * s, (t) => { const y = 0.12 + 0.86 * t; return [y, (1 - t) ** 0.85 * 0.9, 0.5]; }, 0.3);
  } else if (kind === K.Cypress) {
    b.trunk(0.2, 0.1, 0.08, seg);
    cards(n(170), 0.24 * s, (t) => { const y = 0.05 + 0.92 * t; return [y, Math.sin(Math.min(1, t * 0.86 + 0.14) * Math.PI) ** 0.6 * 0.62, 0.7]; }, 0.22);
  } else if (kind === K.Shrub) {
    cards(n(90), 0.27 * s, (t) => { const y = 0.1 + 0.8 * t; return [y, Math.sqrt(Math.max(0, 1 - (y * 0.95) ** 2)) * 0.75, 0.6]; }, 0.5);
  } else {
    b.trunk(0.84, 0.13, 0.1, seg, [0.36, 0.28, 0.2]);
    const m = [26, 14, 8][lod];
    for (let i = 0; i < m; i++) {
      const a = i * 2.39996, e = 0.9 - (i / m) * 1.5, d = v().set(Math.cos(a) * Math.cos(e), Math.sin(e) * 0.22, Math.sin(a) * Math.cos(e));
      const side = v().crossVectors(up, d).normalize().multiplyScalar(0.34);
      b.quad(v().set(0, 0.86, 0).addScaledVector(d, 0.5), d.clone().multiplyScalar(0.5), side, v().set(d.x * 0.5, 0.8, d.z * 0.5).normalize(), 1, 0.8);
    }
  }
  return b.build([0.2, 0.08, 0.03, 0.72, 0][kind]);
}

export class Trees {
  readonly group = new THREE.Group();
  list: Tree[] = [];
  readonly wind = { value: 0 };
  private readonly clear = { uEye: { value: new THREE.Vector3() }, uCar: { value: new THREE.Vector3() }, uClear: { value: 0 } };
  private meshes: THREE.InstancedMesh[][] = [];
  private last = new THREE.Vector3(1e9, 0, 0);
  private colors: THREE.Color[] = [];

  async load() {
    const f = new Float32Array(await buffer('trees.bin'));
    for (let i = 0; i < f.length; i += 6) this.list.push({ x: f[i], y: f[i + 1], z: f[i + 2], h: f[i + 3], r: f[i + 4], kind: f[i + 5] });
    const map = leafTexture();
    const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85, envMapIntensity: 0.8 });
    const wind = this.wind;
    mat.onBeforeCompile = (s) => {
      s.uniforms.uT = wind; Object.assign(s.uniforms, this.clear);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; attribute vec3 aCtr; attribute float aLow; varying vec4 vC; varying float vSee; uniform vec3 uEye,uCar; uniform float uT,uClear;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vC=aCol; ${UNSTRETCH} float ph=instanceMatrix[3].x*.13+instanceMatrix[3].z*.17;
          transformed.xz+=aCol.a*position.y*vec2(sin(uT*1.1+ph+position.y*3.),cos(uT*.9+ph))*.022; ${CLEAR}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vC; varying float vSee;')
        // retino ordinato: trasparenza senza ordinare migliaia di foglie
        .replace('#include <map_fragment>', 'if(vSee>.001&&fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))<vSee*1.02) discard; if(vC.a>.5){ vec4 t=texture2D(map,vMapUv); diffuseColor*=vec4(t.rgb*vC.rgb,t.a); } else diffuseColor=vec4(vC.rgb,1.);')
        .replace('#include <color_fragment>', 'if(vC.a>.5) diffuseColor.rgb*=vColor.rgb;')
        // la luce filtra attraverso le foglie: niente facce posteriori nere
        .replace('#include <normal_fragment_begin>', 'vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;');
    };
    const depth = new THREE.MeshDepthMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide });
    depth.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; attribute vec3 aCtr;').replace('#include <begin_vertex>', `#include <begin_vertex>\n${UNSTRETCH}`);
      s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', 'if(vMapUv.x>=0.) diffuseColor*=texture2D(map,vMapUv);');
    };
    const count = [0, 0, 0, 0, 0];
    for (const t of this.list) count[t.kind]++;
    const tint = [0xc2cf86, 0x8fa870, 0x7d9566, 0xc4d08a, 0xb4c47c], r = random(9);
    this.colors = this.list.map((t) => new THREE.Color(tint[t.kind]).multiplyScalar(0.8 + r() * 0.4).offsetHSL((r() - 0.5) * 0.05, 0, 0));
    for (let k = 0; k < 5; k++) {
      this.meshes.push([0, 1, 2].map((lod) => {
        const m = new THREE.InstancedMesh(model(k, lod), mat, Math.max(1, count[k]));
        m.frustumCulled = false;
        m.castShadow = lod < 2;
        m.receiveShadow = lod < 2;
        m.customDepthMaterial = depth;
        m.setColorAt(0, new THREE.Color(1, 1, 1));
        m.count = 0;
        this.group.add(m);
        return m;
      }));
    }
  }

  /** Rende trasparenti le piante che coprono l'auto o la telecamera; `null` le lascia tutte piene. */
  reveal(eye: THREE.Vector3 | null, car?: THREE.Vector3) {
    this.clear.uClear.value = eye ? 1 : 0;
    if (eye && car) { this.clear.uEye.value.copy(eye); this.clear.uCar.value.copy(car); }
  }

  update(p: THREE.Vector3, near: number, mid: number, force = false) {
    if (!force && this.last.distanceToSquared(p) < 36) return;
    this.last.copy(p);
    const n = this.meshes.map(() => [0, 0, 0]), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), o = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    this.list.forEach((t, i) => {
      const d = Math.hypot(t.x - p.x, t.z - p.z, (t.y - p.y) * 0.7), lod = d < near ? 0 : d < mid ? 1 : 2, mesh = this.meshes[t.kind][lod];
      const j = n[t.kind][lod]++;
      m.compose(o.set(t.x, t.y - 0.1, t.z), q.setFromAxisAngle(up, i * 1.7), s.set(t.r, t.h, t.r));
      mesh.setMatrixAt(j, m);
      mesh.setColorAt(j, this.colors[i]);
    });
    this.meshes.forEach((a, k) => a.forEach((x, l) => { x.count = n[k][l]; x.instanceMatrix.needsUpdate = true; x.instanceColor!.needsUpdate = true; }));
  }
}
