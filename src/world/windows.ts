import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cut } from './sites';
import { SHOPS } from './names';
import type { Glow } from './lamplight';
import type { Opening } from './lanterns';

const STRIDE = 36, CAP = 5000;
const SHUTTERS = [0x4f6b52, 0x7d8a86, 0x5b4636, 0x3d5a48, 0x9a958a, 0x6f3f32].map((c) => new THREE.Color(c));
const AWNINGS = [0x9a2a22, 0x2f5f45, 0xc9bfa6, 0x2b4a72].map((c) => new THREE.Color(c));
/** Tipi di apertura, nell'ordine scritto da tools/pipeline/buildings.py. */
const enum T { Casa, Moderna, Balcone, BalconeModerno, Vetrina, Porta, Arco, Feritoia, Piccola, Orologio, Campane, Loggia, Garage, Atrio, Liscia, Insegna }
// larghezza e altezza nominali usate per modellare ogni tipo; l'istanza scala rispetto a queste
const NOM: [number, number][] = [[1, 1.6], [2, 1.45], [1, 2.2], [1.3, 2.2], [2.3, 2.5], [1.2, 2.3], [1.1, 3], [0.5, 1.1], [0.7, 0.6], [3, 3], [1.5, 2.5], [3.4, 2.25], [2.6, 2.3], [1.7, 2.4], [1, 1.6], [2.3, 0.44]];

/** Che cosa disegna ogni pezzo: il numero arriva allo shader. */
const enum P { Fisso, Persiana, Vano, Ringhiera, Insegna, Cornice, Tenda, Muro, Ore, Minuti }

function piece(g: THREE.BufferGeometry, rgb: THREE.Color | [number, number, number], part: P, keep: (z: number) => boolean) {
  const f = g.index ? g.toNonIndexed() : g, n = f.getAttribute('normal'), p = f.getAttribute('position'), use: number[] = [];
  for (let i = 0; i < n.count; i++) if (keep(n.getZ(i))) use.push(i);
  const pos = new Float32Array(use.length * 3), nor = new Float32Array(use.length * 3), col = new Float32Array(use.length * 4), c = rgb instanceof THREE.Color ? rgb.toArray() : rgb;
  use.forEach((k, i) => { pos.set([p.getX(k), p.getY(k), p.getZ(k)], i * 3); nor.set([n.getX(k), n.getY(k), n.getZ(k)], i * 3); col.set([c[0], c[1], c[2], part], i * 4); });
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.BufferAttribute(pos, 3)); o.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); o.setAttribute('aPart', new THREE.BufferAttribute(col, 4));
  return o;
}

const STONE = 0xa9a294, IRON = 0x24262a;

/**
 * Le aperture sono lisce: spalletta, infisso, vetro, tende e tapparelle li calcola lo shader, come se il muro fosse spesso.
 * Modellato resta solo cio' che sporge: persiane, davanzali, balconi, tende da sole.
 */
