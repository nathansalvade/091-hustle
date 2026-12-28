"""Genera i veicoli: python tools/modelli/veicoli.py [nome ...]. Misure in metri dal suolo, muso verso -z, come in src/game/carspec.ts."""
import math
import sys

import numpy as np

from comune import USCITA, bell, decimate, glb, smooth
from lamiera import *  # noqa: F403
from lamiera import GLASS, HEAD, PAINT, PLAIN, SEAT, TAIL, TURN

MAT = dict(
    vernice=(0xFFFFFF, 0.32, 0.0, PAINT), gomma=(0x0C0D0E, 0.62, 0, PLAIN), giunto=(0x040405, 0.9, 0, PLAIN), plastica=(0x1D1F21, 0.72, 0, PLAIN), nero=(0x0A0B0C, 0.34, 0, PLAIN),
    vetro=(0x0D1416, 0.04, 0, GLASS), cromo=(0xD8DCDF, 0.10, 1.0, PLAIN), griglia=(0x08090A, 0.7, 0, PLAIN), faro=(0xB9C0C4, 0.16, 0.9, PLAIN), coda=(0x9C0C10, 0.12, 0, TAIL), freccia=(0xE07A12, 0.14, 0, TURN),
    retro=(0xD9DCDD, 0.14, 0, PLAIN), bianco=(0xE9E7E0, 0.35, 0, PLAIN))


def signed_line(pts, a, b):
    """Distanza con segno da una spezzata aperta: per le linee che attraversano un pannello."""
    best, out = np.full(a.shape, 1e9), np.full(a.shape, 1e9)
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        ex, ey = x1 - x0, y1 - y0
        t = np.clip(((a - x0) * ex + (b - y0) * ey) / (ex * ex + ey * ey), 0, 1)
        dx, dy = a - x0 - ex * t, b - y0 - ey * t
        d = np.hypot(dx, dy)
        m = d < best
        best[m] = d[m]
        out[m] = (np.sign(ex * dy - ey * dx) * d)[m]
    return out


