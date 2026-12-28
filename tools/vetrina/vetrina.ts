// Studio di posa per guardare i modelli senza caricare la citta': vedi tools/vetrina.mjs
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(innerWidth, innerHeight); document.body.append(r.domElement);
r.shadowMap.enabled = true; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.8;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x8d979e);
const env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture; scene.environment = env; scene.environmentIntensity = 0.75;
const sun = new THREE.DirectionalLight(0xfff0dc, 3.2); sun.position.set(-3, 5, -4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7 }); sun.shadow.normalBias = 0.01; scene.add(sun);
const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x767a7c, roughness: 0.95 })); floor.receiveShadow = true; scene.add(floor);
const cam = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.05, 200);
const shoot = (eye: number[], at: number[], fov = 30) => { cam.fov = fov; cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); cam.position.fromArray(eye); cam.lookAt(new THREE.Vector3().fromArray(at)); r.render(scene, cam); };
Object.assign(window, { vetrina: { THREE, scene, shoot, renderer: r, gltf: (u: string) => new GLTFLoader().loadAsync(u), modulo: (p: string) => import(/* @vite-ignore */ p) } });
document.documentElement.dataset.pronto = '1';
