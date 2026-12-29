import * as THREE from 'three';

const LAT = (46.169 * Math.PI) / 180;

/** Direzione del sole a Locarno per il 21 giugno, ora solare locale approssimata (CEST - 1h27m). */
export function sunDirection(hour: number, out = new THREE.Vector3()): THREE.Vector3 {
  const decl = (23.44 * Math.PI) / 180, H = ((hour - 13.45) * 15 * Math.PI) / 180;
  const sinAlt = Math.sin(LAT) * Math.sin(decl) + Math.cos(LAT) * Math.cos(decl) * Math.cos(H);
  const east = -Math.cos(decl) * Math.sin(H);
  const north = Math.sin(decl) * Math.cos(LAT) - Math.cos(decl) * Math.sin(LAT) * Math.cos(H);
  return out.set(east, sinAlt, -north).normalize();
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Lampioni e fari spenti o fuori portata non illuminano nulla, ma three li calcola lo stesso su ogni pixel: qui si saltano.
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replaceAll('RE_Direct( directLight', 'if ( directLight.visible ) RE_Direct( directLight');

/** Quante case hanno la luce accesa a una certa ora, da 0 a 1: molte dopo cena, poche a notte fonda. */
export const awake = (h: number) => { const t = (h + 12) % 24; return mix(0.42, 0.035, smooth(10.2, 13.6, t)) + 0.24 * smooth(17.2, 18.6, t); };

/** Meta' lato del riquadro con le ombre del sole, in metri. */
const SHADOW = 82;

export class Sky {
  readonly dome: THREE.Mesh;
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly hemi = new THREE.HemisphereLight(0xe6e8ea, 0x9a8468, 0.5);
  readonly dir = new THREE.Vector3();
  readonly fog = new THREE.FogExp2(0xbcd0e0, 0.00007);
  night = 0;
  private readonly u;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly envScene = new THREE.Scene();
  private rt?: THREE.WebGLRenderTarget;
  private lastEnv = -99;

  private readonly focus = new THREE.Vector3(); private readonly ahead = new THREE.Vector3();
  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, shadow: number) {
    this.u = {
      uSun: { value: this.dir }, uNight: { value: 0 }, uWarm: { value: 0 }, uTime: { value: 0 },
      uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() },
    };
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: this.u, toneMapped: true,
      vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=vec4(p.xy,p.w*.999999,p.w); }',
      fragmentShader: `varying vec3 vD; uniform vec3 uSun,uTop,uHor,uSunCol; uniform float uNight,uWarm,uTime;
        float h(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+vec2(3.1,1.7); a*=.5; } return s; }
        void main(){
          vec3 d=normalize(vD); float y=max(d.y,0.); float c=dot(d,uSun);
          vec3 col=mix(uHor,uTop,1.-pow(1.-y,3.2));
          col+=uSunCol*(pow(max(c,0.),6.)*.10+pow(max(c,0.),90.)*.35)*(1.-uNight);
          col=mix(col,uSunCol*vec3(1.,.55,.3),uWarm*pow(max(c*.5+.5,0.),4.)*pow(1.-y,5.)*.8);
          col+=uSunCol*smoothstep(.99985,.99995,c)*30.*(1.-uNight);
          if(uNight>.3){ // luna: disco con i mari e un alone tenue, dove sta la luce notturna
            const vec3 M=vec3(-.3522,.7547,.5535); float m=dot(d,M); vec3 e=d-M*m; vec2 q=vec2(dot(e,vec3(.8437,0.,.5368)),e.y)*92.;
            col+=vec3(.55,.65,.85)*pow(max(m,0.),900.)*.07*uNight;
            col=mix(col,vec3(1.,.97,.90)*(1.5-.5*smoothstep(.35,.62,fbm(q*1.6+4.)))*(1.-.25*dot(q,q)),smoothstep(.99994,.99996,m)*smoothstep(.3,.9,uNight));
          }
          if(d.y>.015){
            vec2 p=d.xz/(d.y+.12)*1.25+uTime*.0012; float f=fbm(p); float a=smoothstep(.52,.80,f)*smoothstep(.015,.18,d.y);
            float lit=.55+.45*smoothstep(.0,.35,f-fbm(p+uSun.xz*.12)+.12);
            vec3 cc=mix(uHor*1.1,uSunCol*.9+uTop*.2,lit*.7); cc=mix(cc,vec3(.012,.015,.025),uNight);
            col=mix(col,cc,a*.8);
            vec2 g=d.xz/(d.y+.4)*190.; float s=h(floor(g)); float tw=step(.9965,s)*smoothstep(.45,.0,length(fract(g)-.5));
            col+=vec3(.9,.95,1.)*tw*uNight*uNight*(1.-a)*.9;
          }
          gl_FragColor=vec4(col,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), mat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = 0.9; // dopo tutto cio' che e' opaco: le nuvole si calcolano solo dove si vede il cielo
    this.pmrem = new THREE.PMREMGenerator(renderer);
    scene.add(this.dome, this.sun, this.sun.target, this.hemi);
    scene.fog = this.fog;
    this.setShadow(shadow);
  }

  setShadow(size: number) {
    const s = this.sun;
    s.castShadow = size > 0;
    if (size) {
      s.shadow.map?.dispose();
      s.shadow.map = null;
      s.shadow.mapSize.set(size, size);
      const r = SHADOW;
      Object.assign(s.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 900 });
      s.shadow.camera.updateProjectionMatrix();
      s.shadow.bias = -0.00006; // sui 900 m di profondita' sono 5 cm: con 36 le ombre si staccavano dai piedi
      s.shadow.normalBias = Math.max(0.06, (2 * r / size) * 1.15); // poco piu' di un texel: meno lascia righe sui muri radenti al sole
    }
  }

  /** Aggiunge al riflesso ambientale le montagne vere, cosi' il lago le rispecchia. */
  addToReflections(o: THREE.Object3D) { this.envScene.add(o); }

  update(hour: number, at: THREE.Vector3, look: THREE.Vector3, seconds: number) {
    // le ombre servono soprattutto davanti a chi guarda: il riquadro si sposta in avanti e puo' essere piu' piccolo e nitido
    const flat = Math.hypot(look.x, look.z), focus = this.focus.copy(at).addScaledVector(this.ahead.set(look.x, 0, look.z), flat > 0.01 ? (SHADOW * 0.55) / Math.max(flat, 0.3) : 0);
    sunDirection(hour, this.dir);
    const y = this.dir.y;
    this.night = 1 - smooth(-0.14, 0.05, y);
    const day = smooth(-0.02, 0.35, y), warm = smooth(-0.16, 0.02, y) * (1 - smooth(0.05, 0.38, y));
    this.u.uNight.value = this.night;
    this.u.uWarm.value = warm;
    this.u.uTime.value = seconds;
    const n = this.night;
    this.u.uTop.value.setRGB(mix(0.13, 0.005, n) + warm * 0.02, mix(0.28, 0.010, n) - warm * 0.05, mix(0.58, 0.026, n) - warm * 0.16);
    this.u.uHor.value.setRGB(mix(0.60, 0.020, n) + warm * 0.22 * (1 - n), mix(0.70, 0.026, n) - warm * 0.12 * (1 - n), mix(0.80, 0.046, n) - warm * 0.36 * (1 - n));
    this.u.uSunCol.value.setRGB(1, mix(0.5, 0.92, day), mix(0.25, 0.77, day));
    this.fog.color.copy(this.u.uHor.value).multiplyScalar(0.92);
    // di notte la stessa luce diventa la luna
    const moon = y < -0.05;
    const d = moon ? new THREE.Vector3(-0.35, 0.75, 0.55).normalize() : this.dir;
    this.sun.color.copy(moon ? new THREE.Color(0.55, 0.68, 1) : this.u.uSunCol.value);
    this.sun.intensity = moon ? 0.6 * smooth(0.05, 0.2, -y) : 4.4 * smooth(-0.03, 0.22, y);
    this.hemi.intensity = mix(1.15, 0.5, n);
    // la camera delle ombre segue il giocatore a passi di un texel, per evitare sfarfallii
    const s = this.sun.shadow.camera, texel = (s.right - s.left) / Math.max(this.sun.shadow.mapSize.x, 1);
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), d).normalize(), up = new THREE.Vector3().crossVectors(d, right);
    const a = Math.round(focus.dot(right) / texel) * texel, b = Math.round(focus.dot(up) / texel) * texel;
    const p = right.multiplyScalar(a).addScaledVector(up, b).addScaledVector(d, focus.dot(d));
    this.sun.target.position.copy(p);
    this.sun.position.copy(p).addScaledVector(d, 450);
    if (Math.abs(hour - this.lastEnv) > 0.12) this.environment(hour);
  }

  private environment(hour: number) {
    this.lastEnv = hour;
    const old = this.rt;
    this.scene.remove(this.dome);
    this.envScene.add(this.dome);
    const light = this.sun.clone(), hemi = this.hemi.clone();
    light.castShadow = false;
    this.envScene.add(light, light.target, hemi);
    light.target.position.set(0, 0, 0);
    light.position.copy(this.sun.position).sub(this.sun.target.position);
    this.envScene.fog = this.fog;
    // il disco del sole e' gia' una luce: nell'ambiente darebbe macchie
    const keep = this.renderer.toneMapping;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.rt = this.pmrem.fromScene(this.envScene, 0, 1, 30000, { size: 256, position: new THREE.Vector3(420, 12, 250) });
    this.renderer.toneMapping = keep;
    this.envScene.remove(light, light.target, hemi);
    this.scene.add(this.dome);
    this.scene.environment = this.rt.texture;
    this.scene.environmentIntensity = 0.82;
    old?.dispose();
  }
}
