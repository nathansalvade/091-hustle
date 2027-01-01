import * as THREE from 'three';
import type { Detail } from './detail';
import { WALK_GLSL } from './streets';

/** Texture di un tassello: ortofoto, distanze dai bordi di asfalto, pietra, prato e di marciapiedi, piazzali, edifici. */
export interface Coat { base: THREE.Texture; mask: THREE.Texture; mask2: THREE.Texture; rect: THREE.Vector4; /** bosco, roccia e ghiaia, e foto da lontano: solo fuori citta' */ wild?: THREE.Texture; photo?: THREE.Texture }

/**
 * Dove finiscono gli alberi, il terreno si alza dell'altezza misurata della chioma: il bosco lontano resta un bosco.
 * `uStand` e' la stessa fascia delle piante (centro x e z, inizio, fine): dove l'una cala, l'altra sale.
 */
export const CANOPY = 'transformed.y+=aCan*.2*smoothstep(uStand.w-70.,uStand.w+10.,distance((modelMatrix*vec4(position,1.)).xz,uStand.xy));';

/** Suoli della montagna: lettiera del bosco, pietrisco dei fiumi, gneiss a banchi. */
const WILD = `
  vec3 litter(vec2 p, vec3 tint, vec4 g1, vec4 g2, vec4 g3, float near){
    vec3 leaf=mix(vec3(.115,.083,.048),vec3(.070,.078,.034),smoothstep(.42,.68,g2.a+(g3.a-.5)*.7));
    return mix(tint*.62,leaf*(.55+1.1*mix(.5,g1.r,near))*(.75+.5*g2.b),.72); }
  vec3 pebbles(vec2 p, vec2 dx, vec2 dy, vec3 tint, sampler2D road, vec4 g2, float near){
    // ciottoli di due misure, ognuno spostato nella sua cella: niente file ne' scacchiere
    float best=0., tone=0., px=length(dx)+length(dy);
    for(int k=0;k<2;k++){ float m=k==0?2.3:5.1; vec2 q=(k==0?p:p.yx*mat2(.8,.6,-.6,.8))*m, i=floor(q), f=fract(q)-.5; float h=fract(sin(dot(i,vec2(12.9898,78.233)))*43758.5453), g=fract(h*57.31), a=h*6.28;
      f-=(vec2(h,g)-.5)*.5; f=vec2(cos(a)*f.x+sin(a)*f.y,(cos(a)*f.y-sin(a)*f.x)*(1.2+.6*g)); float s=(1.-smoothstep(.16+.10*g,.24+.12*g,length(f)))*step(.25,g)*(1.-smoothstep(.12,.4,px*m)); if(s>best){ best=s; tone=h; } }
    vec4 fine=textureGrad(road,p*.55,dx*.55,dy*.55);
    return mix(tint,vec3(.40,.39,.365),.45)*mix(1.,mix(.46+fine.r*.80,.72+.62*tone,best),near)*(.82+.32*g2.b); }
  vec3 cliff(vec3 w, vec3 n, vec3 tint, sampler2D grain, vec4 g2, float near){
    // banchi inclinati, come le lastre di gneiss della Verzasca
    float side=dot(w.xz,vec2(-n.z,n.x)/max(length(n.xz),.05)), s=w.y*.8+side*.16; vec4 a=texture2D(grain,vec2(side*.013,s*.034)+g2.ab*.03), b=texture2D(grain,vec2(side*.11,s*.31)+a.ab*.12);
    float crack=smoothstep(.60,.82,b.b)*.38*near+smoothstep(.62,.85,a.b)*.22;
    vec3 stone=mix(vec3(.27,.265,.25),vec3(.17,.175,.15),smoothstep(.45,.7,a.a));
    return mix(tint*.95,stone,.42)*(.74+.40*a.r+.45*(b.r-.5)*near)*(1.-crack)*(.85+.3*g2.b); }`;

/**
 * Sulle pareti la foto, presa dall'alto, si stirerebbe in strisce: resta il suo colore medio (`lod`), con una trama proiettata di
 * lato. La pendenza e' quella disegnata davvero, chiome alzate comprese; `wood` dice dove c'e' bosco e non roccia nuda.
 */