class Vehicle:
    def __init__(self, s):
        self.s, self.m = s, Model()
        self.at_plate, self.at_wheel, self.at_dials = [], None, None
        h = s.get("passo", 0.0125)
        z0, z1 = s["z"]
        x, y, z = np.arange(0, s["larga"] + 3 * h, h), np.arange(s["fondo"] - 3 * h, s["alta"] + 3 * h, h), np.arange(z0 - 3 * h, z1 + 3 * h, h)
        F = None
        for b, k in s["volumi"]:
            g = b.field(x, y, z)
            F = g if F is None else (np.maximum(F, -g) if k == "toglie" else smin(F, g, k))
        for f in s.get("gonfia", ()):  # rilievi: parafanghi, nervature
            F = F - f(x[:, None, None], y[None, :, None], z[None, None])
        self.half = S = solid(F.astype(np.float32), x, y, z)
        S.p[S.p[:, 0] < h * 0.02, 0] = 0
        self.mid = s.get("mezzo", 0.0)
        self._tree = None
        # bordo dei passaruota appena sporgente
        if "ruote" in s:
            r = s["arco"]
            for zw in s["ruote"]:
                d = np.hypot(S.p[:, 2] - zw, S.p[:, 1] - s["raggio"]) - r
                k = s.get("labbro", 0.010) * bell(d - 0.012, 0.014) * smooth(0.5, 0.8, np.abs(S.n[:, 0]))
                S.p[:, 0] += k
        S.tag = np.zeros(len(S.f), int)

    def view(self, v, p, n):
        if v == "lato":
            return p[:, 2], p[:, 1], np.ones(len(p), bool)
        if v == "muso":
            return p[:, 0], p[:, 1], (p[:, 2] < self.mid) & (n[:, 2] < 0.35)
        if v == "coda":
            return p[:, 0], p[:, 1], (p[:, 2] > self.mid) & (n[:, 2] > -0.35)
        return p[:, 0], p[:, 2], n[:, 1] > 0.25  # alto

    def hit(self, o, d, reach=9):
        """Punto e normale della lamiera lungo un raggio (meta' destra)."""
        if self._tree is None:
            import bpy  # noqa: F401
            from mathutils.bvhtree import BVHTree
            self._tree = BVHTree.FromPolygons(self.half.p.tolist(), self.half.f.tolist())
        h = self._tree.ray_cast(o, d, reach)
        return (np.array(h[0]), np.array(h[1])) if h[0] is not None else None

    def side(self, z, y):
        h = self.hit((3, y, z), (-1, 0, 0))
        return h[0][0] if h else 0

    def front(self, x, y):
        h = self.hit((max(x, 1e-3), y, -20), (0, 0, 1), 40)
        return h[0][2] if h else self.s["z"][0]

    def rear(self, x, y):
        h = self.hit((max(x, 1e-3), y, 20), (0, 0, -1), 40)
        return h[0][2] if h else self.s["z"][1]

    def top(self, x, z):
        h = self.hit((max(x, 1e-3), 9, z), (0, -1, 0), 20)
        return h[0][1] if h else 0

    def panels(self, budget=1.0):
        """Ritaglia la lamiera: ogni voce di `tagli` e' (vista, contorno, fasce, incasso)."""
        S, s = self.half, self.s
        keep = np.ones(len(S.f), bool)
        jobs = []
        for t in s["tagli"]:
            poly = chaikin(t["p"], t.get("tondo", 2), t.get("k", 0.2)) if not t.get("linea") else None
            jobs.append((t, poly))
        def dist(t, poly, p, n):
            a, b, ok = self.view(t["v"], p, n)
            if t.get("dove"):
                ok &= t["dove"](p, n)
            d = signed_line(t["p"], a, b) if poly is None else sdf(poly, a, b)
            return d, ok
        for t, poly in jobs:
            for lv in sorted({q for lo, hi, _ in t["fasce"] for q in (lo, hi) if abs(q) < 0.5}):
                d, ok = dist(t, poly, S.p, S.n)
                S.cut(d - lv, ok)
        if "ruote" in s:
            for zw in s["ruote"]:
                S.cut(np.hypot(S.p[:, 2] - zw, S.p[:, 1] - s["raggio"]) - s["arco"])
        c, cn = S.centers(), S.n[S.f].mean(1)
        reg = np.zeros(len(S.f), int)
        names, depth = [("vernice", 0.0)], None
        for t, poly in jobs:
            d, ok = dist(t, poly, c, cn)
            for lo, hi, mat in t["fasce"]:
                m = ok & (d > lo) & (d < hi)
                if t.get("sotto"):
                    m &= np.isin(reg, [i for i, q in enumerate(names) if q[0] in t["sotto"]])
                if mat is None:
                    reg[m] = -1
                    continue
                key = (mat, t.get("incasso", 0.0) if mat not in ("gomma", "vernice") else 0.0)
                if key not in names:
                    names.append(key)
                reg[m] = names.index(key)
        if "ruote" in s:
            inner = s["interno"]
            for zw in s["ruote"]:
                reg[(np.hypot(c[:, 2] - zw, c[:, 1] - s["raggio"]) < s["arco"]) & (c[:, 0] > inner)] = -1
        # fondo piatto e scuro
        reg[(cn[:, 1] < -0.8) & (c[:, 1] < s["fondo"] + 0.12) & (reg == 0)] = names.index(("plastica", 0.0)) if ("plastica", 0.0) in names else self._name(names, ("plastica", 0.0))
        self.reg, self.names = reg, names
        for i, (mat, dep) in enumerate(names):
            m = reg == i
            if not m.any():
                continue
            used, inv = np.unique(S.f[m], return_inverse=True)
            p, n, f = S.p[used], S.n[used], inv.reshape(-1, 3)
            color, rough, metal, cls = MAT[mat] if mat in MAT else s["materiali"][mat]
            area = np.linalg.norm(np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]]), axis=1).sum() / 2
            want = (900 + 1500 * area) * budget if mat == "vernice" else (160 + 1300 * area) * budget if mat != "giunto" else (300 + 13000 * area) * budget
            r = min(1, want / len(f))
            if r < 0.95:
                p, f, n = decimate(p, f, r, n)
                n /= np.linalg.norm(n, axis=1, keepdims=True)
            q = p - n * dep
            g, clear = ("vetri", s.get("tinta_vetri", 120)) if cls == GLASS else ("corpo", 255)
            for a in (0, 1):
                P, N, G = (q, n, f) if a == 0 else (q * [-1, 1, 1], n * [-1, 1, 1], f[:, ::-1])
                self.m.add(P, G, N, color, rough, metal, cls, group=g, alpha=clear)
                if dep and mat != "giunto":  # spalletta fra lamiera e pezzo incassato
                    e = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), axis=1)
                    o = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
                    _, first, count = np.unique(e, axis=0, return_index=True, return_counts=True)
                    b = o[first[count == 1]]
                    b = b[~((p[b[:, 0], 0] < 1e-3) & (p[b[:, 1], 0] < 1e-3))]
                    k = len(b)
                    W = np.concatenate([p[b[:, 0]], p[b[:, 1]], q[b[:, 0]], q[b[:, 1]]]) * ([1, 1, 1] if a == 0 else [-1, 1, 1])
                    i_ = np.arange(k)
                    T = np.concatenate([np.stack([i_, i_ + k, i_ + 2 * k], 1), np.stack([i_ + k, i_ + 3 * k, i_ + 2 * k], 1)])
                    self.m.add(W, T, None, 0x08090A, 0.7, 0, PLAIN, both=True)

    @staticmethod
    def _name(names, k):
        names.append(k)
        return len(names) - 1

    def arches(self):
        s = self.s
        r, R, inn = s["arco"], s["raggio"], s["interno"]
        for zw in s["ruote"]:
            a = np.linspace(-0.35, math.pi + 0.35, 44)
            y, z = R + np.sin(a) * (r - 0.001), zw + np.cos(a) * (r - 0.001)
            x = np.array([max(inn + 0.02, self.side(zz, max(yy, s["fondo"] + 0.03)) - 0.003) for yy, zz in zip(y, z)])
            y = np.minimum(np.maximum(y, s["fondo"] - 0.02), [self.top(xx - 0.05, zz) - 0.012 for xx, zz in zip(x, z)])
            p = np.concatenate([np.stack([x, y, z], 1), np.stack([np.full(len(a), inn), y, z], 1), [[inn, R * 0.8, zw]]])
            i, k = np.arange(len(a) - 1), len(a)
            f = np.concatenate([np.stack([i, i + k, i + 1], 1), np.stack([i + 1, i + k, i + k + 1], 1), np.stack([i + k, np.full(k - 1, 2 * k), i + k + 1], 1)])
            for q in ((p, f), flip((p, f))):
                self.m.add(*q, None, 0x0B0C0D, 0.95, both=True, group="corpo")

    def lining(self, z0, z1, floor, belt, tones, off=0.028):
        """Rivestimento interno: la lamiera vista da dentro, senza i vetri."""
        S = Sheet(self.half.p, self.half.f, self.half.n)
        S.tag = self.reg.copy()
        for ax, at in ((2, z0), (2, z1), (1, floor), (1, belt - 0.30), (1, belt - 0.12), (1, belt)):  # bordi netti
            S.cut(S.p[:, ax] - at)
        n = S.n.copy()
        for _ in range(6):  # lo scostamento segue la forma d'insieme, non le pieghe
            w = np.zeros_like(n)
            for k in range(3):
                np.add.at(w, S.f[:, k], n[S.f].sum(1))
            n = w / np.maximum(np.linalg.norm(w, axis=1, keepdims=True), 1e-9)
        c = S.centers()
        glass = [i for i, q in enumerate(self.names) if q[0] == "vetro"]
        keep = ~np.isin(S.tag, glass) & (c[:, 2] > z0) & (c[:, 2] < z1) & (c[:, 1] > floor)
        up = c[:, 1] - belt
        ceil, hide, dark = tones
        for tone, m in ((ceil, up > 0), (hide, (up > -0.30) & (up < -0.12)), (dark, (up < -0.30) | ((up > -0.12) & (up < 0)))):
            m = m & keep
            if not m.any():
                continue
            used, inv = np.unique(S.f[m], return_inverse=True)
            p, f, q = decimate(S.p[used], inv.reshape(-1, 3), min(1, 1400 / m.sum()), n[used])
            q /= np.linalg.norm(q, axis=1, keepdims=True)
            p = p - q * off
            for a in (0, 1):
                k = [1, 1, 1] if a == 0 else [-1, 1, 1]
                self.m.add(p * k, f[:, ::-1] if a == 0 else f, -q * k, tone, 0.9, group="dentro")

    def both(self, pf, *a, **k):
        self.m.add(*pf, None, *a, **k)
        self.m.add(*flip(pf), None, *a, **k)

    # ---- dettagli comuni ----
    def mirrors(self, z, y, big=1.0, color=None, arm=0.05):
        x = self.side(z, y - 0.05)
        shell = MAT["vernice"] if color is None else color
        self.both(move(rounded(0.19 * big, 0.125 * big, 0.085, 0.036, 4), x + arm + 0.085 * big, y, z, ry=-0.12), shell[0], shell[1], shell[2], shell[3])
        self.both(move(rounded(0.165 * big, 0.10 * big, 0.006, 0.002, 2), x + arm + 0.088 * big, y, z + 0.044, ry=-0.12), 0x8D9AA3, 0.03, 1.0)
        self.both(tube([(x - 0.02, y - 0.06, z - 0.005), (x + arm * 0.7, y - 0.045, z), (x + arm + 0.05, y - 0.02, z)], 0.017, 8, flat=1.5), *MAT["plastica"])

    def handle(self, z, y, chrome=False):
        x = self.side(z, y)
        self.both(move(rounded(0.012, 0.055, 0.17, 0.005, 2), x - 0.003, y, z), *MAT["giunto"])
        self.both(move(rounded(0.022, 0.026, 0.165, 0.010, 3), x + 0.012, y + 0.004, z), *(MAT["cromo"] if chrome else MAT["vernice"]))

    def wipers(self, z, pairs, rise=0.10):
        for x0, x1 in pairs:
            q = []
            for t in np.linspace(0, 1, 5):
                x = x0 + (x1 - x0) * t
                zz = z + 0.02 + rise * t ** 1.5
                h = self.hit((max(abs(x), 1e-3), 5, zz), (0, -1, 0), 9)
                q.append([x, h[0][1] + 0.014, zz])
            self.m.add(*tube(q, 0.006, 6), None, *MAT["gomma"])
            self.m.add(*move(cylinder(0.014, 0.03, 10, 1), *q[0]), None, *MAT["gomma"])

    def lamp(self, x, y, r, z=None, back=0.05, bulb=True):
        """Parabola tonda dentro un faro."""
        z = self.front(x, y) + 0.03 if z is None else z
        prof = [(r, 0), (r * 0.96, 0.012), (r * 0.75, back * 0.6), (r * 0.42, back * 0.9), (r * 0.2, back)]
        self.both(move(lathe(prof, 24, 2), x, y, z), 0xE4E8EA, 0.10, 0.95, HEAD, both=True)
        self.both(move(lathe([(r + 0.006, 0.004), (r + 0.006, -0.004), (r - 0.004, -0.006), (r - 0.004, 0.004)], 24, 2), x, y, z), *MAT["cromo"], both=True)
        self.both(move(ellipsoid(r * 0.24, r * 0.24, r * 0.3, 8), x, y, z + back * 0.55), 0xFFF6E0, 0.2, 0, HEAD)

    def bars(self, x1, ys, d=0.006, color="cromo", inset=0.012, x0=0.0):
        """Lamelle orizzontali della calandra, incurvate come il muso."""
        for y in ys:
            q = [[x, y, self.front(abs(x), y) + inset] for x in np.linspace(-x1, x1, 9)]
            if x0:
                q = [[x, y, self.front(abs(x), y) + inset] for x in np.linspace(x0, x1, 6)]
                self.both(tube(q, d, 6), *MAT[color])
            else:
                self.m.add(*tube(q, d, 6), None, *MAT[color])

    def strip(self, pts, r, color="gomma", flat=1.0, both=True):
        (self.both if both else lambda pf, *a: self.m.add(*pf, None, *a))(tube(pts, r, 8, flat=flat), *MAT[color])

    def around(self, y, x1, front, off=0.0, n=17):
        """Punti attorno al muso o alla coda alla quota y, da una fiancata all'altra."""
        q = []
        for x in np.linspace(-x1, x1, n):
            z = self.front(abs(x), y) if front else self.rear(abs(x), y)
            q.append([x, y, z + (-off if front else off)])
        return q

    def exhaust(self, x, y, z, r=0.026):
        self.m.add(*move(lathe([(r, -0.12), (r, 0.03), (r * 0.8, 0.03), (r * 0.8, -0.08), (1e-4, -0.08)], 16, 2), x, y, z), None, 0x9B9FA2, 0.25, 0.95, both=True)

    def plates(self, front, rear):
        for y, f in ((front, True), (rear, False)):
            if y is None:
                continue
            z = min(self.front(x, y + dy) for x in (0.0, 0.2) for dy in (-0.05, 0.05)) - 0.012 if f else max(self.rear(x, y + dy) for x in (0.0, 0.2) for dy in (-0.05, 0.05)) + 0.012
            self.at_plate.append([0, y, round(float(z), 3), 0 if f else 1])
            self.m.add(*move(rounded(0.43, 0.115, 0.012, 0.004, 2), 0, y, z + (0.007 if f else -0.007)), None, *MAT["plastica"])

    def seats(self, x, y, z, hide, dark=0x1B1C1F, back=True, bench=None, low=0.0, w=1.0):
        def one(xx, zz):
            self.m.add(*move(rounded(0.50 * w, 0.15, 0.50, 0.06, 4), xx, y - 0.02, zz, rx=-0.10), None, hide, 0.75, group="dentro")
            self.m.add(*move(rounded(0.48 * w, 0.62, 0.13, 0.055, 4), xx, y + 0.30, zz + 0.29, rx=0.24 + low), None, hide, 0.75, group="dentro")
            for k in (-1, 1):
                self.m.add(*move(rounded(0.09, 0.50, 0.17, 0.04, 3), xx + k * 0.215 * w, y + 0.27, zz + 0.25, rx=0.24 + low), None, dark, 0.8, group="dentro")
                self.m.add(*move(rounded(0.09, 0.12, 0.44, 0.04, 3), xx + k * 0.225 * w, y + 0.03, zz, rx=-0.10), None, dark, 0.8, group="dentro")
            self.m.add(*move(rounded(0.27, 0.17, 0.09, 0.04, 3), xx, y + 0.71, zz + 0.40 + low * 0.5, rx=0.15), None, hide, 0.75, group="dentro")
        bench = (*bench, 0.56)[:3] if bench else None
        for k in (-1, 1):
            one(k * x, z)
        if bench:
            self.m.add(*move(rounded(bench[1], 0.17, 0.50, 0.06, 4), 0, y - 0.01, bench[0]), None, hide, 0.75, group="dentro")
            self.m.add(*move(rounded(bench[1], bench[2], 0.14, 0.06, 4), 0, y + 0.01 + bench[2] / 2, bench[0] + 0.12 + bench[2] * 0.3, rx=0.26), None, hide, 0.75, group="dentro")

    def dash(self, sx, belt, gz, wide, hide, floor, dark=0x26282C, wood=None, vol=0.67, giu=0.05):
        """Plancia: gz = base del parabrezza."""
        top = belt - 0.03
        self.at_wheel, self.at_dials = [sx, top - giu, gz + vol], [sx, top + 0.004, gz + 0.527]
        self.m.add(*move(rounded(wide, 0.20, 0.42, 0.07, 5), 0, top - 0.115, gz + 0.32), None, dark, 0.85, group="dentro")
        self.m.add(*move(rounded(wide, 0.03, 0.36, 0.012, 2), 0, top - 0.03, gz + 0.21), None, 0x1C1E21, 0.9, group="dentro")
        self.m.add(*move(rounded(0.36, 0.105, 0.20, 0.035, 3), sx, top + 0.004, gz + 0.42), None, dark, 0.85, group="dentro")
        self.m.add(*move(rounded(wide - 0.06, 0.035, 0.012, 0.005, 2), 0, top - 0.13, gz + 0.532), None, wood or hide, 0.35, group="dentro")
        self.m.add(*move(rounded(0.28, 0.24, 0.05, 0.02, 3), 0, top - 0.16, gz + 0.52, rx=-0.15), None, 0x17181B, 0.6, group="dentro")
        for x in (-wide / 2 + 0.12, -0.07, 0.07, wide / 2 - 0.12):
            self.m.add(*move(rounded(0.10, 0.05, 0.02, 0.008, 2), x, top - 0.075, gz + 0.538), None, 0x08090A, 0.5, group="dentro")
        for x in (-0.07, 0, 0.07):
            self.m.add(*move(cylinder(0.017, 0.025, 14, 2), x, top - 0.225, gz + 0.555), None, 0x3A3D41, 0.4, 0.3, group="dentro")
        self.m.add(*move(rounded(wide, 0.55, 0.03, 0.01, 1), 0, top - 0.36, gz + 0.16), None, 0x121315, 0.95, group="dentro")
        self.m.add(*move(rounded(0.24, 0.26, 0.95, 0.04, 3), 0, floor + 0.13, gz + 0.98), None, 0x1D1F22, 0.75, group="dentro")
        self.m.add(*move(cylinder(0.010, 0.17, 10, 1), 0, floor + 0.33, gz + 0.86, rx=0.2), None, 0x9A9EA2, 0.3, 0.8, group="dentro")
        self.m.add(*move(ellipsoid(0.027, 0.032, 0.027, 10), 0, floor + 0.42, gz + 0.88), None, 0x0C0D0E, 0.4, group="dentro")
        self.m.add(*move(rounded(0.24, 0.065, 0.025, 0.012, 3), 0, self.top(0, gz + 0.72) - 0.10, gz + 0.70), None, 0x0C0D0E, 0.5, group="dentro")


