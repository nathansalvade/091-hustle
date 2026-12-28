import * as THREE from 'three';
import type { Detail } from './detail';

/** Finiture murarie: il numero viaggia nel quarto canale del colore. `INDOOR` si somma sotto una soletta, dove la luce del cielo non arriva. */
export const FINISH = { plain: 0, concrete: 1, brick: 2, ashlar: 3, plaster: 4, rubble: 5, cobble: 6, zinc: 7, paving: 8 } as const;
export const INDOOR = 10;

/** Muri modellati a mano: corsi, giunti e casseforme calcolati nello spazio del mondo, sfumati quando non si distinguono piu'. */
export function masonryMaterial(d: Detail) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.88 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uGrain: { value: d.grain } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; varying vec4 vC; varying vec3 vW,vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvC=aCol; vW=(modelMatrix*vec4(position,1.)).xyz; vWN=mat3(modelMatrix)*normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vC; varying vec3 vW,vWN; uniform sampler2D uGrain; float gIn;
      float hash1(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      // 1 sul giunto di una griglia larga 'c' con fuga 'w', sfumata dove la fuga e' piu' stretta di un pixel
      float seam(float v,float c,float w,float e){ float f=abs(fract(v/c+.5)-.5)*c; return (1.-smoothstep(w*.5,w*.5+e,f))*clamp(w*1.6/e,0.,1.); }`)
      .replace('#include <color_fragment>', `
        float k=floor(vC.a+.5); gIn=step(9.5,k); k-=gIn*10.;
        vec3 n=normalize(vWN); bool flat_=abs(n.y)>.7; vec2 t=normalize(vec2(-n.z,n.x)+1e-5), q=flat_?vW.xz:vec2(dot(vW.xz,t),vW.y);
        vec2 e2=fwidth(q); float ex=max(e2.x,1e-4), ey=max(e2.y,1e-4), fd=1.-smoothstep(12.,60.,length(vW-cameraPosition));
        vec4 g=texture2D(uGrain,q*.6), big=texture2D(uGrain,q*vec2(.07,.05)+.3), run=texture2D(uGrain,vec2(q.x*.8,q.y*.035));
        vec3 c=vC.rgb; float tone=mix(1.,.86+g.r*.28,fd)*(.92+.16*big.a);
        if(k==1.&&!flat_){ // calcestruzzo a vista: casseri 2,5 x 1,25 m, tiranti, colature
          float j=max(seam(q.x,2.5,.018,ex),seam(q.y,1.25,.018,ey)); vec2 h=abs(fract(q/vec2(1.25,.625))-.5)*vec2(1.25,.625); float hole=1.-smoothstep(.022,.022+max(ex,ey),length(h)); hole*=clamp(.05/max(ex,ey),0.,1.);
          tone*=(1.-.32*j)*(1.-.45*hole)*(1.-.16*smoothstep(.5,.9,run.b))*(.95+.1*hash1(floor(q/vec2(2.5,1.25)))); }
        else if(k==2.&&!flat_){ // mattone faccia a vista
          float row=floor(q.y/.077); vec2 b=vec2(q.x/.25+.5*mod(row,2.),row); float j=max(seam(q.y,.077,.011,ey),seam(b.x*.25+.125,.25,.011,ex));
          float near=clamp(.05/max(ex,ey),0.,1.); tone*=mix(1.,.80+.4*hash1(floor(b)),near); c=mix(c,vec3(.50,.40,.34),j*.75); }
        else if(k==3.&&!flat_){ // bugnato di gneiss: corsi da 48 cm sfalsati, fughe profonde
          float row=floor(q.y/.48); float x=q.x+.65*mod(row,2.); float jy=seam(q.y,.48,.05,ey), jx=seam(x,1.3,.04,ex), edge=smoothstep(.40,.47,fract(q.y/.48+.5)*.5+.0);
          tone*=(1.-.55*max(jy,jx))*(.93+.14*hash1(vec2(floor(x/1.3),row)))*(1.+.06*edge); }
        else if(k==4.) tone=mix(1.,.95+g.r*.1,fd)*(.96+.08*big.a)*(1.-.05*smoothstep(.6,.95,run.b));
        else if(k==5.){ vec4 r=texture2D(uGrain,q*vec2(.23,.34)), r2=texture2D(uGrain,q*vec2(.11,.17)); tone=(.30+1.05*r.g)*(.75+.5*r2.g); }
        else if(k==6.){ vec2 b=q/.11; b.x+=.5*mod(floor(b.y),2.); float j=max(seam(b.x*.11+.055,.11,.014,ex),seam(b.y*.11+.055,.11,.014,ey)); tone*=(1.-.45*j)*mix(1.,.78+.44*hash1(floor(b)),clamp(.06/max(ex,ey),0.,1.)); }
        else if(k==7.&&!flat_){ vec2 b=vec2(floor(q.x/.65),0.); float lap=seam(q.y+floor(hash1(b)*2.)*.35,2.55,.02,ey); tone*=(.95+.1*hash1(b))*(1.-.25*lap)*(.96+.08*run.b); }
        else if(k==8.) tone=.72+.5*g.r*fd+.14*(1.-fd)+.16*big.a;
        diffuseColor.rgb*=c*tone*mix(1.,.8,gIn);`)
      // sotto la soletta il cielo riflesso non c'e'
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse*=mix(1.,.95,gIn); reflectedLight.indirectSpecular*=mix(1.,.1,gIn);');
  };
  return m;
}

/** Rivestimento del Palacinema: tegole dorate forate su una rete scura; da vicino si vede attraverso, da lontano resta una tinta. */
export function goldMaterial(night: { value: number }) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.55, side: THREE.DoubleSide, alphaToCoverage: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; varying vec4 vC; varying vec3 vW,vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvC=aCol; vW=(modelMatrix*vec4(position,1.)).xyz; vWN=mat3(modelMatrix)*normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vC; varying vec3 vW,vWN; uniform float uNight; float hash1(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }')
      .replace('#include <color_fragment>', `
        vec3 n=normalize(vWN); vec2 t=normalize(vec2(-n.z,n.x)), q=vec2(dot(vW.xz,t),vW.y)/vec2(.15,.21); q.y+=.5*mod(floor(q.x),2.);
        vec2 f=abs(fract(q)-.5), e=max(fwidth(q),1e-4); float px=max(e.x,e.y), far=smoothstep(.45,1.3,px);
        float tile=(1.-smoothstep(.36-e.x*.5,.36+e.x*.5,f.x))*(1.-smoothstep(.36-e.y*.5,.36+e.y*.5,f.y)), net=max(1.-smoothstep(.05,.05+e.x,.5-f.x),1.-smoothstep(.05,.05+e.y,.5-f.y));
        float strip=.86+.28*hash1(vec2(floor(q.x/2.),3.)), one=.8+.4*hash1(floor(q));
        // strisce piu' chiare e piu' scure: le tegole hanno inclinazioni diverse, come una pelle di leopardo
        vec3 gold=vC.rgb*mix(one*strip,strip,far), dark=vec3(.035,.03,.022);
        diffuseColor.rgb=mix(mix(dark,gold,tile),mix(dark,gold,.62),far);
        diffuseColor.a=mix(max(tile,net),.86,far); if(diffuseColor.a<.05) discard;`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.,.8,.45)*uNight*.10;');
  };
  return m;
}
