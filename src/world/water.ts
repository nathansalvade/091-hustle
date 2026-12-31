import * as THREE from 'three';
import type { Detail } from './detail';

/** Superficie di un lago: onde lente, riflesso radente e un fondo di colore proprio. */
export function lakeMaterial(d: Detail, time: { value: number }, color = 0x0b2f38, deep = new THREE.Color(0.010, 0.050, 0.052)) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.09, metalness: 0.0, envMapIntensity: 1.7 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uT: time, uN: { value: d.water }, uDeep: { value: deep } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform float uT; uniform sampler2D uN; uniform vec3 uDeep;')
      .replace('#include <normal_fragment_maps>', `
        vec2 p=vW.xz; float dd=length(vW-cameraPosition);
        vec2 a=texture2D(uN,p*.055+uT*vec2(.010,.006)).xy+texture2D(uN,p*.021-uT*vec2(.006,.004)).xy+texture2D(uN,p.yx*.0047+uT*.0011).xy-1.5;
        a*=mix(.30,.07,smoothstep(20.,1200.,dd));
        normal=normalize((viewMatrix*vec4(normalize(vec3(a.x,1.,a.y)),0.)).xyz);`)
      .replace('#include <opaque_fragment>', `
        float fr=pow(1.-max(dot(normalize(vViewPosition),normal),0.),4.);
        outgoingLight+=uDeep*(1.-fr)*max(.0,dot(vec3(.33),ambientLightColor)*2.);
        #include <opaque_fragment>`);
  };
  return m;
}

/** Lago Maggiore: un unico piano alla quota reale, nascosto dal terreno dove c'e' terra. */
export function makeWater(y: number, d: Detail) {
  const time = { value: 0 }, mesh = new THREE.Mesh(new THREE.PlaneGeometry(26000, 26000, 1, 1).rotateX(-Math.PI / 2), lakeMaterial(d, time));
  mesh.position.y = y;
  mesh.receiveShadow = false;
  return { mesh, time };
}