function build(type: T, near: boolean): THREE.BufferGeometry {
  const [w, h] = NOM[type], p: THREE.BufferGeometry[] = [];
  // la faccia dentro al muro non si vede mai; da lontano basta quella davanti
  const box = (a: number, b: number, d: number, x: number, y: number, z: number, c: number, part: P = P.Fisso, flat = !near) => p.push(piece(new THREE.BoxGeometry(a, b, d).translate(x, y, z), new THREE.Color(c), part, (n) => n > (flat ? 0.5 : -0.5)));
  /** Apertura nel muro: ante in larghezza, traversi, profondita' della spalletta. */
  const hole = (nx: number, ny: number, deep: number, a = w, b = h, y = 0) => p.push(piece(new THREE.PlaneGeometry(a, b).translate(0, y, 0.008), [nx, ny, deep], P.Vano, () => true));
  const sill = (over = 0.3, d = 0.14) => box(w + over, 0.07, d, 0, -h / 2 - 0.035, d / 2, STONE, P.Fisso, false);
  const frame = (t = 0.12) => { box(w + 2 * t, t, 0.045, 0, h / 2 + t / 2, 0.02, 0xffffff, P.Cornice); for (const s of [-1, 1]) box(t, h, 0.045, s * (w / 2 + t / 2), 0, 0.02, 0xffffff, P.Cornice); };
  const shutters = () => { for (const s of [-1, 1]) box(w * 0.5, h, 0.045, s * w * 0.76, 0, 0.07, 0xffffff, P.Persiana); };
  const rail = (rw: number, depth: number, slabColor: number, part: P = P.Fisso) => {
    box(rw, 0.15, depth, 0, -h / 2 - 0.06, depth / 2, slabColor, part, false);
    const plane = (g: THREE.BufferGeometry) => p.push(piece(g, new THREE.Color(IRON), P.Ringhiera, () => true));
    plane(new THREE.PlaneGeometry(rw, 1.0).translate(0, -h / 2 + 0.5, depth - 0.03));
    if (near) for (const s of [-1, 1]) { const g = new THREE.PlaneGeometry(depth, 1.0).rotateY(s * Math.PI / 2).translate(s * (rw / 2 - 0.02), -h / 2 + 0.5, depth / 2); plane(g); }
  };
  switch (type) {
    case T.Casa: hole(2, 3, 0.2); shutters(); frame(); sill(); break;
    case T.Liscia: hole(2, 2, 0.2); frame(0.14); sill(); break;
    case T.Moderna: hole(2, 1, 0.16); sill(0.08, 0.07); break;
    case T.Balcone: hole(2, 3, 0.22); shutters(); frame(); rail(2.0, 0.85, STONE); if (near) for (const s of [-1, 1]) box(0.14, 0.3, 0.6, s * 0.7, -h / 2 - 0.28, 0.3, STONE); break;
    case T.BalconeModerno: hole(2, 1, 0.16); rail(2.5, 1.15, 0xd6d3cc); break;
    case T.Loggia: hole(3, 1, 0.16, 2.5, 2.2); rail(w, 1.5, 0xffffff, P.Muro); break;
    case T.Vetrina: { hole(2, 1, 0.14);
      const g = new THREE.PlaneGeometry(w + 0.1, 1.05).rotateX(-0.62).translate(0, h / 2 - 0.28, 0.46); p.push(piece(g, new THREE.Color(1, 1, 1), P.Tenda, () => true));
      break; }
    case T.Insegna: p.push(piece(new THREE.BoxGeometry(w, h, 0.09).translate(0, 0, 0.045), [1, 1, 1], P.Insegna, (n) => n > (near ? -0.5 : 0.5))); break;
    case T.Porta: hole(2, 0, 0.24); frame(0.18); box(w + 0.3, 0.12, 0.35, 0, -h / 2 - 0.03, 0.17, STONE, P.Fisso, false); break;
    case T.Atrio: hole(2, 1, 0.35); box(w + 0.9, 0.12, 1.1, 0, h / 2 + 0.16, 0.55, 0xffffff, P.Muro, false); box(w + 0.2, 0.08, 0.7, 0, -h / 2 - 0.02, 0.35, STONE, P.Fisso, false); if (near) box(0.3, 0.42, 0.03, w / 2 + 0.32, 0.1, 0.015, 0x8f9699); break;
    case T.Garage: hole(1, 6, 0.18); break;
    case T.Piccola: hole(1, 1, 0.16); sill(0.08, 0.07); break;
    case T.Feritoia: hole(1, 1, 0.45); break;
    case T.Arco: { // finestra ad arco: strisce fino al colmo, poi i conci
      hole(2, 2, 0.35, w, h - w / 2, -w / 4);
      const n = 7;
      for (let i = 0; i < n; i++) { const y0 = (i / n) * (w / 2), hw = Math.sqrt(Math.max(0, (w / 2) ** 2 - y0 ** 2)); box(hw * 2, w / 2 / n, 0.02, 0, h / 2 - w / 2 + y0 + w / 4 / n, 0.0, 0x1b2329, P.Fisso, true); }
      if (near) for (let i = 0; i < 9; i++) { const a = (i / 8) * Math.PI, g = new THREE.BoxGeometry(0.24, 0.14, 0.08).translate(0, 0, 0.04).rotateZ(a + Math.PI / 2).translate(Math.cos(a) * (w / 2 + 0.06), h / 2 - w / 2 + Math.sin(a) * (w / 2 + 0.06), 0); p.push(piece(g, new THREE.Color(STONE), P.Fisso, (z) => z > -0.5)); }
      sill(); break;
    }
    case T.Orologio: { // orologio della torre civica
      const turn = (a: number, b: number, d: number, y: number, z: number, c: number, r: number) => p.push(piece(new THREE.BoxGeometry(a, b, d).translate(0, y, z).rotateZ(r), new THREE.Color(c), P.Fisso, (n) => n > -0.5));
      for (let i = 0; i < 12; i++) { const s = Math.PI / 12; turn(2 * 1.45 * Math.sin(s / 2) + 0.02, 2.9 * Math.cos(s / 2), 0.03, 0, 0.03, 0x4a4d50, i * s); turn(0.09, 0.3, 0.04, 1.18, 0.05, 0xe9dfc4, (i * Math.PI) / 6); }
      // lancette dritte sulle dodici: le gira lo shader con l'ora del gioco
      for (const [a, b, y, z, part] of [[0.12, 0.8, 0.36, 0.07, P.Ore], [0.09, 1.15, 0.52, 0.08, P.Minuti]] as const) p.push(piece(new THREE.BoxGeometry(a, b, 0.05).translate(0, y, z), new THREE.Color(0xe9dfc4), part, (n) => n > -0.5));
      break;
    }
    case T.Campane: box(w, h, 0.02, 0, 0, 0.02, 0x0d0c0b); box(w + 0.2, 0.14, 0.14, 0, -h / 2, 0.07, STONE); break;
  }
  const m = mergeGeometries(p);
  p.forEach((g) => g.dispose());
  return m;
}

