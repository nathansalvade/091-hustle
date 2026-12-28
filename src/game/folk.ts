import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buffer, texture } from '../world/data';

/** Aspetto di una persona: maglie nella posa di riposo, giunture e texture, generate da tools/modelli/persone.py. */
export interface Look {
  name: string;
  /** Dalla maglia piu' fitta alla piu' leggera. */
  lods: THREE.BufferGeometry[];
  joints: Record<string, [number, number, number]>;
  /** Suola piu' bassa, punta e tallone, in metri. */
  sole: [number, number, number];
  top: number; age: number; sex: number;
  map: THREE.Texture; normal: THREE.Texture;
}

const TWO = new THREE.Vector2(1, -1), PLAIN = [new THREE.Color(1, 1, 1), new THREE.Color(1, 1, 1)];

/**
 * Pelle, stoffe, capelli e occhi in un solo materiale. L'attributo `_mat` dice per ogni vertice quanto e' chiuso,
 * quanto e' ruvido, di che cosa e' fatto (1 pelle, 2 stoffa, 3 capelli, 4 occhi, 5 ciglia) e quale tinta lo cambia.
 */
export function fabric(map: THREE.Texture, normal: THREE.Texture | null, tints: readonly THREE.Color[] = PLAIN) {
  const m = new THREE.MeshStandardMaterial({ map, normalMap: normal, normalScale: TWO, alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide });
  m.shadowSide = THREE.DoubleSide;
  m.customProgramCacheKey = () => `vivi-${!!normal}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uTint = { value: tints };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 _mat; varying vec4 vMat;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat=_mat;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vMat; uniform vec3 uTint[2];')
      .replace('#include <map_fragment>', `#include <map_fragment>
        float kind=floor(vMat.z*6.375+.5), zone=floor(vMat.w*3.1875+.5);
        if(zone>.5) diffuseColor.rgb*=zone<1.5?uTint[0]:uTint[1];`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vMat.y;')
      .replace('#include <aomap_fragment>', `
        float open=vMat.x, edge=pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.);
        reflectedLight.indirectDiffuse*=open; reflectedLight.indirectSpecular*=open*open; reflectedLight.directDiffuse*=mix(1.,open,.4);
        if(kind<1.5) { // la pelle lascia passare un po' di luce calda dove comincia l'ombra
          reflectedLight.indirectDiffuse*=vec3(1.10,.98,.93); reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.30,.10,.06)*edge*open; reflectedLight.indirectSpecular*=.7;
        } else if(kind<2.5) reflectedLight.indirectDiffuse*=1.+edge*.55; // peluria della stoffa in controluce
        else if(kind<3.5) reflectedLight.directSpecular*=.55;`);
  };
  return m;
}

const loader = new GLTFLoader();
/** Maglie di un file glb e i dati scritti accanto dal generatore. */
export async function shapes(file: string) {
  const g = await loader.parseAsync(await buffer(`vivi/${file}.glb`), ''), out: Record<string, THREE.BufferGeometry> = {};
  g.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    // le posizioni viaggiano a 16 bit: scala e origine stanno nel nodo
    const q = o.geometry as THREE.BufferGeometry, p = q.getAttribute('position'), a = new Float32Array(p.count * 3), k = o.scale.x, c = o.position;
    for (let i = 0; i < p.count; i++) { a[i * 3] = p.getX(i) * k + c.x; a[i * 3 + 1] = p.getY(i) * k + c.y; a[i * 3 + 2] = p.getZ(i) * k + c.z; }
    q.setAttribute('position', new THREE.BufferAttribute(a, 3)); q.computeBoundingBox(); q.computeBoundingSphere(); out[o.name] = q;
  });
  return { shapes: out, data: g.scene.userData as Record<string, unknown> };
}

export async function look(name: string): Promise<Look> {
  const [g, map, normal] = await Promise.all([shapes(name), texture(`vivi/${name}.webp`), texture(`vivi/${name}_n.webp`, false)]);
  const lods = Object.keys(g.shapes).sort().map((k) => g.shapes[k]);
  return { name, lods, map, normal, ...(g.data as Pick<Look, 'joints' | 'sole' | 'top' | 'age' | 'sex'>) };
}