def steering(r=0.185, thin=False):
    m = Model()
    m.add(*tube([(r * math.cos(a), r * math.sin(a), 0) for a in np.linspace(0, 2 * math.pi, 25)[:-1]], 0.012 if thin else 0.0155, 10, closed=True), None, 0x131416, 0.55)
    m.add(*move(rounded(0.13, 0.10, 0.045, 0.02, 4), 0, 0, 0.004), None, 0x17181A, 0.6)
    for a in (math.pi, 0, -math.pi / 2):
        m.add(*tube([(0.03 * math.cos(a), 0.03 * math.sin(a), 0.004), (r * math.cos(a), r * math.sin(a), 0)], 0.013, 8, flat=0.5), None, 0x2B2D30 if not thin else 0xB9BDC0, 0.45, 0.2 if not thin else 0.9)
    return m


def wheel(R, width, rim, style, alloy=0xB6BBBF, face=0.6, wall=0.0, aperta=False):
    """Ruota con l'esterno verso +x. style: funzione (r, a) -> distanza 2D del disegno delle razze."""
    from skimage.measure import marching_cubes
    m, w = Model(), width / 2
    tread = [(R - 0.004, -w * 0.80), (R, -w * 0.72)]
    for g in (-0.42, 0.0, 0.42):
        tread += [(R, w * g - 0.007), (R - 0.008, w * g - 0.005), (R - 0.008, w * g + 0.005), (R, w * g + 0.007)]
    tread += [(R, w * 0.72), (R - 0.004, w * 0.80)]
    sm = lambda k: [(rim - 0.004, k * w * 0.84), (rim + 0.012, k * w * 0.98), (rim + (R - rim) * 0.45, k * w * 1.05), (R - 0.022, k * w * 0.99)]
    prof = sm(-1) + tread + sm(1)[::-1]
    p, f = lathe(prof, 56)
    col = np.tile(hexrgb(0x17181A), (len(p), 1))
    rad = np.hypot(p[:, 1], p[:, 2])
    col[(rad < R - 0.006) & (rad > R - 0.0085)] = hexrgb(0x050505)
    if wall:  # fascia bianca delle gomme d'epoca
        col[(p[:, 0] > 0) & (rad < rim + (R - rim) * 0.5) & (rad > rim + 0.006)] = hexrgb(0xDEDBD2)
    m.add(p, f, None, col, 0.86, crease=50)
    m.add(*lathe([(rim - 0.002, -w * 0.86), (rim - 0.022, -w * 0.5), (rim - 0.03, 0), (rim - 0.022, w * 0.7), (rim - 0.002, w * 0.86), (rim + 0.006, w * 0.95), (rim + 0.004, w * 1.0), (rim - 0.008, w * 0.97)], 56), None, alloy, 0.24, 0.9, both=True)
    if not aperta:  # fondo del cerchio e disco del freno
        m.add(*move(cylinder(rim - 0.02, 0.01, 32), -w * 0.4), None, 0x0A0B0C, 0.9)
        m.add(*move(cylinder(rim * 0.72, 0.022, 36), -w * 0.02), None, 0x6F7376, 0.35, 0.85)
    h = 0.0042
    g = np.arange(-rim - 3 * h, rim + 3.5 * h, h)
    x = np.arange(0, 0.13, h)
    Y, Z = np.meshgrid(g, g, indexing="ij")
    r, a = np.hypot(Y, Z), np.arctan2(Z, Y)
    d2, xf, th = style(r, a, rim)
    X = x[:, None, None]
    F = rmax(np.broadcast_to(d2, (len(x),) + d2.shape), np.abs(X - 0.065 - xf) - th, 0.006)
    v, t, _, _ = marching_cubes(F.astype(np.float32), 0, spacing=(h, h, h))
    from scipy.ndimage import map_coordinates
    n = np.stack([map_coordinates(q, (v / h).T, order=1) for q in np.gradient(F)], 1)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    v = v + [0, g[0], g[0]] + [w * face - 0.065, 0, 0]
    if (np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]) * n[t[:, 0]]).sum() < 0:
        t = t[:, ::-1]
    v, t, n = decimate(v, t, min(1, 3400 / len(t)), n)
    m.add(v, t, n / np.linalg.norm(n, axis=1, keepdims=True), alloy, 0.27, 0.85)
    for i in range(0 if aperta else 5):
        a = i / 5 * 2 * math.pi + 0.3
        m.add(*move(cylinder(0.0085, 0.02, 6), w * face + 0.006, 0.052 * math.cos(a), 0.052 * math.sin(a)), None, 0x5C6064, 0.4, 0.9)
    return m


