import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Detail } from './detail';
import { paint } from './props';
import type { P2 } from './railway';

export type V3 = [number, number, number];
/** hard: ferma chi gioca. */
export interface Look { hard?: boolean; glow?: number }

/** Raccoglie pezzi semplici in poche geometrie unite. `m` e' il sistema di riferimento corrente. */
export class Kit {
  readonly hard: THREE.BufferGeometry[] = [];
  readonly soft: THREE.BufferGeometry[] = [];
  readonly pane: THREE.BufferGeometry[] = [];
  readonly clear: THREE.BufferGeometry[] = [];
  m = new THREE.Matrix4();

  within(m: THREE.Matrix4, f: () => void) { const o = this.m; this.m = o.clone().multiply(m); f(); this.m = o; }
  /** Sistema con origine in (x, y, z) ruotato di `yaw`. */
  at(x: number, y: number, z: number, yaw: number, f: () => void) { this.within(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z), f); }

  put(g: THREE.BufferGeometry, c: number, l: Look = {}) { (l.hard ? this.hard : this.soft).push(paint(g, c, l.glow ?? 0).applyMatrix4(this.m)); }
  box(w: number, h: number, d: number, x: number, y: number, z: number, c: number, l?: Look) { this.put(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c, l); }
  /** Come `box`, ma `y` e' la base. */
  block(w: number, h: number, d: number, x: number, y: number, z: number, c: number, l?: Look) { this.box(w, h, d, x, y + h / 2, z, c, l); }
  post(r: number, h: number, x: number, y: number, z: number, c: number, l?: Look, r1 = r, seg = 10) { this.put(new THREE.CylinderGeometry(r1, r, h, seg).translate(x, y + h / 2, z), c, l); }
  /** Barra quadrata fra due punti. */
  bar(a: V3, b: V3, t: number, c: number, l?: Look, h = t) {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), len = d.length();
    const m = new THREE.Matrix4(), up = Math.abs(d.y) > len * 0.999 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    d.divideScalar(len);
    const s = new THREE.Vector3().crossVectors(up, d).normalize(), u = new THREE.Vector3().crossVectors(d, s);
    m.makeBasis(d, u, s).setPosition(A.addScaledVector(d, len / 2));
    this.put(new THREE.BoxGeometry(len, h, t).applyMatrix4(m), c, l);
  }
  /** Vetro: `lit` da 0 a 1 e' la luce accesa di notte. */
  glass(w: number, h: number, x: number, y: number, z: number, lit = 0, clear = false) {
    (clear ? this.clear : this.pane).push(paint(new THREE.PlaneGeometry(w, h).translate(x, y, z), 0xffffff, lit).applyMatrix4(this.m));
  }
  /** Parete verticale nel piano xy, faccia esterna a z = 0, con aperture. */
  wall(w: number, y0: number, y1: number, t: number, c: number, holes: { x: number; y: number; w: number; h: number; arch?: boolean }[] = [], l: Look = { hard: true }) {
    const s = new THREE.Shape([new THREE.Vector2(0, y0), new THREE.Vector2(w, y0), new THREE.Vector2(w, y1), new THREE.Vector2(0, y1)]);
    for (const o of holes) {
      const p = new THREE.Path(), r = o.w / 2, top = o.arch ? o.y + o.h - r : o.y + o.h;
      p.moveTo(o.x - r, o.y); p.lineTo(o.x - r, top);
      if (o.arch) p.absarc(o.x, top, r, Math.PI, 0, true); else p.lineTo(o.x + r, top);
      p.lineTo(o.x + r, o.y); p.closePath();
      s.holes.push(p);
    }
    this.put(new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -t), c, l);
  }
  /** Poligono in pianta portato in verticale fra due quote. */
  prism(p: P2[], y0: number, y1: number, c: number, l?: Look) {
    const s = new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)));
    this.put(new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y0, 0), c, l);
  }
}

export const merge = (a: THREE.BufferGeometry[]) => { const g = mergeGeometries(a); a.forEach((k) => k.dispose()); return g; };

/** Intonaco, pietra e metallo: colore per vertice, grana nello spazio del mondo, luce notturna in aCol.a. */
export function solidMaterial(d: Detail, night: { value: number }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.78 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uNight: night, uGrain: { value: d.grain } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; varying vec4 vC; varying vec3 vW,vWN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vC=aCol; vec4 wp=vec4(position,1.); vec3 wn=normal;
        #ifdef USE_INSTANCING
          wp=instanceMatrix*wp; wn=mat3(instanceMatrix)*wn;
        #endif
        vW=(modelMatrix*wp).xyz; vWN=mat3(modelMatrix)*wn;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vC; varying vec3 vW,vWN; uniform float uNight; uniform sampler2D uGrain;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 an=abs(vWN); vec2 q=an.y>.6?vW.xz:(an.x>an.z?vW.zy:vW.xy);
        float fd=1.-smoothstep(15.,70.,length(vW-cameraPosition));
        diffuseColor.rgb*=vC.rgb*mix(1.,.84+texture2D(uGrain,q*.7).r*.32,fd)*(.93+.14*texture2D(uGrain,q*.09).a);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=vC.rgb*vC.a*(.12+uNight*4.);');
  };
  return m;
}