export const CRAG = `
  vec3 crag(sampler2D photo, vec2 uv, float lod, vec3 tint, vec3 w, float wood, float dist, sampler2D grain){
    vec3 n=abs(normalize(cross(dFdx(w),dFdy(w)))); float steep=smoothstep(.66,.36,n.y); if(steep<=0.) return tint;
    vec3 soft=textureLod(photo,uv,lod).rgb; float side=n.x/(n.x+n.z+1e-4), calm=1.-.6*smoothstep(900.,5000.,dist), near=1.-smoothstep(150.,900.,dist);
    vec4 wide=mix(texture2D(grain,w.xy*vec2(.0061,.0038)),texture2D(grain,w.zy*vec2(.0061,.0038)),side), fine=mix(texture2D(grain,w.xy*vec2(.031,.019)),texture2D(grain,w.zy*vec2(.031,.019)),side), tiny=mix(texture2D(grain,w.xy*.17),texture2D(grain,w.zy*.17),side);
    float bare=smoothstep(.42,.62,wide.a*.55+fine.r*.45+(.5-n.y)*.35)*(1.-wood), rough=mix(1.,(.62+.5*fine.r+.28*fine.a)*mix(1.,.7+.6*tiny.r,near),calm);
    return mix(tint,mix(soft*mix(.92,.8,wood),mix(soft,vec3(dot(soft,vec3(.34)))*1.25+.035,.72),bare)*rough,steep); }`;