def spokes(n, w0=0.030, w1=0.022, twin=0.0, dish=0.03, thick=0.013):
    def f(r, a, rim):
        s = 2 * math.pi / n
        b = (a + s / 2) % s - s / 2
        d = np.full(r.shape, 1.0)
        for o in ((-twin, twin) if twin else (0,)):
            y, z = r * np.cos(b), r * np.sin(b)
            t = np.clip((y - 0.04) / (rim - 0.05), 0, 1)
            k = np.abs(z - o * t) - (w0 + (w1 - w0) * t) / (2 if twin else 1.0)
            d = smin(d, np.maximum(k, 0.02 - y), 0.012)
        d = smin(d, r - 0.075, 0.02)
        d = smin(d, np.abs(r - (rim - 0.012)) - 0.010, 0.012)
        return np.maximum(d, r - rim + 0.003), -dish * np.sin(np.clip(r / rim, 0, 1) * math.pi) + 0.006 * (r < 0.03), np.full(r.shape, thick)
    return f


def steelcap(r, a, rim):
    """Cerchio in lamiera con coppa cromata e feritoie."""
    b = (a + math.pi / 8) % (math.pi / 4) - math.pi / 8
    slot = np.maximum(np.abs(r - rim * 0.80) - 0.012, np.abs(b) * r - 0.030)
    d = np.maximum(r - rim + 0.003, -slot)
    return d, 0.028 * bell(r, rim * 0.36) - 0.02 * smooth(rim * 0.55, rim * 0.8, r) + 0.012 * smooth(rim * 0.9, rim, r), np.full(r.shape, 0.008)


