import type { Minimap } from './minimap';

/** Porzione di territorio mostrata: centro in metri e ingrandimento (1 = tutta la zona). */
export interface Frame { x: number; z: number; zoom: number }
export interface Bounds { x0: number; z0: number; w: number; h: number }
export const MOST = 210;

/** Pixel per metro con cui la zona intera sta nella finestra. */
export const fit = (b: Bounds, w: number, h: number) => Math.min(w / b.w, h / b.h);

/** Tiene la zona dentro la finestra: dove avanza spazio la centra, altrimenti non lascia superare il bordo. */
export function keep(f: Frame, b: Bounds, w: number, h: number): Frame {
  const zoom = Math.max(1, Math.min(MOST, f.zoom)), k = fit(b, w, h) * zoom, hx = w / k / 2, hz = h / k / 2;
  const hold = (v: number, a: number, l: number, half: number) => (half * 2 >= l ? a + l / 2 : Math.max(a + half, Math.min(a + l - half, v)));
  return { x: hold(f.x, b.x0, b.w, hx), z: hold(f.z, b.z0, b.h, hz), zoom };
}

/** Ingrandisce tenendo fermo il punto sotto il puntatore (`px`, `py` dal centro della finestra). */
export function zoomAt(f: Frame, by: number, px: number, py: number, b: Bounds, w: number, h: number): Frame {
  const zoom = Math.max(1, Math.min(MOST, f.zoom * by)), a = fit(b, w, h) * f.zoom, c = fit(b, w, h) * zoom;
  return keep({ x: f.x + px / a - px / c, z: f.z + py / a - py / c, zoom }, b, w, h);
}

/** Mappa grande: rotella, trascinamento, tastiera e gamepad. Il disegno resta nitido a ogni ingrandimento. */
export class Atlas {
  frame: Frame = { x: 0, z: 0, zoom: 1 };
  private readonly sheet = document.createElement('canvas');
  private drawn: Frame | null = null; private wait = 0;
  private drag: { x: number; y: number } | null = null;
  constructor(private readonly c: HTMLCanvasElement, private readonly map: Minimap) {
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.frame = zoomAt(this.frame, Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.003), e.clientX - innerWidth / 2, e.clientY - innerHeight / 2, map.bounds, innerWidth, innerHeight); }, { passive: false });
    c.addEventListener('pointerdown', (e) => { this.drag = { x: e.clientX, y: e.clientY }; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', (e) => { if (!this.drag) return; const k = this.scale; this.go(-(e.clientX - this.drag.x) / k, -(e.clientY - this.drag.y) / k); this.drag = { x: e.clientX, y: e.clientY }; });
    for (const n of ['pointerup', 'pointercancel'] as const) c.addEventListener(n, () => { this.drag = null; });
  }
  /** Pixel dello schermo per metro. */
  private get scale() { return fit(this.map.bounds, innerWidth, innerHeight) * this.frame.zoom; }
  private go(dx: number, dz: number) { this.frame = keep({ x: this.frame.x + dx, z: this.frame.z + dz, zoom: this.frame.zoom }, this.map.bounds, innerWidth, innerHeight); }
  open() { this.drag = null; this.drawn = null; this.go(0, 0); }
  /** Porta chi gioca al centro, abbastanza vicino da leggere le vie. */
  centre(x: number, z: number) { this.frame = keep({ x, z, zoom: Math.max(1.6 / fit(this.map.bounds, innerWidth, innerHeight), this.frame.zoom) }, this.map.bounds, innerWidth, innerHeight); }
  move(dt: number, x: number, y: number, zoom: number) {
    if (zoom) this.frame = zoomAt(this.frame, Math.exp(zoom * dt * 2.6), 0, 0, this.map.bounds, innerWidth, innerHeight);
    if (x || y) { const v = 620 * dt / this.scale; this.go(x * v, -y * v); }
  }

  draw(dt: number, me: { x: number; z: number; yaw: number }, cars: { x: number; z: number }[], bus: { x: number; z: number } | null = null) {
    const c = this.c, d = devicePixelRatio, w = Math.round(innerWidth * d), h = Math.round(innerHeight * d), f = this.frame, k = this.scale * d, g = c.getContext('2d')!;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; this.drawn = null; this.go(0, 0); }
    const same = (a: Frame | null) => !!a && a.x === f.x && a.z === f.z && a.zoom === f.zoom;
    this.wait = same(this.drawn) ? 0 : this.wait + dt;
    // mentre ci si muove si sposta il foglio gia' disegnato; appena ci si ferma si ridisegna nitido
    if (!this.drawn || (!same(this.drawn) && (this.wait > 0.12 || Math.abs(Math.log(this.drawn.zoom / f.zoom)) > 0.7))) { this.sheet.width = w; this.sheet.height = h; this.map.sheet(this.sheet, f.x, f.z, k, d); this.drawn = { ...f }; this.wait = 0; }
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#cfd6c4'; g.fillRect(0, 0, w, h);
    const r = f.zoom / this.drawn.zoom; g.imageSmoothingQuality = 'high';
    g.drawImage(this.sheet, w / 2 - (w / 2) * r + (this.drawn.x - f.x) * k, h / 2 - (h / 2) * r + (this.drawn.z - f.z) * k, w * r, h * r);
    this.map.marks(g, w / 2 - f.x * k, h / 2 - f.z * k, k, d * 1.5, me, cars, null, bus);
    this.ruler(g, w, h, k, d);
  }
  /** Scala in metri e nord. */
  private ruler(g: CanvasRenderingContext2D, w: number, h: number, k: number, d: number) {
    const m = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000].findLast((v) => v * k < 190 * d) ?? 10, l = m * k, x = w - 28 * d - l, y = h - 30 * d;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#07192acc'; g.beginPath(); g.roundRect(x - 14 * d, y - 26 * d, l + 28 * d, 42 * d, 6 * d); g.roundRect(w - 62 * d, 24 * d, 38 * d, 46 * d, 6 * d); g.fill();
    g.strokeStyle = g.fillStyle = '#fbf5e9'; g.lineWidth = 2 * d; g.lineJoin = 'miter'; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 7 * d); g.lineTo(x + l, y + 7 * d); g.lineTo(x + l, y); g.stroke();
    g.font = `500 ${13 * d}px Jost, 'Segoe UI', sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(m < 1000 ? `${m} m` : `${m / 1000} km`, x + l / 2, y - 6 * d);
    const nx = w - 43 * d; g.beginPath(); g.moveTo(nx, 30 * d); g.lineTo(nx + 6 * d, 44 * d); g.lineTo(nx, 41 * d); g.lineTo(nx - 6 * d, 44 * d); g.closePath(); g.fill(); g.fillText('N', nx, 62 * d);
  }
}