/** Suolo a piu' materiali: li sceglie dalle maschere, li tinge con l'ortofoto e aggiunge la grana solo da vicino. */
export function groundMaterial(d: Detail, c: Coat, stand?: { value: THREE.Vector4 }) {
  const m = new THREE.MeshStandardMaterial({ map: c.base, roughness: 0.95, metalness: 0 });
  const u: Record<string, THREE.IUniform> = {
    uMask: { value: c.mask }, uMask2: { value: c.mask2 }, uRect: { value: c.rect },
    uGrain: { value: d.grain }, uStoneN: { value: d.normal }, uRoad: { value: d.road }, uTurf: { value: d.turf },
  };
  if (c.wild && stand) { m.defines = { ...m.defines, WILD: '' }; u.uWild = { value: c.wild }; u.uPhoto = { value: c.photo }; u.uStand = stand; }
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;\n#ifdef WILD\nattribute float aCan; uniform vec4 uStand;\n#endif')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n#ifdef WILD\n${CANOPY}\n#endif\nvW=(modelMatrix*vec4(transformed,1.)).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; uniform sampler2D uMask,uMask2,uGrain,uStoneN,uRoad,uTurf; uniform vec4 uRect; float gStone,gF,gTurf; ${WALK_GLSL}
#ifdef WILD\nuniform sampler2D uWild,uPhoto; uniform vec4 uStand; float gRock; ${WILD}${CRAG}\n#endif`)
      .replace('#include <map_fragment>', `
      vec2 muv=uRect.xy+vMapUv*uRect.zw; vec3 tint=texture2D(map,muv).rgb;
      // le maschere sono distanze dai bordi in metri (positive dentro): il taglio resta netto anche da vicino
      vec3 A=(texture2D(uMask,muv).rgb-.50196)*4., B=(texture2D(uMask2,muv).rgb-.50196)*4.;
      float dist=length(vW-cameraPosition), px=max(length(fwidth(vW.xz))*.8,.02);
      gF=1.-smoothstep(25.,110.,dist); float mid=1.-smoothstep(60.,260.,dist);
      vec4 g1=texture2D(uGrain,vW.xz*.42), g2=texture2D(uGrain,vW.xz*.071+.3), g3=texture2D(uGrain,vW.xz*.013);
      vec4 r1=texture2D(uRoad,vW.xz*.23), r2=texture2D(uRoad,vW.xz*.061+.37);
      float macro=.86+.28*g3.a, lum=dot(tint,vec3(.3,.5,.2));
      // cortili e piazzali: asfalto vecchio e cemento, col colore vero dell'ortofoto
      vec3 col=mix(tint,vec3(lum),.25)*mix(1.,.55+r1.r*.95,.7*gF)*(.82+.34*r2.b)*(1.-.35*r1.g*gF)*.66;
      float wT=smoothstep(-px-.05,px+.05,A.b+(g1.b-.45)*.5*gF); gTurf=wT;
      // le trame costano: ognuna si legge solo dove quel materiale c'e' davvero
      vec2 dx=dFdx(vW.xz), dy=dFdy(vW.xz);
      if(wT>0.){ vec3 turf=textureGrad(uTurf,vW.xz*.34,dx*.34,dy*.34).rgb, turf2=textureGrad(uTurf,vW.zx*.113+.2,dx.yx*.113,dy.yx*.113).rgb;
      col=mix(col,tint*mix(vec3(1.),turf*turf2*vec3(16.,11.,26.),.78*gF+.10*mid)*(.70+.5*g3.a)*.95,wT); }
      float wP=smoothstep(-px,px,B.g);
      col=mix(col,mix(tint,vec3(lum),.35)*mix(1.,.6+r1.r*.85,.7*gF)*(.86+.26*r2.b)*.74,wP);
      gStone=smoothstep(-px,px,A.g);
      if(gStone>0.) col=mix(col,tint*mix(1.,textureGrad(uGrain,vW.xz*.36,dx*.36,dy*.36).g*1.9,.85*gF)*macro*.74,gStone);
      float wW=smoothstep(-px,px,B.r); if(wW>0.) col=mix(col,walkColor(vW.xz,dx,dy,uRoad,uGrain,gF),wW);
      // asfalto: tinta neutra, chiazze, crepe sigillate, sporco lungo i bordi
      float wA=smoothstep(-px,px,A.r); vec3 asp=mix(vec3(lum),tint,.35)*.62;
      asp*=mix(1.,.52+r1.r,.8*gF)*(.80+.40*r2.b)*(.90+.2*g3.a)*(1.-.55*r1.g*mix(.35,1.,g3.a)*mid);
      asp*=mix(.74,1.,smoothstep(0.,.55,A.r+(g1.a-.5)*.3));
      col=mix(col,asp,wA);
      vec3 wn=inverseTransformDirection(normalize(vNormal),viewMatrix);
      #ifdef WILD
      // boschi, rocce e ghiaie della valle: coprono cio' che non e' costruito
      vec3 wild=texture2D(uWild,muv).rgb; float free=(1.-wA)*(1.-gStone)*(1.-wW)*(1.-wP)*smoothstep(-.4,.4,-B.b);
      float leafy=smoothstep(.35,.65,wild.r+(g2.b-.5)*.5)*free, bank=smoothstep(.3,.6,wild.b+(g1.b-.5)*.35)*free, natural=smoothstep(.4,1.6,-A.r);
      gRock=clamp(smoothstep(.35,.7,wild.g+(g2.a-.5)*.4)+(1.-smoothstep(.60,.74,wn.y+(g2.b-.5)*.12))*natural,0.,1.)*free;
      if(leafy>0.) col=mix(col,litter(vW.xz,tint,g1,g2,g3,gF),leafy*mix(.25,.92,mid));
      if(bank>0.) col=mix(col,pebbles(vW.xz,dx,dy,tint,uRoad,g2,gF),bank);
      if(gRock>0.) col=mix(col,cliff(vW,wn,tint,uGrain,g2,gF),gRock);
      gTurf*=1.-max(gRock,bank);
      // dove finiscono gli alberi comincia la foto, la stessa del paesaggio attorno
      float away=smoothstep(uStand.w-110.,uStand.w,distance(vW.xz,uStand.xy)); if(away>0.) col=mix(col,crag(uPhoto,muv,2.2,texture2D(uPhoto,muv).rgb,vW,leafy,distance(vW,cameraPosition),uGrain)*.92,away*free*.9);
      #endif
      // scarpate troppo ripide per un pavimento: muro di sostegno in pietra, proiettato di lato perche' la trama non si stiri
      float steep=(1.-smoothstep(.62,.8,wn.y))*(1.-wT*smoothstep(.35,.55,wn.y));
      #ifdef WILD
      steep*=1.-max(gRock,max(leafy,natural*step(.5,wild.r+wild.g+wild.b)));
      #endif
      if(steep>0.) col=mix(col,wallStone(vW,wn,uRoad,g3.a),steep);
      // piede dei muri: meno cielo, piu' polvere
      col*=mix(.66,1.,smoothstep(-.1,1.5,-B.b));
      diffuseColor.rgb*=col;`)
      .replace('#include <normal_fragment_maps>', `
      if(gF>0.&&gStone+gTurf>0.){ vec3 sn=textureGrad(uStoneN,vW.xz*.36,dx*.36,dy*.36).xyz*2.-1.;
      normal=normalize(normal+(viewMatrix*vec4(sn.x,0.,sn.y,0.)).xyz*gStone*gF*.8+(viewMatrix*vec4(g1.b-.45,0.,g1.r-.55,0.)).xyz*gTurf*gF*.9); }
      #ifdef WILD
      if(gRock>0.) normal=normalize(normal+(viewMatrix*vec4((g2.b-.5)*1.6+(g1.b-.5)*1.1*gF,(g1.a-.5)*.7,(g2.r-.5)*1.6+(g1.r-.5)*1.1*gF,0.)).xyz*gRock*mid*.75);
      #endif`);
  };
  return m;
}