def write(name, v, wheels, steer, extras, lods=(0.18, 0.045)):
    body = finish(v.m.join(skip=("vetri",)))
    if not any(x["group"] == "vetri" for x in v.m.parts):  # serve sempre una maglia, anche vuota di senso
        v.m.add(*move(ellipsoid(0.001, 0.001, 0.001, 4), 0, 0.5, 0), None, *MAT["vetro"], group="vetri")
    glass = finish(v.m.join(("vetri",)))
    glass["mat"][:, 0] = 255
    w = finish(wheels.join(), 0.12, floor=False)
    s = finish(steer.join(), 0.1, 16, floor=False) if steer else None
    # da lontano: interni esclusi, vetri opachi, ruote comprese
    q = v.m.join(skip=("dentro",))
    far = finish(q, 0.5, 14)
    opaque = far["mat"][:, 3] == GLASS * 20
    far["mat"][opaque, 3] = 0
    far["mat"][opaque, 0] = 255
    ww = lighter(w, 0.10)
    parts = [far]
    for z in v.s["ruote"]:
        for k in (-1, 1) if v.s["carreggiata"] else (1,):
            t = {a: b.copy() for a, b in ww.items()}
            m = np.array([k, 1, k])
            t["pos"] = t["pos"] * m + [k * v.s["carreggiata"], v.s["raggio"], z]
            t["nor"] = t["nor"] * m
            parts.append(t)
    o = np.cumsum([0] + [len(t["pos"]) for t in parts])
    far = {k: np.concatenate([t[k] + (i if k == "idx" else 0) for t, i in zip(parts, o)]) for k in far}
    meshes = dict(corpo=body, vetri=glass, ruota=w, volante=s, medio=lighter(far, lods[0]), lontano=lighter(far, lods[1]))
    if s is None:
        del meshes["volante"]
    extras = dict(targhe=v.at_plate, volante=v.at_wheel, quadro=v.at_dials, raggio=v.s["raggio"], carreggiata=v.s["carreggiata"], assi=v.s["ruote"]) | extras
    size = glb(USCITA / f"{name}.glb", meshes, extras)
    print(name, {k: len(m["idx"]) for k, m in meshes.items()}, f"{size // 1024} KB")


