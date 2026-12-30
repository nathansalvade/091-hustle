import * as THREE from 'three';

/** Quante ammaccature porta una carrozzeria. */
export const DENTS = 6;

/**
 * Materiale unico dei veicoli. `_col` e' il colore (alfa = quanto copre un vetro); `_mat` porta luce ambiente, ruvidita',
 * metallo e classe: 1 vernice, 2 vetro, 3 faro, 4 fanale, 5 freccia. Vedi tools/modelli/lamiera.py.
 */
export function coachwork(opts: { paint?: THREE.Color; lamps?: { value: THREE.Vector2 }; glass?: boolean; instanced?: boolean; dents?: { at: { value: THREE.Vector4[] }; push: { value: THREE.Vector3[] } } } = {}) {
  const { paint = new THREE.Color(1, 1, 1), lamps = { value: new THREE.Vector2(0.12, 0.12) }, glass = false, instanced = false, dents } = opts;
  const m = new THREE.MeshPhysicalMaterial(glass ? { transparent: true, depthWrite: false, roughness: 0.04 } : { clearcoat: 1, clearcoatRoughness: 0.04, roughness: 0.4 });
  m.customProgramCacheKey = () => `carrozzeria-${glass}-${instanced}-${!!dents}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uPaint = { value: paint }; s.uniforms.uLamp = lamps;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 _col,_mat; varying vec4 vCol,vMat; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCol=_col; vMat=_mat; vP=position;');
    if (dents) {
      s.uniforms.uDent = dents.at; s.uniforms.uPush = dents.push;
      // la lamiera rientra attorno al colpo e si increspa; la normale segue la pendenza, cosi' i riflessi si spezzano
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform vec4 uDent[${DENTS}]; uniform vec3 uPush[${DENTS}]; varying float vWear;`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          vec3 sunk=vec3(0.); vWear=0.;
          for(int i=0;i<${DENTS};i++){ if(uDent[i].w<=0.) break; vec3 r=position-uDent[i].xyz; float d=length(r), t=clamp(1.-d/uDent[i].w,0.,1.), k=t*t*(3.-2.*t);
            if(t>0.){ float w=1.+.35*sin(position.x*31.+position.y*47.+position.z*23.); sunk+=uPush[i]*k*w; vWear+=k*length(uPush[i]);
              objectNormal+=dot(uPush[i],objectNormal)*(6.*t*(1.-t)/uDent[i].w)*(r/max(d,.001))*w+cos(position*43.+position.yzx*29.)*k*length(uPush[i])*1.1; } }
          objectNormal=normalize(objectNormal);`)
        .replace('#include <project_vertex>', 'transformed+=sunk;\n#include <project_vertex>');
    }
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vCol,vMat; varying vec3 vP;${dents ? ' varying float vWear;' : ''} uniform vec3 uPaint; uniform vec2 uLamp;
      float h13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }`)
      .replace('#include <map_fragment>', `
        float cls=floor(vMat.a*12.75+.5), painted=step(.5,cls)*step(cls,1.5);
        vec3 tone=vCol.rgb*vCol.rgb*(vCol.rgb*.305+.695);
        diffuseColor.rgb=mix(tone,${instanced ? 'vColor.rgb' : 'uPaint'},painted);${glass ? 'diffuseColor.a=vCol.a;' : ''}`)
      .replace('#include <color_fragment>', dents && !glass ? 'float worn=smoothstep(.05,.2,vWear)*painted*step(.45,h13(floor(vP*vec3(70.,150.,70.)))); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16,.165,.17),worn*.55); if(cls>2.5) diffuseColor.rgb*=1.-smoothstep(.06,.16,vWear)*.75;' : '')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(vMat.g,.42,painted);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=mix(vMat.b,.35,painted);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance*=diffuseColor.rgb; if(cls>2.5) totalEmissiveRadiance+=diffuseColor.rgb*(cls<3.5?uLamp.x:cls<4.5?uLamp.y:.12);')
      .replace('#include <normal_fragment_maps>', glass ? '' : 'vec3 fk=floor(vP*420.); normal=normalize(normal+(vec3(h13(fk),h13(fk+7.),h13(fk+13.))-.5)*.05*painted*(1.-smoothstep(1.5,6.,vViewPosition.z)));')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>${glass ? '' : '\nmaterial.clearcoat*=max(painted,step(2.5,cls)*.6);'}`)
      .replace('#include <aomap_fragment>', `
        float open=vMat.r; reflectedLight.indirectDiffuse*=open; reflectedLight.directDiffuse*=mix(1.,open,.3);
        // la strada sotto l'auto e' scura: verso il basso non si riflette il cielo
        float gy=inverseTransformDirection(reflect(-geometryViewDir,geometryNormal),viewMatrix).y, sky=mix(.16,1.,smoothstep(-.22,.06,gy))*mix(.25,1.,open);
        reflectedLight.indirectSpecular*=sky;${glass ? '' : ' clearcoatSpecularIndirect*=sky;'}`);
    if (glass) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
      float fr=pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.); diffuseColor.a=clamp(diffuseColor.a+fr*.6+max(max(totalSpecular.r,totalSpecular.g),totalSpecular.b)*.5,0.,1.); outgoingLight=totalDiffuse+totalSpecular/max(diffuseColor.a,.2);
      #include <opaque_fragment>`);
  };
  return m;
}
