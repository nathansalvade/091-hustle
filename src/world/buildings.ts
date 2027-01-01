import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buffer, type WorldMeta } from './data';
import type { Detail } from './detail';
import { Windows } from './windows';
import { cutAll } from './sites';

const loader = new GLTFLoader();
const parse = async (p: string) => (await loader.parseAsync(await buffer(p), '')).scene;

export interface Solid { positions: Float32Array; indices: Uint32Array }

/** Vertici in coordinate mondo per la fisica, dalla stessa geometria che si vede. */
export function solidOf(m: THREE.Mesh): Solid {
  m.updateWorldMatrix(true, false);
  const p = m.geometry.getAttribute('position'), v = new THREE.Vector3(), out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).toArray(out, i * 3);
  return { positions: out, indices: Uint32Array.from(m.geometry.getIndex()!.array) };
}

export class Buildings {
  readonly group = new THREE.Group();
  readonly solids: Solid[] = [];
  private readonly trims: { mesh: THREE.Mesh; x: number; z: number }[] = [];
  readonly windows = new Windows();
  readonly walls: THREE.Material;
  readonly roofs: THREE.Material;

  constructor(private readonly meta: WorldMeta, d: Detail, overview: THREE.Texture) {
    this.walls = this.wallMaterial(d);
    this.roofs = this.roofMaterial(overview);
    this.group.add(this.windows.group);
  }

  async load() {
    await Promise.all(this.meta.tiles.map(async ([ix, iz]) => {
      const [scene, win] = await Promise.all([parse(`buildings/${ix}_${iz}.glb`), buffer(`buildings/${ix}_${iz}.win`)]);
      for (const m of [...scene.children] as THREE.Mesh[]) {
        m.material = m.name === 'roofs' ? this.roofs : this.walls;
        m.castShadow = m.receiveShadow = true;
        const s = solidOf(m), p = s.positions, at = (i: number): [number, number] => [p[i * 3], p[i * 3 + 2]], keep: number[] = [];
        for (let i = 0; i < s.indices.length; i += 3) { const t = [...s.indices.subarray(i, i + 3)]; if (!cutAll(t.map(at))) keep.push(...t); }
        if (keep.length < s.indices.length) { s.indices = Uint32Array.from(keep); m.geometry.setIndex(keep); }
        this.group.add(m);
        if (m.name === 'trims') this.trims.push({ mesh: m, x: (ix + 0.5) * this.meta.tileSize, z: -(iz + 0.5) * this.meta.tileSize });
        if (m.name !== 'trims') this.solids.push(s);
      }
      this.windows.add(win, (ix + 0.5) * this.meta.tileSize, -(iz + 0.5) * this.meta.tileSize);
    }));
  }

  /** Cornici e comignoli da lontano non si distinguono: si disegnano solo nei tasselli vicini. */
  cull(x: number, z: number) {
    const h = this.meta.tileSize / 2;
    for (const t of this.trims) t.mesh.visible = Math.hypot(Math.max(Math.abs(t.x - x) - h, 0), Math.max(Math.abs(t.z - z) - h, 0)) < 220;
  }