INF = 9.0
finestra = lambda v, p, **k: dict(v=v, p=p, fasce=[(-INF, -0.020, "vetro"), (-0.020, 0.0, "gomma")], incasso=0.005, **k)
giunto = lambda v, p, w=0.0035, **k: dict(v=v, p=p, fasce=[(-w, w, "giunto")], incasso=0.004, sotto=("vernice", "plastica"), **k)


def berlina():
    s = dict(z=(-2.42, 2.44), larga=0.95, alta=1.47, fondo=0.19, ruote=(-1.4, 1.42), carreggiata=0.8, raggio=0.335, arco=0.372, interno=0.62, mezzo=0.1)
    scocca = Block(
        side=[(-2.30, 0.20), (-2.36, 0.30), (-2.385, 0.47), (-2.36, 0.60), (-2.30, 0.715), (-2.17, 0.79), (-1.6, 0.885), (-0.92, 0.955), (0, 0.975), (1.4, 1.0), (2.15, 1.005), (2.335, 0.985, 1), (2.37, 0.80), (2.40, 0.55), (2.385, 0.36), (2.28, 0.24), (1.9, 0.19), (-1.9, 0.19)],
        front=[(0, 0.18), (0.76, 0.18), (0.855, 0.24), (0.895, 0.42), (0.912, 0.60), (0.922, 0.735, 1), (0.905, 0.80), (0.885, 0.90), (0.82, 0.985), (0.6, 1.03), (0, 1.03)],
        plan=[(0, -2.40), (0.42, -2.385), (0.70, -2.31), (0.835, -2.13), (0.885, -1.8), (0.912, -1.35), (0.925, -0.5), (0.925, 0.8), (0.915, 1.6), (0.885, 2.05), (0.81, 2.32), (0.62, 2.405), (0, 2.42)], r=0.045, r2=0.05, bow=(0.05, 0.03), crown=0.055)
    tetto = Block(
        side=[(-1.06, 0.86), (-1.00, 0.945), (-0.62, 1.165), (-0.26, 1.345), (0.02, 1.425), (0.45, 1.45), (0.95, 1.43), (1.24, 1.375), (1.62, 1.165), (1.93, 1.0), (2.0, 0.86)],
        front=[(0, 0.8), (0.845, 0.8), (0.835, 0.96), (0.735, 1.18), (0.625, 1.375), (0.54, 1.455), (0, 1.47)],
        plan=[(0, -1.2), (0.60, -1.12), (0.78, -0.9), (0.835, -0.5), (0.845, 0.4), (0.83, 1.1), (0.76, 1.65), (0.62, 1.95), (0, 2.06)], r=0.05, r2=0.12, bow=(0.20, 0.13), crown=0.05)
    s["volumi"] = [(scocca, 0), (tetto, 0.025)]
    s["gonfia"] = [lambda x, y, z: 0.020 * sum(bell(np.hypot(z - w, (y - 0.42) * 0.8) - 0.40, 0.075) for w in s["ruote"]) * smooth(0.6, 0.8, x)]
    sotto = lambda y: (lambda p, n: p[:, 1] < y)
    s["tagli"] = [
        # paraurti: stacco dalla carrozzeria e fascia grezza
        giunto("muso", [(-1, 0.05), (1, 0.05), (1, 0.565), (-1, 0.565)], tondo=0), giunto("coda", [(-1, 0.05), (1, 0.05), (1, 0.60), (-1, 0.60)], tondo=0),
        dict(v="lato", p=[(-1.02, 0.50), (0.97, 0.50), (0.97, 0.555), (-1.02, 0.555)], tondo=1, fasce=[(-INF, 0, "gomma")]),
        dict(v="lato", p=[(-3, 0.0), (3, 0.0), (3, 0.265), (-3, 0.265)], tondo=0, fasce=[(-INF, 0, "plastica")]),
        # vetri laterali
        dict(v="lato", p=[(-0.80, 0.965), (-0.50, 1.150), (-0.12, 1.335), (0.10, 1.372), (0.62, 1.385), (1.02, 1.36), (1.26, 1.28), (1.50, 1.115), (1.62, 1.005), (1.5, 0.985), (0, 0.968)], tondo=2, k=0.16, fasce=[(-INF, 0, "gomma")], dove=lambda p, n: np.abs(n[:, 0]) > 0.35),
        dict(v="lato", p=[(-0.70, 0.985), (-0.44, 1.14), (-0.10, 1.305), (0.10, 1.345), (0.315, 1.352), (0.315, 0.99)], tondo=1, k=0.12, fasce=[(-INF, 0, "vetro")], incasso=0.006, dove=lambda p, n: np.abs(n[:, 0]) > 0.35),
        dict(v="lato", p=[(0.385, 0.992), (0.385, 1.354), (0.62, 1.358), (0.98, 1.336), (1.085, 1.30), (1.085, 1.004)], tondo=1, k=0.12, fasce=[(-INF, 0, "vetro")], incasso=0.006, dove=lambda p, n: np.abs(n[:, 0]) > 0.35),
        dict(v="lato", p=[(1.125, 1.006), (1.125, 1.285), (1.24, 1.245), (1.44, 1.115), (1.53, 1.012)], tondo=1, k=0.12, fasce=[(-INF, 0, "vetro")], incasso=0.006, dove=lambda p, n: np.abs(n[:, 0]) > 0.35),
        # parabrezza e lunotto
        finestra("muso", [(-0.655, 0.992), (0.655, 0.992), (0.62, 1.10), (0.528, 1.34), (0.47, 1.375), (0, 1.39), (-0.47, 1.375), (-0.528, 1.34), (-0.62, 1.10)], k=0.12, dove=lambda p, n: (p[:, 2] > -1.12)),
        finestra("coda", [(-0.60, 1.075), (0.60, 1.075), (0.575, 1.14), (0.50, 1.33), (0.44, 1.362), (0, 1.375), (-0.44, 1.362), (-0.50, 1.33), (-0.575, 1.14)], k=0.12, dove=lambda p, n: (p[:, 2] < 1.99) & (p[:, 2] > 0.9)),
        # porte, cofano, baule, sportello del carburante
        giunto("lato", [(-0.99, 0.31), (-1.0, 0.70), (-0.92, 0.97), (-0.47, 1.19), (-0.10, 1.372), (0.35, 1.398), (0.35, 0.31)], k=0.12, tondo=1), giunto("lato", [(0.35, 0.31), (0.35, 1.398), (0.66, 1.41), (1.11, 1.36), (1.14, 0.80), (1.02, 0.62), (0.96, 0.45), (0.93, 0.31)], k=0.12, tondo=1),
        giunto("lato", [(1.66, 0.76), (1.80, 0.76), (1.80, 0.90), (1.66, 0.90)], w=0.0025, k=0.15),
        giunto("alto", [(-0.70, -1.055), (-0.74, -1.6), (-0.70, -2.12), (-0.62, -2.21), (0.62, -2.21), (0.70, -2.12), (0.74, -1.6), (0.70, -1.055)], k=0.1),
        giunto("alto", [(-0.66, 2.02), (0.66, 2.02), (0.72, 2.12), (0.72, 2.6), (-0.72, 2.6), (-0.72, 2.12)], tondo=1, k=0.1), giunto("coda", [(-0.42, 0.62), (0.42, 0.62), (0.45, 0.99), (0.70, 1.2), (-0.7, 1.2), (-0.45, 0.99)], tondo=1, k=0.08, dove=lambda p, n: n[:, 1] < 0.6),
        # calandra, fari, frecce
        dict(v="muso", p=[(-0.26, 0.605), (0.26, 0.605), (0.285, 0.70), (-0.285, 0.70)], k=0.10, fasce=[(-INF, -0.009, "griglia"), (-0.009, 0.003, "cromo")], incasso=0.004), dict(v="muso", p=[(-0.42, 0.255), (0.42, 0.255), (0.47, 0.36), (-0.47, 0.36)], fasce=[(-INF, 0, "griglia")], incasso=0.02),
        dict(v="muso", p=[(0.31, 0.595), (0.33, 0.705), (0.66, 0.725), (0.665, 0.60)], k=0.1, fasce=[(-INF, -0.007, "faro_dentro"), (-0.007, 0.0, "nero")], incasso=0.045),
        dict(v="muso", p=[(0.672, 0.60), (0.668, 0.725), (0.80, 0.735), (0.95, 0.74), (0.95, 0.615)], k=0.1, fasce=[(-INF, -0.004, "freccia"), (-0.004, 0.0, "nero")], incasso=0.002, dove=lambda p, n: p[:, 2] < -2.17),
        dict(v="muso", p=[(0.55, 0.27), (0.57, 0.36), (0.74, 0.37), (0.75, 0.28)], fasce=[(-INF, 0, "faro_dentro")], incasso=0.02),
        # fanali posteriori: rosso, arancio, retromarcia
        dict(v="coda", p=[(0.45, 0.70), (0.43, 0.925), (0.97, 0.955), (0.97, 0.69)], k=0.1, fasce=[(-INF, -0.006, "coda"), (-0.006, 0, "nero")], incasso=0.002, dove=lambda p, n: p[:, 2] > 2.04),
        dict(v="coda", p=[(0.45, 0.835), (0.45, 0.905), (0.97, 0.93), (0.97, 0.85)], tondo=0, fasce=[(-INF, 0, "freccia")], incasso=0.002, sotto=("coda",)),
        dict(v="coda", p=[(0.45, 0.70), (0.45, 0.77), (0.60, 0.77), (0.60, 0.70)], tondo=0, fasce=[(-INF, 0, "retro")], incasso=0.002, sotto=("coda",)),
        dict(v="coda", p=[(-0.27, 0.72), (0.27, 0.72), (0.27, 0.865), (-0.27, 0.865)], k=0.08, fasce=[(-INF, 0, "nero")], incasso=0.012), dict(v="coda", p=[(-0.95, 0.36), (0.95, 0.36), (0.95, 0.415), (-0.95, 0.415)], tondo=0, fasce=[(-INF, 0, "gomma")], dove=lambda p, n: p[:, 2] > 1.95),
        dict(v="muso", p=[(-0.95, 0.43), (0.95, 0.43), (0.95, 0.485), (-0.95, 0.485)], tondo=0, fasce=[(-INF, 0, "gomma")], dove=lambda p, n: p[:, 2] < -1.95),
    ]
    s["materiali"] = dict(faro_dentro=(0x34383B, 0.3, 0.6, PLAIN))
    v = Vehicle(s)
    v.panels()
    v.arches()
    v.lining(-0.98, 1.75, 0.30, 0.98, (0xB9B3A6, 0x5A4C3F, 0x1E2023))
    for x, r in ((0.415, 0.047), (0.565, 0.052)):
        v.lamp(x, 0.655, r)
    v.lamp(0.65, 0.32, 0.034)
    # vetro dei fari, appena curvo sopra le parabole
    lens(v, [(0.318, 0.602), (0.337, 0.698), (0.653, 0.718), (0.658, 0.607)])
    v.bars(0.262, [0.628, 0.652, 0.676], 0.0045, "cromo", 0.004)
    v.m.add(*move(ellipsoid(0.030, 0.030, 0.008, 12), 0, 0.652, v.front(0, 0.652) - 0.006), None, *MAT["cromo"])
    for x in np.arange(-0.4, 0.41, 0.1):
        v.m.add(*move(rounded(0.012, 0.09, 0.012, 0.004, 1), x, 0.307, v.front(abs(x), 0.307) + 0.012), None, *MAT["plastica"])
    v.mirrors(-0.60, 1.055)
    v.handle(0.17, 0.835)
    v.handle(1.02, 0.86)
    v.wipers(-1.03, [(-0.60, -0.05), (0.02, 0.58)])
    v.plates(0.40, 0.79)
    v.exhaust(-0.52, 0.225, 2.36)
    v.exhaust(-0.59, 0.225, 2.36)
    # filo cromato alla base dei vetri e antenna sul tetto
    v.strip([(v.side(z, 0.972) + 0.004, 0.974 + 0.012 * (z + 0.75) / 2.3, z) for z in np.linspace(-0.76, 1.56, 12)], 0.0065, "cromo")
    v.m.add(*move(ellipsoid(0.018, 0.03, 0.06, 10), 0, v.top(0, 1.12) + 0.012, 1.12), None, *MAT["nero"])
    v.seats(0.37, 0.47, 0.2, 0x4C4138, bench=(1.06, 1.20))
    v.dash(-0.37, 0.95, -0.95, 1.42, 0x5B4027, 0.28, wood=0x5B3A1E)
    v.m.add(*move(rounded(1.45, 0.03, 2.7, 0.01, 1), 0, 0.27, 0.35), None, 0x16171A, 0.95, group="dentro")
    v.m.add(*move(rounded(1.3, 0.03, 0.5, 0.01, 1), 0, 0.99, 1.62), None, 0x1B1C1E, 0.95, group="dentro")
    return v, wheel(0.335, 0.215, 0.232, spokes(10, 0.013, 0.011, dish=0.022), 0xC3C7CA), steering()