export function glassMaterial(night: { value: number }, clear: boolean) {
  const m = new THREE.MeshStandardMaterial({ color: clear ? 0x9fb4b8 : 0x1b262d, roughness: 0.07, metalness: clear ? 0 : 0.25, side: THREE.DoubleSide, transparent: clear, opacity: clear ? 0.2 : 1, depthWrite: !clear });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; varying float vLit; varying vec3 vIn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLit=aCol.a; vIn=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLit; varying vec3 vIn; uniform float uNight;')
      .replace('#include <emissivemap_fragment>', `
        // il locale dietro il vetro: soffitto chiaro, ripiani e merce appena accennati; di giorno si intravede
        vec3 look=normalize(vIn-cameraPosition)*1.6; vec2 q=vec2(vIn.x+vIn.z+look.x+look.z,vIn.y+look.y), c=floor(q/vec2(.46,.72)), f=fract(q/vec2(.46,.72));
        float h=fract(sin(dot(c,vec2(12.9898,78.233)))*43758.5453), soft=clamp(fwidth(q.x)*3.+fwidth(q.y)*3.,0.,1.), shelf=mix(mix(.55,1.,step(.06,f.y))*(.6+.45*step(f.y,.35+.5*h)*(.5+h)),.62,soft);
        totalEmissiveRadiance+=vLit*(.07+uNight)*vec3(1.,.76,.48)*.95*shelf;`);
  };
  return m;
}

/** Taglia un poligono con un semipiano: tiene x (o z) minore o maggiore di `v`. */
export function clip(p: P2[], axis: 0 | 1, v: number, less: boolean): P2[] {
  const out: P2[] = [], ok = (q: P2) => (less ? q[axis] <= v : q[axis] >= v);
  p.forEach((b, i) => {
    const a = p[(i + p.length - 1) % p.length];
    if (ok(a) !== ok(b)) { const t = (v - a[axis]) / (b[axis] - a[axis]); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    if (ok(b)) out.push(b);
  });
  return out;
}

const area = (p: P2[]) => p.reduce((s, [x, z], i) => { const [a, b] = p[(i + 1) % p.length]; return s + x * b - a * z; }, 0) / 2;

/** Superficie calpestabile che segue la quota `y(x)`, con fori rettangolari; uv in metri. */
export function surface(p: P2[], y: (x: number) => number, scale: number, holes: { x0: number; x1: number; z0: number; z1: number }[] = []): THREE.BufferGeometry {
  const xs = p.map((q) => q[0]), a = Math.min(...xs), b = Math.max(...xs), pos: number[] = [];
  const inner = holes.filter((h) => h.x1 > a && h.x0 < b), cuts = [a, b, ...inner.flatMap((h) => [h.x0, h.x1])];
  for (let x = Math.ceil(a / 10) * 10; x < b; x += 10) cuts.push(x);
  cuts.sort((m, n) => m - n);
  for (let i = 1; i < cuts.length; i++) {
    const [x0, x1] = [cuts[i - 1], cuts[i]];
    if (x1 - x0 < 1e-4) continue;
    const strip = clip(clip(p, 0, x0, false), 0, x1, true), h = inner.find((k) => k.x0 <= x0 + 1e-4 && k.x1 >= x1 - 1e-4);
    for (const s of h ? [clip(strip, 1, h.z0, true), clip(strip, 1, h.z1, false)] : [strip]) {
      if (s.length < 3 || Math.abs(area(s)) < 1e-3) continue;
      const v = s.map(([x, z]) => new THREE.Vector2(x, -z));
      if (THREE.ShapeUtils.isClockWise(v)) v.reverse();
      for (const f of THREE.ShapeUtils.triangulateShape(v, [])) for (const k of f) pos.push(v[k].x, y(v[k].x), -v[k].y);
    }
  }
  const g = new THREE.BufferGeometry(), n = pos.length / 3;
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Float32Array.from({ length: pos.length }, (_, i) => +(i % 3 === 1)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 2 }, (_, i) => pos[Math.floor(i / 2) * 3 + (i % 2) * 2] / scale), 2));
  return g;
}