  /** Case lontane: di sera si accendono le finestre, punti di luce a passo di piano senza geometria in piu'. */
  distant() {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, roughness: 0.95 });
    m.onBeforeCompile = (s) => {
      s.uniforms.uNight = this.windows.night; s.uniforms.uAwake = this.windows.awake;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=(modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP; uniform float uNight,uAwake;')
        .replace('#include <emissivemap_fragment>', `if(uNight>.02){
          vec3 n=normalize(cross(dFdx(vP),dFdy(vP))); vec2 q=vec2(abs(n.x)>abs(n.z)?vP.z:vP.x,vP.y)/vec2(3.4,3.); vec2 id=floor(q), f=abs(fract(q)-.5); float h=fract(sin(dot(id,vec2(12.9898,78.233)))*43758.5453);
          float soft=clamp(max(fwidth(q.x),fwidth(q.y)),.02,1.), on=step(1.-uAwake*.32,h)*step(abs(n.y),.4);
          totalEmissiveRadiance+=mix(vec3(1.,.72,.40),vec3(1.,.88,.68),fract(h*17.))*uNight*on*mix((1.-smoothstep(.16,.16+soft,f.x))*(1.-smoothstep(.2,.2+soft,f.y))*1.3,.5,smoothstep(.4,1.,soft)); }`);
    };
    return m;
  }

  private wallMaterial(d: Detail) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uGrain: { value: d.grain }, uStoneN: { value: d.normal } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 uv; varying vec2 vF; varying vec3 vW;'.replace('attribute vec2 uv; ', ''))
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvF=uv; vW=(modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vF; varying vec3 vW; uniform sampler2D uGrain,uStoneN; float gStone;')
        .replace('#include <color_fragment>', `
          diffuseColor.rgb*=vColor.rgb;
          float stone=1.-step(.25,vColor.a), modern=step(.75,vColor.a), trim=step(.55,vColor.a)*(1.-modern);
          float fd=1.-smoothstep(20.,90.,length(vW-cameraPosition));
          vec4 g1=texture2D(uGrain,vF*vec2(.31,.31)), g2=texture2D(uGrain,vF*vec2(.05,.023)+.4);
          float plaster=mix(1.,.80+g1.r*.36,.7*fd)*(.86+.26*g2.a);
          // zoccolo piu' scuro e umidita' alla base, tipici degli intonaci lombardi
          float plinth=1.-smoothstep(.62,.68,vF.y); plaster*=mix(1.,.72,plinth*(1.-modern)*(1.-trim))*(.82+.18*smoothstep(0.,2.2,vF.y+g2.a));
          // colature sotto le gronde e i davanzali, appena accennate
          plaster*=1.-.10*smoothstep(.55,.9,texture2D(uGrain,vF*vec2(.9,.035)).b)*(1.-trim)*fd;
          vec4 rs=texture2D(uGrain,vF*vec2(.115,.17));
          vec3 rubble=vec3(.62,.58,.52)*(.42+1.05*rs.g)*(.8+.4*g2.a);
          gStone=stone*(.4+.6*fd);
          diffuseColor.rgb=mix(diffuseColor.rgb*plaster,rubble*(diffuseColor.rgb*2.6),stone);`)
        .replace('#include <normal_fragment_maps>', `
          vec2 sn=(texture2D(uStoneN,vF*vec2(.115,.17)).xy*2.-1.)*gStone;
          vec3 T=normalize(cross(vec3(0.,1.,0.),inverseTransformDirection(normal,viewMatrix))+vec3(1e-4,0.,0.)); // nelle facce orizzontali il prodotto e' nullo
          normal=normalize(normal+(viewMatrix*vec4(T*sn.x+vec3(0.,1.,0.)*sn.y,0.)).xyz*.9);`);
    };
    return m;
  }

  private roofMaterial(overview: THREE.Texture) {
    const a = this.meta.area, o = this.meta.origin;
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        uO: { value: overview },
        uR: { value: new THREE.Vector4(a.eMin - o.e, -(a.nMax - o.n), a.eMax - a.eMin, a.nMax - a.nMin) },
      });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW,vWN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz; vWN=normalize(mat3(modelMatrix)*normal);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW,vWN; uniform sampler2D uO; uniform vec4 uR; float gB; vec3 gA;')
        .replace('#include <color_fragment>', `
          vec2 ruv=(vW.xz-uR.xy)/uR.zw;
          vec3 ph=texture2D(uO,ruv).rgb;
          float inside=step(0.,ruv.x)*step(ruv.x,1.)*step(0.,ruv.y)*step(ruv.y,1.);
          vec3 avg=vColor.rgb;
          vec3 col=mix(avg,ph,.72*inside);
          vec3 wn=normalize(vWN); wn*=sign(wn.y+1e-4);
          vec2 slope=normalize(wn.xz+vec2(1e-5,0.)); vec2 across=vec2(-slope.y,slope.x);
          float fd=1.-smoothstep(18.,75.,length(vW-cameraPosition)); float slope1=smoothstep(.02,.12,length(wn.xz)), slab=step(.3,vColor.a)*step(vColor.a,.7), tile=step(.7,vColor.a)*slope1;
          float w=dot(vW.xz,across)*6.2832/.21; float r=dot(vW.xz,slope)/.33;
          gB=cos(w)*tile*fd; gA=vec3(across.x,0.,across.y);
          float below=1.-step(0.,dot(cameraPosition-vW,wn)); tile*=1.-below; gB*=1.-below; col=mix(col,vec3(.16,.105,.07),below);
          col*=1.+tile*fd*(.20*sin(w)-.28*smoothstep(.86,1.,fract(r)));
          if(slab>0.){ // piode: lastre di gneiss a corsi irregolari, ognuna con la sua tinta; il bordo di sotto fa ombra
            float u=dot(vW.xz,across), v=dot(vW,vec3(slope.x,-.6,slope.y)), rowv=v/.34+.18*sin(u*.7), row=floor(rowv), f=fract(rowv), wid=.55+.5*fract(sin(row*12.9)*437.5), cu=u/wid+row*.37, id=floor(cu), e=fract(cu);
            float h=fract(sin(id*127.1+row*311.7)*43758.5453), near=1.-smoothstep(12.,60.,length(vW-cameraPosition));
            float gap=max(smoothstep(.80,.98,f),(1.-smoothstep(.02,.07,min(e,1.-e)))*.8);
            col*=mix(1.,(.70+.55*h)*(1.-.55*gap),mix(.25,1.,near)*(1.-below));
            col=mix(col,vec3(.20,.21,.13),.35*smoothstep(.55,.9,fract(sin(floor(u*.8)*7.3+floor(v*.9)*3.1)*517.3))*near*(1.-below)); // muschio
          }
          diffuseColor.rgb*=col;`)
        .replace('#include <normal_fragment_maps>', 'normal=normalize(normal-(viewMatrix*vec4(gA,0.)).xyz*gB*.55);');
    };
    return m;
  }
}