def lens(v, poly, view="muso", tint=0xE8EEF0, alpha=46, off=0.002):
    """Copertura trasparente che segue la lamiera, ritagliata in vista frontale."""
    p = chaikin(poly, 2, 0.1)
    from shapely.geometry import Point, Polygon
    P = Polygon(p)
    x0, y0, x1, y1 = P.bounds
    gx, gy = np.linspace(x0, x1, 15), np.linspace(y0, y1, 8)
    q, idx, f = [], {}, []
    for i, x in enumerate(gx):
        for j, y in enumerate(gy):
            c = P.exterior.interpolate(P.exterior.project(Point(x, y))) if not P.contains(Point(x, y)) else Point(x, y)
            idx[i, j] = len(q)
            z = v.front(c.x, c.y) - off if view == "muso" else v.rear(c.x, c.y) + off
            q.append((c.x, c.y, z))
    for i in range(len(gx) - 1):
        for j in range(len(gy) - 1):
            a, b, c, d = idx[i, j], idx[i + 1, j], idx[i + 1, j + 1], idx[i, j + 1]
            f += [[a, c, b], [a, d, c]] if view == "muso" else [[a, b, c], [a, c, d]]
    for pf in ((np.array(q), np.array(f)), flip((np.array(q), np.array(f)))):
        v.m.add(*pf, None, tint, 0.05, 0, GLASS, group="vetri", alpha=alpha)


if __name__ == "__main__":
    from flotta import TUTTI
    for name in sys.argv[1:] or ["berlina", *TUTTI]:
        body, rim, hand, *lod = (berlina if name == "berlina" else TUTTI[name])()
        write(name, body, rim, hand, {}, *lod)