/** Fianchi di una soletta: dal bordo del poligono in giu' di `depth`. */
export function skirt(p: P2[], y: (x: number) => number, depth: number): THREE.BufferGeometry {
  const pos: number[] = [], s = area(p) > 0 ? 1 : -1;
  p.forEach((q, i) => {
    let a = q, b = p[(i + 1) % p.length];
    if (s < 0) [a, b] = [b, a];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10));
    for (let k = 0; k < n; k++) {
      const u = (t: number): P2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], [c, d] = [u(k / n), u((k + 1) / n)], yc = y(c[0]), yd = y(d[0]);
      pos.push(c[0], yc, c[1], d[0], yd, d[1], d[0], yd - depth, d[1], c[0], yc, c[1], d[0], yd - depth, d[1], c[0], yc - depth, c[1]);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Superficie fra sezioni consecutive con lo stesso numero di punti (treni, rotaie). */
export function loft(rings: V3[][], color: (ring: number, k: number) => number, closed = true): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], c = new THREE.Color();
  for (let i = 1; i < rings.length; i++) for (let k = 0; k < rings[i].length - (closed ? 0 : 1); k++) {
    const j = (k + 1) % rings[i].length, [a, b, d, e] = [rings[i - 1][k], rings[i][k], rings[i][j], rings[i - 1][j]];
    pos.push(...a, ...b, ...d, ...a, ...d, ...e);
    c.set(color(i - 1, k));
    for (let q = 0; q < 6; q++) col.push(c.r, c.g, c.b, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 4));
  return g;
}

const repeat = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
function sheet(n: number, base: string) { const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d')!; g.fillStyle = base; g.fillRect(0, 0, n, n); return [c, g] as const; }

/** Ghiaia dei binari: sassi spezzati con un lato in luce. */
export function ballastTexture(r: () => number) {
  const n = 1024, [c, g] = sheet(n, '#2f2c29');
  for (let i = 0; i < 5200; i++) {
    const x = r() * n, y = r() * n, s = 7 + r() * 10, a0 = r() * 6.3, k = 5 + Math.floor(r() * 3), v = 78 + r() * 74, w = r() * 16;
    const pts = [...Array(k).keys()].map((q) => { const a = a0 + (q / k) * 6.283, l = s * (0.7 + r() * 0.45); return [Math.cos(a) * l, Math.sin(a) * l * 0.8]; });
    const draw = (dx: number, dy: number) => {
      const path = (o: number, f: string) => { g.fillStyle = f; g.beginPath(); pts.forEach(([px, py], q) => (q ? g.lineTo(x + dx + px + o, y + dy + py + o) : g.moveTo(x + dx + px + o, y + dy + py + o))); g.fill(); };
      path(2.2, '#1c1a18'); path(0, `rgb(${v + w},${v + w * 0.5},${v})`);
      g.strokeStyle = `rgba(255,250,240,${0.1 + r() * 0.14})`; g.lineWidth = 1.3; g.beginPath(); g.moveTo(x + dx + pts[0][0], y + dy + pts[0][1]); g.lineTo(x + dx + pts[1][0], y + dy + pts[1][1]); g.stroke();
    };
    for (const dx of x < 20 ? [0, n] : x > n - 20 ? [0, -n] : [0]) for (const dy of y < 20 ? [0, n] : y > n - 20 ? [0, -n] : [0]) draw(dx, dy);
  }
  return repeat(c);
}

export function asphaltTexture(r: () => number) {
  const n = 512, [c, g] = sheet(n, '#75736f');
  for (let i = 0; i < 26000; i++) { const v = 84 + r() * 66; g.fillStyle = `rgba(${v},${v},${v - 3},.55)`; g.fillRect(r() * n, r() * n, 1 + r() * 2, 1 + r() * 2); }
  return repeat(c);
}

/** Lastre di gneiss ticinese a corsi sfalsati. */
export function graniteTexture(r: () => number) {
  const n = 1024, [c, g] = sheet(n, '#55534f'), rows = 6, h = n / rows;
  for (let y = 0; y < rows; y++) {
    const cols = 4, w = n / cols, o = (y % 2) * w * 0.5;
    for (let x = 0; x <= cols; x++) {
      const v = 118 + ((x % cols) * 37 + y * 53) % 26;
      g.fillStyle = `rgb(${v},${v},${v - 3})`; g.fillRect(x * w - o + 1.5, y * h + 1.5, w - 3, h - 3);
    }
  }
  for (let i = 0; i < 30000; i++) { const v = r() > 0.5 ? 235 : 40; g.fillStyle = `rgba(${v},${v},${v},.13)`; g.fillRect(r() * n, r() * n, 2 + r() * 5, 1 + r() * 1.5); }
  return repeat(c);
}
