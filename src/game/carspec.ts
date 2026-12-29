/** Misure in metri dal suolo; il muso guarda verso -z. La carrozzeria si disegna in tools/modelli/veicoli.py: ruote e sedile devono coincidere. */
export interface CarSpec {
  name: string; colors: number[];
  // ruote
  front: number; rear: number; track: number; radius: number; tyre: number;
  /** Pianale sotto i piedi di chi guida. */ floor: number;
  seat: [number, number, number]; eye: [number, number, number]; gaze: number;
  // guida
  mass: number; accel: number; launch: number; vmax: number; grip: number; drive: 'dietro' | 'tutte'; slide: number;
  /** Frenata piena, m/s². */ stop: number;
  /** Rigidezza delle sospensioni: 32 e' un'auto normale, di piu' beccheggia e rolla meno. */ stiff: number;
  /** Quanto in alto agiscono le gomme rispetto al baricentro: 0 = tutto il rollio, 1 = piatta. */ flat: number;
  /** Prontezza e angolo massimo dello sterzo, in radianti. */ quick: number; lock: number;
  gears: number; voice: Voice;
  half: { x: number; y0: number; y1: number; z: number }; cabin: { x: number; y: number; z: number; at: number };
}

/** Carattere del motore: scoppi al secondo al minimo e a fondo scala, corpo grave, apertura del timbro in hertz, ruvidita'. */
export interface Voice { low: number; high: number; body: number; open: number; grit: number; gain: number }

export const CARS = {
  berlina: {
    name: 'Berlina', colors: [0x123a78, 0xe9ebec, 0x3b4046, 0x7d1220, 0xa9b0b6, 0x0f1114],
    front: -1.4, rear: 1.42, track: 0.8, radius: 0.335, tyre: 0.225,
    floor: 0.285, seat: [-0.37, 0.47, 0.2], eye: [-0.37, 1.18, 0.32], gaze: 0.12,
    mass: 1450, accel: 5.4, launch: 13, vmax: 52, grip: 1.12, drive: 'dietro', slide: 1,
    stop: 8.4, stiff: 32, flat: 0.55, quick: 2.6, lock: 0.62, gears: 6, voice: { low: 27, high: 205, body: 0.55, open: 900, grit: 0.12, gain: 1 },
    half: { x: 0.89, y0: 0.32, y1: 0.92, z: 2.28 }, cabin: { x: 0.62, y: 0.24, z: 0.95, at: 0.45 },
  },
  supercar: {
    name: 'Supercar', colors: [0xc80a10, 0xf2b705, 0xe8500a, 0x1f7a34, 0x1450b8, 0xe6e7e8],
    front: -1.32, rear: 1.36, track: 0.86, radius: 0.335, tyre: 0.27,
    floor: 0.165, seat: [-0.36, 0.25, 0.05], eye: [-0.36, 0.93, 0.17], gaze: 0.12,
    mass: 1420, accel: 8.6, launch: 17, vmax: 78, grip: 1.32, drive: 'dietro', slide: 1.05,
    stop: 10.4, stiff: 50, flat: 0.72, quick: 3.1, lock: 0.56, gears: 7, voice: { low: 52, high: 520, body: 0.75, open: 2300, grit: 0.2, gain: 1.15 },
    half: { x: 0.96, y0: 0.25, y1: 0.76, z: 2.2 }, cabin: { x: 0.56, y: 0.17, z: 0.8, at: 0.2 },
  },
  suv: {
    name: 'SUV', colors: [0x1d3b2c, 0xf0f1f0, 0x14171b, 0xb39a72, 0x5b2130, 0x4d6a80],
    front: -1.42, rear: 1.42, track: 0.82, radius: 0.385, tyre: 0.25,
    floor: 0.435, seat: [-0.39, 0.7, 0.16], eye: [-0.39, 1.42, 0.28], gaze: 0.14,
    mass: 1950, accel: 4.7, launch: 12, vmax: 47, grip: 1.04, drive: 'tutte', slide: 0.9,
    stop: 7.8, stiff: 27, flat: 0.5, quick: 2.3, lock: 0.6, gears: 6, voice: { low: 36, high: 190, body: 0.8, open: 700, grit: 0.16, gain: 1 },
    half: { x: 0.92, y0: 0.42, y1: 1.1, z: 2.28 }, cabin: { x: 0.66, y: 0.26, z: 1.2, at: 0.75 },
  },
  compatta: {
    name: 'Compatta', colors: [0x2a4f8a, 0xb0171f, 0xdfe1e0, 0x2f5a3c, 0x8d9499, 0xd9a72a],
    front: -1.24, rear: 1.24, track: 0.73, radius: 0.3, tyre: 0.185,
    floor: 0.275, seat: [-0.35, 0.46, 0.1], eye: [-0.35, 1.15, 0.2], gaze: 0.12,
    mass: 1080, accel: 4.6, launch: 10, vmax: 46, grip: 1.08, drive: 'dietro', slide: 0.95,
    stop: 8.2, stiff: 34, flat: 0.57, quick: 2.9, lock: 0.64, gears: 5, voice: { low: 26, high: 215, body: 0.35, open: 1150, grit: 0.12, gain: 0.95 },
    half: { x: 0.8, y0: 0.3, y1: 0.9, z: 1.92 }, cabin: { x: 0.58, y: 0.24, z: 0.95, at: 0.42 },
  },
  utilitaria: {
    name: 'Utilitaria', colors: [0xa81a1c, 0xe9e4d2, 0x7fb0a6, 0x2d4d78, 0xd8b04a, 0x9aa79b],
    front: -0.92, rear: 0.92, track: 0.56, radius: 0.265, tyre: 0.135,
    floor: 0.255, seat: [-0.27, 0.35, 0.18], eye: [-0.27, 1.08, 0.24], gaze: 0.12,
    mass: 620, accel: 3.4, launch: 7, vmax: 31, grip: 1.0, drive: 'dietro', slide: 1.15,
    stop: 6.8, stiff: 30, flat: 0.52, quick: 3, lock: 0.68, gears: 4, voice: { low: 15, high: 98, body: 0.25, open: 1300, grit: 0.34, gain: 0.95 },
    half: { x: 0.62, y0: 0.27, y1: 0.82, z: 1.42 }, cabin: { x: 0.46, y: 0.23, z: 0.66, at: 0.14 },
  },
  furgone: {
    name: 'Furgone', colors: [0xe8e9e7, 0xe8e9e7, 0x2b5a86, 0x9a9fa2, 0x2f4d3a, 0xa5342a],
    front: -1.55, rear: 1.52, track: 0.85, radius: 0.345, tyre: 0.215,
    floor: 0.455, seat: [-0.45, 0.86, -0.64], eye: [-0.45, 1.56, -0.5], gaze: 0.18,
    mass: 1900, accel: 3.6, launch: 9, vmax: 40, grip: 0.98, drive: 'dietro', slide: 0.85,
    stop: 6.6, stiff: 26, flat: 0.55, quick: 1.9, lock: 0.62, gears: 5, voice: { low: 24, high: 135, body: 0.7, open: 620, grit: 0.42, gain: 1.05 },
    half: { x: 0.93, y0: 0.4, y1: 1.2, z: 2.36 }, cabin: { x: 0.84, y: 0.4, z: 1.75, at: 0.6 },
  },
} satisfies Record<string, CarSpec>;
export type CarType = keyof typeof CARS;
export const TYPES: readonly CarType[] = ['berlina', 'compatta', 'utilitaria', 'suv', 'furgone', 'supercar'];
