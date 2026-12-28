import type { Key } from './shape';

/** Misure in metri dal suolo; il muso guarda verso -z. */
export interface CarSpec {
  name: string; colors: number[];
  // carrozzeria: profili lungo l'asse
  z0: number; z1: number; nose: number; tail: number; // corpo fra z0 e z1, piu' muso e coda arrotondati
  bottom: Key[]; top: Key[]; shoulder: Key[]; width: Key[]; glassW: Key[]; roofW: Key[];
  glass: { front: [number, number]; rear: [number, number]; side: [number, number]; pillar: number | null; tint: number };
  // ruote
  front: number; rear: number; track: number; radius: number; tyre: number; arch: number; spokes: 'razze' | 'doppie' | 'piene';
  seat: [number, number, number]; eye: [number, number, number]; gaze: number;
  // guida
  mass: number; accel: number; launch: number; vmax: number; grip: number; drive: 'dietro' | 'tutte'; slide: number;
  half: { x: number; y0: number; y1: number; z: number }; cabin: { x: number; y: number; z: number; at: number };
}

export const CARS = {
  berlina: {
    name: 'Berlina', colors: [0x123a78, 0xe9ebec, 0x3b4046, 0x7d1220, 0xa9b0b6, 0x0f1114],
    z0: -2.1, z1: 2.2, nose: 0.24, tail: 0.18,
    bottom: [[-2.3, 0.24], [-1.9, 0.19], [0, 0.18], [1.8, 0.2], [2.4, 0.3]],
    top: [[-2.3, 0.74], [-2.05, 0.82], [-1.6, 0.895], [-1.0, 0.95], [-0.86, 0.985], [-0.5, 1.19], [-0.12, 1.37], [0.25, 1.435], [0.65, 1.44], [1.05, 1.405], [1.35, 1.315], [1.65, 1.165], [1.86, 1.09], [2.0, 1.075], [2.2, 1.05], [2.4, 1.0]],
    shoulder: [[-2.3, 0.69], [-2.05, 0.775], [-1.5, 0.855], [-0.9, 0.89], [0, 0.92], [1, 0.955], [1.8, 0.985], [2.2, 0.975], [2.4, 0.93]],
    width: [[-2.3, 0.76], [-2.05, 0.83], [-1.75, 0.89], [-1.4, 0.915], [-0.9, 0.9], [0, 0.9], [0.9, 0.905], [1.42, 0.925], [1.8, 0.905], [2.2, 0.84], [2.4, 0.78]],
    glassW: [[-2.3, 0.62], [-1.2, 0.72], [0, 0.785], [1, 0.775], [1.8, 0.68], [2.4, 0.62]], roofW: [[-2.3, 0.45], [-1.2, 0.56], [-0.2, 0.6], [0.7, 0.605], [1.4, 0.59], [2.4, 0.55]],
    glass: { front: [-0.9, -0.1], rear: [1.16, 1.8], side: [-0.82, 1.56], pillar: 0.3, tint: 0.5 },
    front: -1.4, rear: 1.42, track: 0.8, radius: 0.335, tyre: 0.225, arch: 0.375, spokes: 'razze',
    seat: [-0.37, 0.47, 0.2], eye: [-0.37, 1.18, 0.32], gaze: 0.12,
    mass: 1450, accel: 5.4, launch: 13, vmax: 52, grip: 1.12, drive: 'dietro', slide: 1,
    half: { x: 0.89, y0: 0.32, y1: 0.92, z: 2.28 }, cabin: { x: 0.62, y: 0.24, z: 0.95, at: 0.45 },
  },
  supercar: {
    name: 'Supercar', colors: [0xc80a10, 0xf2b705, 0xe8500a, 0x1f7a34, 0x1450b8, 0xe6e7e8],
    z0: -2.02, z1: 2.1, nose: 0.28, tail: 0.14,
    bottom: [[-2.3, 0.17], [-1.9, 0.125], [0, 0.115], [1.7, 0.13], [2.24, 0.3]],
    top: [[-2.3, 0.42], [-2.0, 0.5], [-1.6, 0.605], [-1.2, 0.7], [-0.98, 0.765], [-0.6, 0.945], [-0.2, 1.085], [0.12, 1.135], [0.4, 1.12], [0.9, 1.04], [1.4, 0.95], [1.9, 0.885], [2.24, 0.85]],
    shoulder: [[-2.3, 0.4], [-2.0, 0.5], [-1.65, 0.7], [-1.32, 0.775], [-0.95, 0.735], [-0.4, 0.72], [0.3, 0.77], [0.9, 0.87], [1.35, 0.915], [1.8, 0.89], [2.24, 0.82]],
    width: [[-2.3, 0.84], [-2.0, 0.92], [-1.6, 0.965], [-1.3, 0.985], [-0.8, 0.945], [-0.1, 0.93], [0.5, 0.96], [1.0, 0.995], [1.38, 1.015], [1.8, 0.995], [2.24, 0.93]],
    glassW: [[-2.3, 0.6], [-1.2, 0.66], [-0.3, 0.755], [0.5, 0.73], [1.2, 0.58], [2.24, 0.5]], roofW: [[-2.3, 0.4], [-1.2, 0.5], [-0.2, 0.54], [0.3, 0.54], [1.0, 0.46], [2.24, 0.4]],
    glass: { front: [-1.02, -0.18], rear: [0.62, 1.3], side: [-0.84, 0.72], pillar: null, tint: 0.55 },
    front: -1.32, rear: 1.36, track: 0.86, radius: 0.335, tyre: 0.27, arch: 0.375, spokes: 'doppie',
    seat: [-0.36, 0.25, 0.05], eye: [-0.36, 0.93, 0.17], gaze: 0.12,
    mass: 1420, accel: 8.6, launch: 17, vmax: 78, grip: 1.32, drive: 'dietro', slide: 1.05,
    half: { x: 0.96, y0: 0.25, y1: 0.76, z: 2.2 }, cabin: { x: 0.56, y: 0.17, z: 0.8, at: 0.2 },
  },
  suv: {
    name: 'SUV', colors: [0x1d3b2c, 0xf0f1f0, 0x14171b, 0xb39a72, 0x5b2130, 0x4d6a80],
    z0: -2.12, z1: 2.14, nose: 0.2, tail: 0.16,
    bottom: [[-2.3, 0.36], [-1.9, 0.29], [0, 0.28], [1.8, 0.3], [2.35, 0.42]],
    top: [[-2.3, 0.98], [-2.08, 1.045], [-1.6, 1.115], [-1.02, 1.165], [-0.88, 1.215], [-0.5, 1.44], [-0.16, 1.6], [0.2, 1.68], [0.8, 1.695], [1.4, 1.67], [1.72, 1.625], [1.88, 1.53], [2.06, 1.3], [2.18, 1.14], [2.35, 1.08]],
    shoulder: [[-2.3, 0.91], [-2.08, 0.99], [-1.5, 1.06], [-0.9, 1.09], [0, 1.115], [1, 1.14], [1.8, 1.16], [2.12, 1.13], [2.35, 1.04]],
    width: [[-2.3, 0.82], [-2.08, 0.88], [-1.75, 0.935], [-1.42, 0.96], [-0.9, 0.935], [0, 0.935], [0.9, 0.94], [1.42, 0.965], [1.85, 0.94], [2.14, 0.89], [2.35, 0.84]],
    glassW: [[-2.3, 0.68], [-1.2, 0.77], [0, 0.82], [1.2, 0.81], [2.0, 0.76], [2.35, 0.74]], roofW: [[-2.3, 0.52], [-1.2, 0.6], [-0.2, 0.65], [1, 0.66], [1.7, 0.64], [2.35, 0.62]],
    glass: { front: [-0.92, -0.12], rear: [1.8, 2.12], side: [-0.84, 1.78], pillar: 0.28, tint: 0.55 },
    front: -1.42, rear: 1.42, track: 0.82, radius: 0.385, tyre: 0.25, arch: 0.435, spokes: 'piene',
    seat: [-0.39, 0.7, 0.16], eye: [-0.39, 1.42, 0.28], gaze: 0.14,
    mass: 1950, accel: 4.7, launch: 12, vmax: 47, grip: 1.04, drive: 'tutte', slide: 0.9,
    half: { x: 0.92, y0: 0.42, y1: 1.1, z: 2.28 }, cabin: { x: 0.66, y: 0.26, z: 1.2, at: 0.75 },
  },
} satisfies Record<string, CarSpec>;
export type CarType = keyof typeof CARS;
export const TYPES: readonly CarType[] = ['berlina', 'supercar', 'suv'];