const SIGN = { cols: 2, rows: 16, w: 512, h: 98 };
/** Tutte le insegne in un foglio. */
function signSheet() {
  const c = document.createElement('canvas'); c.width = SIGN.cols * SIGN.w; c.height = SIGN.rows * SIGN.h;
  const g = c.getContext('2d')!; g.textAlign = 'center'; g.textBaseline = 'middle';
  SHOPS.forEach(([name, bg, fg], i) => {
    const x = (i % SIGN.cols) * SIGN.w, y = Math.floor(i / SIGN.cols) * SIGN.h;
    g.fillStyle = bg; g.fillRect(x, y, SIGN.w, SIGN.h); g.fillStyle = fg; g.font = `${i % 3 === 1 ? 'italic 600' : '600'} ${i % 4 === 2 ? 50 : 56}px ${i % 3 === 0 ? 'Jost, Arial, sans-serif' : i % 3 === 1 ? 'Georgia, "Times New Roman", serif' : 'Arial, sans-serif'}`;
    g.fillText(i % 5 === 0 ? name.toUpperCase() : name, x + SIGN.w / 2, y + SIGN.h * 0.53, SIGN.w - 40);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = false;
  return t;
}

const VERTEX_PARS = `
  attribute vec4 aPart,aInst,aWall; uniform vec2 uClock; varying vec4 vP,vI,vM; varying vec2 vL,vS; varying vec3 vT;`;
const VERTEX = `
  vP=aPart; vI=aInst; vM=aWall; float pt=aPart.a, code=aWall.a, trim=mod(floor(code/16.),4.);
  // qualche persiana e' chiusa
  if(pt>.5&&pt<1.5&&fract(aInst.a*13.7)<.14) transformed.x-=sign(position.x)*.505;
  if(pt>7.5){ float t=pt<8.5?uClock.x:uClock.y, c=cos(t), s=sin(t); transformed.xy=vec2(c*transformed.x+s*transformed.y,c*transformed.y-s*transformed.x); }
  // cornici e tende da sole solo dove ci sono: altrove il pezzo si ritira nel muro
  if(pt>4.5&&pt<5.5&&trim<.5) transformed.z=-.2;
  if(pt>5.5&&pt<6.5&&mod(floor(code/256.),2.)<.5) transformed=vec3(0.,0.,-.2);
  vec3 sx=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),1.); vL=transformed.xy*sx.xy;
  { vec3 o=(instanceMatrix*vec4(transformed,1.)).xyz, V=o-cameraPosition; vT=vec3(dot(V,instanceMatrix[0].xyz/sx.x),V.y,dot(V,instanceMatrix[2].xyz)); }`;

const FRAGMENT_PARS = `
  varying vec4 vP,vI,vM; varying vec2 vL,vS; varying vec3 vT; uniform float uNight,uAwake; uniform sampler2D uSigns; float gGlass,gLit; vec3 gGlow;
  float h1(float p){ return fract(sin(p*91.345)*47453.5453); }`;

/** Vano: si prosegue il raggio dentro il muro fino all'infisso, poi oltre il vetro fino a tende e stanza. */
const HOLE = `
  { vec2 H=vH*.5, q0=vL-vO; float deep=vP.b, s=floor(vI.a*2048.+.5)/2048., code=floor(vM.a+.5), style=mod(code,16.), blind=mod(floor(code/64.),4.);
    vec3 V=normalize(vT); float k=1./max(-V.z,.12), aa=max(fwidth(vL.x)+fwidth(vL.y),.002);
    vec2 q=q0+V.xy*deep*k, over=abs(q)-H; vec3 wall=vM.rgb;
    float kind=vType;
    if(max(over.x,over.y)>0.){ // spalletta: scura sotto l'architrave, chiara sul davanzale
      float depth=over.x>over.y?(abs(q0.x-q.x)>1e-4?(H.x-abs(q0.x)*sign(q0.x*q.x))/abs(q.x-q0.x):1.):.6;
      float l=over.y>over.x?(q.y>0.?.34:.92):.62; diffuseColor.rgb=wall*l*mix(1.,.75,clamp(depth,0.,1.));
      gGlass=0.;
    } else {
      vec2 n=vP.rg, e=H-abs(q); float bar=kind==4.?.045:.052;
      float fr=1.-smoothstep(bar-aa*.5,bar+aa*.5,min(e.x,e.y));
      vec2 cell=(q+H)/(2.*H)*max(n,vec2(1.)), l=abs(fract(cell+.5)-.5)/max(n,vec2(1.))*2.*H, in2=step(vec2(.5),cell)*step(cell,max(n,vec2(1.))-.5);
      fr=max(fr,in2.x*(1.-smoothstep(.034,.034+aa,l.x))); if(n.y>1.5) fr=max(fr,in2.y*(1.-smoothstep(.013,.013+aa,l.y))*step(aa,.03));
      vec3 wood=style<.5?vec3(.80,.79,.76):style<1.5?vec3(.74,.75,.75):style<2.5?vec3(.23,.13,.075):style<3.5?vec3(.055,.058,.062):vec3(.36,.37,.38);
      float shade=mix(.42,1.,smoothstep(0.,.55,H.y-q.y)); // ombra dell'architrave
      if(kind==5.){ // portone: due ante a riquadri
        vec2 d=vec2(abs(q.x)-H.x*.5,q.y); float pan=step(abs(d.x),H.x*.34)*step(.14,abs(abs(d.y)-H.y*.02))*step(abs(d.y),H.y*.86);
        vec3 leaf=h1(s)<.5?vec3(.19,.105,.055):h1(s)<.75?vec3(.085,.12,.09):vec3(.14,.10,.08);
        diffuseColor.rgb=leaf*(.8+.35*pan)*(1.-.6*(1.-smoothstep(.006,.006+aa,abs(q.x))))*shade; gGlass=0.;
      } else if(kind==12.){ // serranda del garage
        diffuseColor.rgb=mix(vec3(.62,.62,.60),vec3(.34,.36,.37),step(.5,h1(s)))*(.82+.18*smoothstep(.1,.3,abs(fract((q.y+H.y)*4.2)-.5)*2.))*shade; gGlass=0.;
      } else {
        float drop=0.; if(blind>.5&&kind!=13.){ float r=h1(s+.31); drop=r<.42?0.:r<.60?.28:r<.74?.55:r<.86?.12:1.; }
        float down=step(1.-(q.y+H.y)/(2.*H.y),drop-.001)*step(1.,blind);
        // vetro: dentro c'e' una stanza buia, a volte con le tende
        vec2 r=q+V.xy*2.6*k, cu=q+V.xy*.10*k; vec3 room=mix(vec3(.020,.019,.018),vec3(.055,.050,.043),smoothstep(-H.y*2.,H.y*1.2,r.y))*(.6+.8*h1(floor(r.x*.8)+s*37.));
        float c=h1(s+.77), fold=.80+.20*sin(cu.x*70.+3.*sin(cu.x*9.)); vec3 cloth=mix(vec3(.55,.53,.48),vec3(.62,.55,.42),h1(s+.2))*fold*.62;
        float hung=c<.30?0.:c<.62?step(H.x*mix(.38,.72,h1(s+.5)),abs(cu.x)):c<.84?.78:step(cu.y,H.y*.1)*.8;
        if(kind==4.){ // vetrina: fondale chiaro, ripiani e merce
          vec2 sh=q+V.xy*.9*k; float row=floor((sh.y+H.y)/.55), col=floor(sh.x*3.1); float g=h1(row*7.+col*3.+s*91.);
          vec3 goods=mix(vec3(.42+.4*g),.5+.5*cos(6.283*(vec3(0.,.12,.27)+g*3.7)),.42); float it=step(abs(fract(sh.x*3.1)-.5),.33)*step(fract((sh.y+H.y)/.55),.2+.55*g)*step(sh.y,H.y*.35);
          room=mix(vec3(.17,.155,.13)*(.55+.5*smoothstep(-H.y,H.y,sh.y)),goods*vec3(.20,.17,.15)+.03,it); hung=0.;
        } else if(kind==13.){ room=vec3(.11,.10,.09)*(.6+.6*smoothstep(-H.y,H.y,r.y)); hung=0.; }
        vec3 inside=mix(room,cloth*.55,hung);
        vec3 roll=mix(vec3(.60,.585,.55),vec3(.40,.385,.36),step(.6,h1(s+.9)))*mix(1.,.72+.28*smoothstep(.15,.5,abs(fract(q.y/.055)-.5)*2.),step(aa,.03));
        diffuseColor.rgb=mix(mix(inside,roll*shade,down),wood*shade,fr); gGlass=(1.-fr)*(1.-down);
        float on=kind==4.||kind==13.?.85:step(h1(s+.13),uAwake); gLit=gGlass*on;
        gGlow=mix(room*5.,cloth*1.25,hung)*mix(vec3(1.,.66,.34),vec3(1.,.84,.62),h1(s+.4));
      }
    }
  }`;

interface Tile { key: string; mesh: THREE.InstancedMesh; x: number; z: number; small: boolean }
interface Store { key: string; x: number; z: number; mats: Float32Array; inst: Float32Array; wall: Float32Array }

/** Aperture che da lontano non si distinguono: si risparmia una chiamata di disegno per tassello. */
const SMALL = new Set([T.Piccola, T.Feritoia, T.Insegna, T.Porta, T.Garage, T.Atrio]);
/** Aperture con ringhiera a tondini. */
const RAILED = new Set([T.Balcone, T.BalconeModerno, T.Loggia]);

/** Aperture delle facciate: versione semplice sempre presente, versione modellata solo attorno al giocatore. */
export class Windows {
  readonly group = new THREE.Group();
  count = 0;
  readonly night = { value: 0 };
  /** Quota di stanze con la luce accesa: cala a notte fonda, risale prima dell'alba. */
  readonly awake = { value: 0.4 };
  /** Angoli delle lancette della torre civica: ore e minuti, in senso orario da mezzogiorno. */
  readonly hands = { value: new THREE.Vector2() };
  /** Vetrine: di sera rischiarano il marciapiede davanti. */
  readonly shops: Glow[] = [];
  private sets: Tile[] = [];
  private readonly geo = NOM.map((_, t) => [build(t, true), build(t, false)] as const);
  private readonly materials: THREE.MeshStandardMaterial[];
  private readonly all = NOM.map(() => [] as Store[]);
  private near: THREE.InstancedMesh[] = [];
  private readonly last = new THREE.Vector2(1e9, 0);

  constructor() {
    const signs = { value: signSheet() };
    this.materials = NOM.map(([w, h], t) => this.material(t, w, h, signs));
  }

  private material(type: T, w: number, h: number, signs: { value: THREE.Texture }) {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.8, alphaToCoverage: RAILED.has(type), side: type === T.Vetrina || type === T.Balcone || type === T.BalconeModerno || type === T.Loggia ? THREE.DoubleSide : THREE.FrontSide });
    // il vano di loggia e arco e' piu' piccolo del pezzo: misura e centro sono propri
    const [hw, hh, oy] = type === T.Loggia ? [2.5, 2.2, 0] : type === T.Arco ? [w, h - w / 2, -w / 4] : [w, h, 0], f = (v: number) => v.toFixed(4);
    m.customProgramCacheKey = () => `apertura-${type}`;
    m.onBeforeCompile = (s) => {
      s.uniforms.uNight = this.night; s.uniforms.uAwake = this.awake; s.uniforms.uClock = this.hands; s.uniforms.uSigns = signs;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${VERTEX_PARS} varying vec2 vH,vO;`).replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX} vH=vec2(${f(hw)},${f(hh)})*sx.xy; vO=vec2(0.,${f(oy)})*sx.xy; vS=position.xy;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${FRAGMENT_PARS} varying vec2 vH,vO; const float vType=${type}.;`)
        .replace('#include <color_fragment>', `
          float pt=floor(vP.a+.5); gGlass=0.; gLit=0.; gGlow=vec3(0.);
          if(pt==2.) ${HOLE}
          else if(pt==3.){ // ringhiera: tondini e corrimano
            // la quota di pixel coperta dai tondini va all'antialiasing: da lontano diventano un velo uniforme invece di sfarfallare
            float y=vL.y+vH.y*.5, fy=max(fwidth(y),1e-4), fx=max(fwidth(vBar)/.115,1e-4), d=abs(fract(vBar/.115)-.5);
            float top=max(smoothstep(-fy,fy,y-.94),smoothstep(-fy,fy,.05-y)), bars=mix(1.-smoothstep(.10-fx*.5,.10+fx*.5,d),.24,smoothstep(.35,.8,fx));
            diffuseColor.a=max(top,bars); if(diffuseColor.a<.02) discard; diffuseColor.rgb=vP.rgb;
          } else if(pt==1.){ // persiana: telaio e lamelle
            vec2 a=vec2(abs(abs(vS.x)-${f(w * 0.76)}),abs(vS.y)); float fw2=fwidth(vL.y), lam=smoothstep(.1,.6,fract(vL.y/.058)); float edge=max(step(${f(w * 0.2)},a.x),step(${f(h / 2 - 0.07)},a.y)); edge=max(edge,step(a.y,.035));
            diffuseColor.rgb=vI.rgb*mix(mix(.62+.5*lam,.88,smoothstep(.02,.05,fw2)),1.05,edge);
          } else if(pt==4.){ float i=mod(floor(vM.a+.5),64.); vec2 u=vec2(vS.x/${f(w)}+.5,.5-vS.y/${f(h)}); u=clamp(u,.005,.995); u=(u+vec2(mod(i,${SIGN.cols}.),floor(i/${SIGN.cols}.)))/vec2(${SIGN.cols}.,${SIGN.rows}.); diffuseColor.rgb=texture2D(uSigns,u).rgb; gLit=1.; gGlow=diffuseColor.rgb*.55; }
          else if(pt==5.) diffuseColor.rgb=mod(floor((vM.a+.5)/16.),4.)>1.5?vec3(.42,.39,.34):min(vM.rgb*1.18+.02,vec3(.92));
          else if(pt==6.){ float st=step(.5,fract(vL.x/.36)); diffuseColor.rgb=mix(vI.rgb,mix(vec3(.80,.78,.72),vI.rgb,step(.6,fract(floor(vI.a*2048.+.5)*.0137))),st)*(gl_FrontFacing?1.:.55); }
          else if(pt==7.) diffuseColor.rgb=mix(vM.rgb,vec3(.72,.71,.69),.55);
          else diffuseColor.rgb*=vP.rgb;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.06,gGlass);')
        // il vetro delle case riflette il cielo piu' di una superficie qualsiasi
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor=mix(material.specularColor,vec3(.13),gGlass); material.specularColorBlended=mix(material.specularColorBlended,vec3(.13),gGlass);')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gGlow*gLit*(uNight*1.5+.12);');
      s.vertexShader = s.vertexShader.replace('varying vec2 vH,vO;', 'varying vec2 vH,vO; varying float vBar;').replace('vS=position.xy;', 'vS=position.xy; vBar=abs(normal.x)>.5?position.z:vL.x;');
      s.fragmentShader = s.fragmentShader.replace('varying vec2 vH,vO;', 'varying vec2 vH,vO; varying float vBar;');
    };
    return m;
  }

  /** Aperture di un tassello col centro in (x, z). `glow`: dove annotare le vetrine, se non fra quelle della citta'. */
  add(raw: ArrayBuffer, x: number, z: number, key = 'citta', glow = this.shops) {
    const v = new DataView(raw), n = raw.byteLength / STRIDE, by = NOM.map(() => [] as number[]);
    for (let i = 0; i < n; i++) if (!cut(v.getFloat32(i * STRIDE, true), v.getFloat32(i * STRIDE + 8, true))) by[v.getUint8(i * STRIDE + 28)].push(i * STRIDE);
    this.count += n;
    const m = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(), c = new THREE.Color();
    by.forEach((list, t) => {
      if (!list.length) return;
      const s: Store = { key, x, z, mats: new Float32Array(list.length * 16), inst: new Float32Array(list.length * 4), wall: new Float32Array(list.length * 4) };
      list.forEach((o, i) => {
        const f = (k: number) => v.getFloat32(o + k * 4, true), seed = v.getUint8(o + 29), code = v.getUint16(o + 30, true);
        const tint = t === T.Vetrina ? AWNINGS[code & 3] : SHUTTERS[(seed & 7) % SHUTTERS.length];
        Z.set(f(3), 0, f(4)).normalize();
        X.crossVectors(Y, Z);
        if (t === T.Vetrina) { const y = f(1), low = y - f(6) / 2; glow.push({ x: f(0) + Z.x * 0.3, y: y + 0.2, z: f(2) + Z.z * 0.3, ground: Math.min(low, y - 1), power: 4 * f(5) / 2.3, reach: 8, face: [Z.x, Z.z] }); }
        m.makeBasis(X.clone().multiplyScalar(f(5) / NOM[t][0]), Y.clone().multiplyScalar(f(6) / NOM[t][1]), Z);
        m.setPosition(f(0) + Z.x * 0.01, f(1), f(2) + Z.z * 0.01);
        m.toArray(s.mats, i * 16);
        // il seme tiene conto della posizione: due finestre vicine non si somigliano per forza
        s.inst.set([tint.r, tint.g, tint.b, ((seed >> 3) + 0.5) / 32 + (((f(0) * 7.3 + f(1) * 3.1 + f(2) * 5.7) % 1) + 1) % 1 / 33], i * 4);
        c.setRGB(v.getUint8(o + 32) / 255, v.getUint8(o + 33) / 255, v.getUint8(o + 34) / 255, THREE.SRGBColorSpace);
        s.wall.set([c.r, c.g, c.b, code], i * 4);
      });
      const mesh = this.make(t, false, s, list.length);
      mesh.computeBoundingSphere();
      this.sets.push({ key, mesh, x, z, small: SMALL.has(t) });
      this.all[t].push(s);
    });
  }

  /** Toglie le aperture di un tassello che si scarica. */
  remove(key: string) {
    for (const s of this.sets) if (s.key === key) { this.group.remove(s.mesh); s.mesh.dispose(); for (const k of ['position', 'normal', 'aPart']) s.mesh.geometry.deleteAttribute(k); s.mesh.geometry.dispose(); } // le forme sono in comune: si libera solo cio' che e' del tassello
    this.sets = this.sets.filter((s) => s.key !== key);
    this.all.forEach((l, t) => { this.all[t] = l.filter((s) => s.key !== key); });
    this.last.set(1e9, 0);
  }

  /** Aperture di tutte le facciate, per chi deve appoggiarsi a un muro senza coprirle. */
  openings(): Opening[] {
    return this.all.flatMap((sets, t) => sets.flatMap(({ mats: m }) => Array.from({ length: m.length / 16 }, (_, i) => { const o = i * 16; return { x: m[o + 12], y: m[o + 13], z: m[o + 14], w: Math.hypot(m[o], m[o + 2]) * NOM[t][0], h: m[o + 5] * NOM[t][1], nx: m[o + 8], nz: m[o + 10] }; })));
  }

  private make(t: T, near: boolean, s: Pick<Store, 'mats' | 'inst' | 'wall'>, n: number) {
    const geo = new THREE.BufferGeometry(), g = this.geo[t][near ? 0 : 1];
    for (const k of ['position', 'normal', 'aPart']) geo.setAttribute(k, g.getAttribute(k));
    geo.setAttribute('aInst', new THREE.InstancedBufferAttribute(s.inst, 4)); geo.setAttribute('aWall', new THREE.InstancedBufferAttribute(s.wall, 4));
    const mesh = new THREE.InstancedMesh(geo, this.materials[t], 0);
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(s.mats, 16);
    mesh.count = n;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  update(x: number, z: number, near: number, far: number) {
    for (const s of this.sets) s.mesh.visible = Math.hypot(Math.max(Math.abs(s.x - x) - 125, 0), Math.max(Math.abs(s.z - z) - 125, 0)) < (s.small ? Math.min(far, 300) : far);
    if (!this.near.length) {
      this.near = NOM.map((_, t) => {
        const m = this.make(t, true, { mats: new Float32Array(CAP * 16), inst: new Float32Array(CAP * 4), wall: new Float32Array(CAP * 4) }, 0);
        m.frustumCulled = false;
        m.castShadow = [T.Balcone, T.BalconeModerno, T.Loggia, T.Vetrina, T.Atrio].includes(t);
        return m;
      });
    }
    if (Math.hypot(this.last.x - x, this.last.y - z) < 6) return;
    this.last.set(x, z);
    this.near.forEach((m, t) => {
      const M = m.instanceMatrix.array as Float32Array, inst = m.geometry.getAttribute('aInst') as THREE.InstancedBufferAttribute, wall = m.geometry.getAttribute('aWall') as THREE.InstancedBufferAttribute;
      let n = 0;
      for (const a of this.all[t]) if (Math.max(Math.abs(a.x - x), Math.abs(a.z - z)) < near + 160) for (let i = 0; i < a.mats.length && n < CAP; i += 16) {
        if ((a.mats[i + 12] - x) ** 2 + (a.mats[i + 14] - z) ** 2 > near * near) continue;
        M.set(a.mats.subarray(i, i + 16), n * 16);
        (inst.array as Float32Array).set(a.inst.subarray(i / 4, i / 4 + 4), n * 4); (wall.array as Float32Array).set(a.wall.subarray(i / 4, i / 4 + 4), n * 4);
        n++;
      }
      m.count = n;
      m.instanceMatrix.needsUpdate = inst.needsUpdate = wall.needsUpdate = true;
    });
  }
}
