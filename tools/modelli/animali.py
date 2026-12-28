"""Genera gli animali: python tools/modelli/animali.py [nome ...]. Metri, piedi (o pelo dell'acqua) a quota 0, muso verso -z.

Ogni animale e' un elenco di masse, ciascuna legata a un osso; il corpo e' la loro unione liscia. I pesi vengono dalla distanza dalle masse.
"""
import math
import sys
from multiprocessing import Pool

import numpy as np

from comune import USCITA, glb, smooth
from lamiera import Model, ellipsoid, finish, flip, hexrgb, lighter, move, smin, solid, tube

V = lambda *a: np.array(a, float)
C = lambda c: np.array(hexrgb(c))


class Mass:
    """Capsula conica fra a e b; `s` schiaccia i raggi lungo gli assi."""

    def __init__(self, bone, a, b, ra, rb, k=0.03, s=(1, 1, 1)):
        self.bone, self.a, self.b, self.ra, self.rb, self.k, self.s = bone, V(*a), V(*b), ra, rb, k, V(*s)

    def field(self, p):
        ab = self.b - self.a
        t = np.clip(((p - self.a) @ ab) / max(ab @ ab, 1e-12), 0, 1)
        q = (p - self.a - t[..., None] * ab) / self.s
        r = self.ra + (self.rb - self.ra) * t
        return (np.sqrt((q * q).sum(-1)) - r) * self.s.min()

    def mirrored(self):
        n = self.bone[:-1] + "0" if self.bone[-1] == "1" else self.bone
        return Mass(n, self.a * [-1, 1, 1], self.b * [-1, 1, 1], self.ra, self.rb, self.k, self.s)


def pair(ms):
    return [x for m in ms for x in (m, m.mirrored())]


def noise(p, size, seed=1):
    from scipy.ndimage import map_coordinates
    g = np.random.default_rng(seed).random((32, 32, 32))
    return map_coordinates(g, (p / size).T, order=1, mode="grid-wrap") * 2 - 1


def blend(a, b, t):
    t = np.clip(t, 0, 1)[:, None]
    return a * (1 - t) + b * t


class Beast:
    def __init__(self, masses, joints, h):
        self.masses, self.joints, self.h = masses, joints, h
        self.names = list(joints)

    def field(self, p):
        d = None
        for m in self.masses:
            e = m.field(p)
            d = e if d is None else smin(d, e, m.k)
        return d

    def onto(self, o, d):
        """Punto della pelle uscendo da o lungo d."""
        o, d = V(*o), V(*d) / np.linalg.norm(d)
        t = np.linspace(0, 0.4, 1600)
        k = np.argmax(self.field(o + t[:, None] * d) > 0)
        return o + t[k] * d

    def skin(self):
        lo = np.min([np.minimum(m.a - m.ra * m.s, m.b - m.rb * m.s) for m in self.masses], 0) - 3 * self.h
        hi = np.max([np.maximum(m.a + m.ra * m.s, m.b + m.rb * m.s) for m in self.masses], 0) + 3 * self.h
        ax = [np.arange(lo[k], hi[k], self.h) for k in range(3)]
        g = np.stack(np.meshgrid(*ax, indexing="ij"), -1)
        return solid(self.field(g), *ax)

    def weights(self, p, soft):
        """Quattro ossa per vertice."""
        d = np.full((len(p), len(self.names)), 9.0)
        for m in self.masses:
            i = self.names.index(m.bone)
            d[:, i] = np.minimum(d[:, i], m.field(p))
        w = np.exp(-(d - d.min(1, keepdims=True)) / soft)
        o = np.argsort(-w, 1)[:, :4]
        w = np.take_along_axis(w, o, 1)
        w = np.round(w / w.sum(1, keepdims=True) * 255)
        w[:, 0] += 255 - w.sum(1)
        return o, w


def bake(name, beast, tint, extra, tris, extras, wings=None, rough=0.86, floor=True):
    """Pelle + pezzi rigidi (occhi, naso, becco, zampe), due livelli di dettaglio, pesi."""
    s = beast.skin()
    m = Model()
    m.add(s.p, s.f, s.n, np.clip(tint(s.p, s.n), 0, 1), rough)
    base = finish(m.join(), 0.25, 20, floor)
    out = {}

    def rig(q, fixed=None):
        j, w = beast.weights(q["pos"], beast.h * 2.2)
        if fixed is not None:
            j, w = np.tile([fixed, 0, 0, 0], (len(j), 1)), np.tile([255, 0, 0, 0], (len(j), 1))
        return q | dict(joints=j, weights=w)

    def solidi(items):
        r = []
        for bone, pf, color, ro in items:
            k = Model()
            k.add(*pf, None, color, ro, crease=60)
            r.append(rig(finish(k.join(), 0.02, 4, False) | {}, beast.names.index(bone)))
        return r

    def union(ps):
        o = np.cumsum([0] + [len(x["pos"]) for x in ps])
        return {k: np.concatenate([x[k] + (i if k == "idx" else 0) for x, i in zip(ps, o)]) for k in ps[0]}

    hard = solidi(extra)
    for lod, n in enumerate(tris):
        body = lighter(base, min(1, n / len(base["idx"])))
        out[f"posa{lod}"] = union([rig(body), *hard])
    if wings:
        # in volo: stesso corpo senza ali chiuse, ali distese a lamina
        body, sheets = wings
        b0 = body.skin()
        k = Model()
        k.add(b0.p, b0.f, b0.n, np.clip(tint(b0.p, b0.n), 0, 1), rough)
        b0 = finish(k.join(), 0.2, 12, False)
        for lod, n in enumerate(tris):
            out[f"volo{lod}"] = union([rig(lighter(b0, min(1, n * 0.7 / len(b0["idx"])))), *[x for x, e in zip(hard, extra) if not e[0].startswith("gamba")], *sheets])
    size = glb(USCITA / f"{name}.glb", out, dict(giunti={k: list(map(float, v)) for k, v in beast.joints.items()}, ossa=beast.names) | extras)
    print(name, {k: len(x["idx"]) for k, x in out.items()}, size // 1024, "KB", flush=True)


# ---------------------------------------------------------------- quadrupedi

def four(scale=1.0, muso=1.0, testa=1.0, magro=1.0, orecchie="basse", coda="media", pelo=0.0, collo=0.0, zampe=1.0, largo=1.0, h=0.0072):
    """Cane o gatto: proporzioni di un labrador alto 56 cm, da deformare."""
    HC = V(0, 0.678 + collo, -0.445 + collo * 0.4)
    H = lambda x, y, z: HC + V(x, y, z) * testa
    f = pelo
    ms = [
        Mass("petto", (0, 0.475, -0.19), (0, 0.485, 0.0), 0.128 + f, 0.122 + f, 0.05, (0.80 * largo, 1, 1)), Mass("petto", (0, 0.43, -0.17), (0, 0.45, 0.02), 0.110 + f, 0.095 * magro + f, 0.05, (0.78 * largo, 1, 1)),
        Mass("bacino", (0, 0.49, 0.0), (0, 0.505, 0.21), 0.108 * magro + f, 0.103 * magro + f, 0.05, (0.86 * largo, 1, 1)),
        Mass("collo", (0, 0.505, -0.225), HC + V(0, -0.022, 0.050), 0.106 + f * 1.4, 0.069 * testa + f, 0.06, (0.84, 1, 1)),
        Mass("testa", H(0, 0.004, 0.012), H(0, 0, -0.024), 0.070 * testa + f * 0.3, 0.064 * testa, 0.03, (0.97, 0.92, 1)),
        Mass("testa", H(0, -0.012, -0.045), H(0, -0.028, -0.045 - 0.122 * muso), 0.044 * testa, 0.031 * testa, 0.032, (0.92, 0.88, 1)), Mass("testa", H(0, -0.044, -0.03), H(0, -0.053, -0.04 - 0.098 * muso), 0.032 * testa, 0.019 * testa, 0.012, (0.95, 0.8, 1)),
    ]
    legs = [
        Mass("spalla1", (0.070 * largo, 0.475, -0.195), (0.082 * largo, 0.325, -0.150), 0.066, 0.043, 0.04, (0.72, 1, 1)), Mass("gomito1", (0.082 * largo, 0.325, -0.150), (0.082 * largo, 0.115, -0.165), 0.036, 0.0235, 0.02), Mass("zampa1", (0.082 * largo, 0.115, -0.165), (0.082 * largo, 0.045, -0.175), 0.0235, 0.024, 0.012),
        Mass("zampa1", (0.082 * largo, 0.030, -0.18), (0.082 * largo, 0.026, -0.215), 0.029, 0.026, 0.016, (1, 0.9, 1)),
        Mass("anca1", (0.060 * largo, 0.475, 0.205), (0.088 * largo, 0.315, 0.165), 0.092, 0.050, 0.045, (0.70, 1, 1)), Mass("ginocchio1", (0.088 * largo, 0.315, 0.165), (0.084 * largo, 0.165, 0.305), 0.044, 0.0235, 0.025, (0.85, 1, 1)), Mass("garretto1", (0.084 * largo, 0.165, 0.305), (0.084 * largo, 0.045, 0.285), 0.0235, 0.0225, 0.012),
        Mass("garretto1", (0.084 * largo, 0.029, 0.28), (0.084 * largo, 0.026, 0.245), 0.027, 0.0255, 0.016, (1, 0.9, 1)),
    ]
    if f:
        legs.append(Mass("anca1", (0.05, 0.42, 0.27), (0.07, 0.34, 0.25), 0.05 + f, 0.02, 0.04, (0.7, 1, 1)))
    if orecchie == "basse":
        legs.append(Mass("testa", H(0.056, 0.038, 0.012), H(0.083, -0.045, -0.002), 0.025 * testa, 0.030 * testa, 0.010, (0.34, 1, 1)))
    elif orecchie == "ritte":
        legs.append(Mass("testa", H(0.040, 0.045, 0.012), H(0.054, 0.132, 0.008), 0.036 * testa, 0.007 * testa, 0.014, (1, 1, 0.42)))
    else:
        legs.append(Mass("testa", H(0.042, 0.040, 0.004), H(0.057, 0.102, 0.002), 0.031 * testa, 0.005 * testa, 0.010, (1, 1, 0.40)))
    tails = dict(media=[(0, 0.545, 0.29), (0, 0.49, 0.42), (0, 0.41, 0.55), 0.036, 0.029, 0.012], folta=[(0, 0.535, 0.29), (0, 0.42, 0.39), (0, 0.27, 0.45), 0.044, 0.056, 0.020], su=[(0, 0.555, 0.27), (0, 0.66, 0.36), (0, 0.76, 0.30), 0.032, 0.036, 0.018], lunga=[(0, 0.545, 0.29), (0, 0.46, 0.55), (0, 0.44, 0.85), 0.032, 0.029, 0.019])
    t0, t1, t2, r0, r1, r2 = tails[coda]
    tail = [Mass("coda1", t0, t1, r0 + f, r1 + f, 0.025), Mass("coda2", t1, t2, r1 + f, r2, 0.012)]
    ms = ms + tail + pair(legs)
    for m in ms:  # zampe piu' corte: si accorcia tutto cio' che sta sotto la pancia
        for k in ("a", "b"):
            q = getattr(m, k)
            q[1] = q[1] * zampe if q[1] < 0.36 else q[1] - 0.36 * (1 - zampe)
    leg = lambda y: y * zampe if y < 0.36 else y - 0.36 * (1 - zampe)
    J = dict(bacino=(0, 0.50, 0.16), petto=(0, 0.50, 0.0), collo=(0, 0.53, -0.22), testa=HC + V(0, -0.01, 0.04), coda1=t0, coda2=t1)
    for n, x in (("0", -1), ("1", 1)):
        J |= {"spalla" + n: (x * 0.075 * largo, 0.46, -0.19), "gomito" + n: (x * 0.082 * largo, 0.325, -0.15), "zampa" + n: (x * 0.082 * largo, 0.115, -0.165), "anca" + n: (x * 0.07 * largo, 0.47, 0.20), "ginocchio" + n: (x * 0.088 * largo, 0.315, 0.165), "garretto" + n: (x * 0.084 * largo, 0.165, 0.305)}
    J = {k: V(v[0], leg(v[1]), v[2]) * scale for k, v in J.items()}
    for m in ms:
        m.a, m.b, m.ra, m.rb, m.k = m.a * scale, m.b * scale, m.ra * scale, m.rb * scale, m.k * scale
    b = Beast(ms, J, h * scale)
    b.head = lambda x, y, z: (V(0, -0.36 * (1 - zampe), 0) + HC + V(x, y, z) * testa) * scale
    b.scale = scale
    return b


def face(b, muso, testa, iris=0x2A170B, gatto=False, nose=0x141112):
    """Occhi, tartufo, bocca."""
    k, items = b.scale * testa, []
    d = V(0.62, 0.30, -0.9) if not gatto else V(0.52, 0.16, -0.9)
    o = b.head(0.024, 0.008, -0.03)
    e = b.onto(o, d)
    r = 0.0098 if not gatto else 0.0118
    eye = move(ellipsoid(r * k, r * k, r * k, 8), *(e - d / np.linalg.norm(d) * r * k * (0.72 if gatto else 0.50)))
    pal = move(ellipsoid(r * 1.32 * k, r * 1.12 * k, r * 0.9 * k, 7), *(e - d / np.linalg.norm(d) * r * k * 0.86))
    pup = move(ellipsoid(r * (0.40 if gatto else 0.66) * k, r * (0.80 if gatto else 0.66) * k, r * 0.4 * k, 6), *(e + d / np.linalg.norm(d) * r * k * (-0.04 if gatto else 0.18)))
    for q in (lambda x: x, flip):
        items += [("testa", q(pal), 0x0E0B0A, 0.6), ("testa", q(eye), iris, 0.08), ("testa", q(pup), 0x050404, 0.06)]
    n = b.onto(b.head(0, -0.022, -0.05), (0, 0.10, -1))
    items.append(("testa", move(ellipsoid((0.0155 if not gatto else 0.009) * k, (0.0115 if not gatto else 0.007) * k, 0.010 * k, 8), *(n + V(0, 0.002, 0.003) * k)), nose, 0.32))
    return items


def coat(b, base, sopra, sotto, muso, strisce=0, macchie=None, calze=None, scuro=0.0, corto=False):
    base, sopra, sotto, muso = C(base), C(sopra), C(sotto), C(muso)
    s, top, hz = b.scale, b.joints["petto"][1], b.head(0, 0, 0)

    def f(p, n):
        fine = noise(p * [1, 1, 0.35], 0.006 * s, 3) * 0.5 + noise(p * [1, 1, 0.5], 0.02 * s, 4) * 0.5
        wob = noise(p, 0.07 * s, 5) * 0.03 * s
        c = np.tile(base, (len(p), 1))
        body = p[:, 2] > hz[2] + 0.02 * s
        c = blend(c, sopra, smooth(top - 0.02 * s, top + 0.075 * s, p[:, 1] + wob) * smooth(-0.1, 0.5, n[:, 1]) * body)
        c = blend(c, sotto, smooth(-0.35, -0.9, n[:, 1]) * body)
        if strisce:
            w = np.sin((p[:, 2] * 1.0 + 0.35 * np.abs(p[:, 0]) + noise(p, 0.05 * s, 9) * 0.02 * s) / s * strisce)
            w = smooth(0.25, 0.8, w) * smooth(-0.6, 0.2, n[:, 1] + 0.3)
            c = blend(c, sopra * 0.55, w * 0.85)
        if macchie:
            for col, size, thr, seed in macchie:
                c = blend(c, C(col), smooth(thr, thr + 0.08, noise(p + 3, size * s, seed)))
        snout = smooth(hz[2] - 0.045 * s, hz[2] - 0.09 * s, p[:, 2] + 0.25 * (p[:, 1] - hz[1]))
        if corto:  # gatti: solo guance basse e mento
            snout = smooth(hz[1] - 0.018 * s, hz[1] - 0.045 * s, p[:, 1]) * smooth(hz[2] + 0.01 * s, hz[2] - 0.05 * s, p[:, 2])
        c = blend(c, muso, snout * 0.9)
        # interno delle orecchie, bocca
        ear = (p[:, 1] > hz[1] + 0.055 * s) & (n[:, 2] < -0.45) & (p[:, 2] < hz[2] + 0.02 * s)
        c = blend(c, C(0xB98A7C), ear * 0.55)
        if calze:
            c = blend(c, C(calze), smooth(0.11 * s, 0.07 * s, p[:, 1] + wob))
        c = blend(c, C(0x1A1614), smooth(0.012 * s, 0.004 * s, p[:, 1]) * 0.7)
        return c * (1 + 0.15 * fine[:, None]) * (1 - scuro)
    return f


def cane(name, tint, iris=0x2A170B, **k):
    b = four(**k)
    bake(name, b, coat(b, **tint), face(b, k.get("muso", 1), k.get("testa", 1), iris), (15000, 2400), dict(alto=float(b.joints["petto"][1]), scala=b.scale))


def gatto(name, tint, iris):
    b = four(scale=0.46, muso=0.20, testa=1.16, magro=0.92, orecchie="gatto", coda="lunga", collo=-0.045, largo=0.92, pelo=0.004)
    bake(name, b, coat(b, corto=True, **tint), face(b, 0.20, 1.16, iris, True, 0x9A5F58), (13000, 2100), dict(alto=float(b.joints["petto"][1]), scala=b.scale))


# ---------------------------------------------------------------- uccelli

def wing(beast, side, root, span, chord, tint, sweep=0.35, tip=0.3, feathers=9, nu=26, nv=7):
    """Ala distesa: lamina curva con penne al bordo d'uscita, piegata a meta' da un osso."""
    u, v = np.meshgrid(np.linspace(0, 1, nu), np.linspace(0, 1, nv), indexing="ij")
    c = chord * (1 - (1 - tip) * smooth(0.45, 1, u) ** 1.2) * np.sqrt(np.clip(1.02 - u ** 6, 0.02, 1))
    lead = -chord * 0.42 - chord * 0.22 * np.sin(u * math.pi * 0.9) + chord * sweep * u ** 2 * 1.6
    edge = 1 - 0.09 * np.abs(np.sin(u * feathers * math.pi)) * smooth(0.5, 1, v)
    x, z = root[0] + u * span, root[2] + lead + c * v * edge
    y = root[1] + chord * (0.16 * np.sin(np.clip(v * 1.15, 0, 1) * math.pi) * (1 - 0.7 * u) + 0.10 * np.sin(u * math.pi))
    p = np.stack([x, y, z], -1).reshape(-1, 3)
    i, j = np.meshgrid(np.arange(nu - 1), np.arange(nv - 1), indexing="ij")
    a = (i * nv + j).ravel()
    f = np.concatenate([np.stack([a, a + 1, a + nv + 1], 1), np.stack([a, a + nv + 1, a + nv], 1)])
    col = tint(u.ravel(), v.ravel())
    from comune import vertex_normals
    if side < 0:
        p, f = p * [-1, 1, 1], f[:, ::-1]
    n = vertex_normals(p, f, False)
    t = smooth(0.40, 0.58, u.ravel())
    s = "1" if side > 0 else "0"
    J = np.tile([beast.names.index("ala" + s), beast.names.index("punta" + s), 0, 0], (len(p), 1))
    W = np.stack([255 - np.round(t * 255), np.round(t * 255), 0 * t, 0 * t], 1)
    one = lambda n, dark: dict(pos=p + n * 0.0006, nor=n, col=np.concatenate([np.clip(col * dark, 0, 1) * 255, np.full((len(p), 1), 255)], 1), mat=np.tile([255, 205, 0, 0], (len(p), 1)), joints=J, weights=W)
    up, down = one(n, 1.0) | dict(idx=f), one(-n, 0.86) | dict(idx=f[:, ::-1] + len(p))
    return {k: np.concatenate([up[k], down[k]]) for k in up}


def bird(name, ms, folded, joints, extra, tint, h, tris, span, chord, wtint, root, extras, legs=None, floor=True, soft=None):
    for s, x in (("0", -1), ("1", 1)):
        joints["ala" + s] = (x * root[0], root[1], root[2])
        joints["punta" + s] = (x * (root[0] + span * 0.48), root[1], root[2])
        if legs:
            joints["gamba" + s] = (x * legs[0], legs[1], legs[2])
    joints = {k: V(*v) for k, v in joints.items()}
    b = Beast(ms + pair(folded), joints, h)
    if legs:
        x, y, z, r, toe = legs
        foot = tube([(x, y, z), (x * 1.05, y * 0.5, z + 0.006), (x * 1.05, 0.006, z)], r, 6)
        toes = [tube([(x * 1.05, 0.006, z), (x * 1.05 + math.sin(a) * toe * 0.5, 0.007, z - math.cos(a) * toe * 0.5), (x * 1.05 + math.sin(a) * toe, 0.003, z - math.cos(a) * toe)], [r * 0.9, r * 0.8, r * 0.4], 5) for a in (-0.55, 0, 0.55, math.pi)]
        for q in (foot, *toes):
            extra += [("gamba1", q, extras["zampe"], 0.6), ("gamba0", flip(q), extras["zampe"], 0.6)]
    fly = None
    if wtint:
        w = Beast(ms, joints, h)
        fly = (w, [wing(w, k, root, span, chord, wtint) for k in (-1, 1)])
    bake(name, b, tint(b), extra, tris, extras, fly, 0.72, floor)


def eyes(at, r, iris, d=(1, 0.1, -0.35)):
    d = V(*d) / np.linalg.norm(d)
    a = move(ellipsoid(r, r, r, 6), *(V(*at) - d * r * 0.45))
    c = move(ellipsoid(r * 0.6, r * 0.6, r * 0.6, 5), *(V(*at) + d * r * 0.05))
    return [("testa", q(x), c_, 0.08) for q in (lambda t: t, flip) for x, c_ in ((a, iris), (c, 0x060505))]


def piccione(name, body, collo, ala, banda=0x25272B):
    ms = [Mass("corpo", (0, 0.128, -0.045), (0, 0.118, 0.035), 0.060, 0.050, 0.03, (0.88, 1, 1)), Mass("corpo", (0, 0.115, 0.03), (0, 0.105, 0.10), 0.046, 0.022, 0.03), Mass("coda1", (0, 0.108, 0.09), (0, 0.088, 0.205), 0.030, 0.034, 0.02, (1, 0.22, 0.5)),
          Mass("collo", (0, 0.150, -0.072), (0, 0.208, -0.090), 0.040, 0.023, 0.03), Mass("testa", (0, 0.226, -0.094), (0, 0.224, -0.104), 0.0225, 0.019, 0.015, (0.9, 1, 1))]
    folded = [Mass("corpo", (0.044, 0.140, -0.035), (0.030, 0.112, 0.10), 0.044, 0.026, 0.006, (0.36, 1, 1)), Mass("corpo", (0.030, 0.114, 0.09), (0.012, 0.098, 0.175), 0.022, 0.006, 0.006, (0.4, 1, 1))]
    beak = tube([(0, 0.222, -0.118), (0, 0.219, -0.130), (0, 0.213, -0.139)], [0.0062, 0.0042, 0.0012], 7)
    cere = move(ellipsoid(0.0048, 0.0034, 0.0056, 6), 0, 0.2262, -0.1235)

    def tint(b):
        def f(p, n):
            c = np.tile(C(body), (len(p), 1)) * (1 + 0.08 * noise(p, 0.01, 2)[:, None])
            sheen = np.stack([0.5 + 0.5 * np.sin(p[:, 1] * 95 + k) for k in (0.4, 2.7, 4.2)], 1) * 0.10
            nk = smooth(0.150, 0.165, p[:, 1] - 0.15 * (p[:, 2] + 0.07)) * smooth(0.225, 0.205, p[:, 1])
            c = blend(c, C(collo), nk * 0.9) + sheen * nk[:, None]
            w = (np.abs(p[:, 0]) > 0.032) & (p[:, 2] > -0.06) & (p[:, 1] > 0.095)
            c = blend(c, C(ala), w * 0.95)
            for z in (0.035, 0.072):
                c = blend(c, C(banda), w * smooth(0.008, 0.005, np.abs(p[:, 2] - z - 0.5 * (0.13 - p[:, 1]))))
            c = blend(c, C(banda), smooth(0.180, 0.188, p[:, 2]) + smooth(0.125, 0.135, p[:, 2]) * (np.abs(p[:, 0]) > 0.006) * (p[:, 1] > 0.1) * 0.8)
            return c
        return f

    def wt(u, v):
        c = np.tile(C(ala), (len(u), 1))
        c = blend(c, C(banda), smooth(0.05, 0.03, np.abs(v - 0.62)) * (u < 0.55) + smooth(0.05, 0.03, np.abs(v - 0.80)) * (u < 0.5) + smooth(0.55, 1, u) * smooth(0.3, 0.8, v) * 0.8)
        return c * (0.92 + 0.08 * np.cos(u * 18 * math.pi))[:, None]
    bird(name, ms, folded, dict(corpo=(0, 0.12, 0), collo=(0, 0.150, -0.066), testa=(0, 0.212, -0.090), coda1=(0, 0.108, 0.09)), [("testa", beak, 0x3A3433, 0.5), ("testa", cere, 0xE4DFD8, 0.8), *eyes((0.0195, 0.229, -0.103), 0.0042, 0xC4501E)], tint, 0.0034, (7500, 1100), 0.29, 0.125, wt, (0.030, 0.145, -0.02), dict(zampe=0xA8433A, alto=0.24), (0.020, 0.088, 0.005, 0.0033, 0.026))


def gabbiano():
    ms = [Mass("corpo", (0, 0.175, -0.07), (0, 0.170, 0.05), 0.068, 0.056, 0.03, (0.9, 1, 1)), Mass("corpo", (0, 0.168, 0.05), (0, 0.165, 0.14), 0.052, 0.024, 0.03), Mass("coda1", (0, 0.166, 0.13), (0, 0.158, 0.25), 0.030, 0.036, 0.02, (1, 0.18, 0.5)),
          Mass("collo", (0, 0.200, -0.105), (0, 0.262, -0.130), 0.046, 0.030, 0.03), Mass("testa", (0, 0.278, -0.138), (0, 0.276, -0.153), 0.030, 0.026, 0.015, (0.88, 1, 1))]
    folded = [Mass("corpo", (0.050, 0.190, -0.06), (0.036, 0.172, 0.13), 0.050, 0.030, 0.006, (0.34, 1, 1)), Mass("corpo", (0.034, 0.172, 0.12), (0.010, 0.166, 0.29), 0.024, 0.005, 0.006, (0.4, 1, 1))]
    beak = tube([(0, 0.272, -0.172), (0, 0.270, -0.190), (0, 0.264, -0.206)], [0.0078, 0.0055, 0.0015], 7)

    def tint(b):
        def f(p, n):
            c = np.tile(C(0xEDEDEA), (len(p), 1)) * (1 + 0.03 * noise(p, 0.012, 2)[:, None])
            w = (np.abs(p[:, 0]) > 0.026) & (p[:, 2] > -0.10) & (p[:, 1] > 0.140)
            c = blend(c, C(0xA3AAB0), w * 1.0)
            return blend(c, C(0x1B1C1E), smooth(0.19, 0.20, p[:, 2]) * (np.abs(p[:, 0]) < 0.03) * (p[:, 1] > 0.16) * (np.abs(p[:, 0]) > 0.004))
        return f

    def wt(u, v):
        c = np.tile(C(0xA3AAB0), (len(u), 1))
        c = blend(c, C(0xF1F1EE), smooth(0.86, 0.92, v) * (u < 0.75))
        return blend(c, C(0x1B1C1E), smooth(0.78, 0.86, u + 0.06 * v))
    bird("gabbiano", ms, folded, dict(corpo=(0, 0.17, 0), collo=(0, 0.20, -0.10), testa=(0, 0.262, -0.128), coda1=(0, 0.166, 0.13)), [("testa", beak, 0xD9A32A, 0.45), *eyes((0.0245, 0.283, -0.153), 0.0050, 0xD8C36A)], tint, 0.0042, (7500, 1100), 0.56, 0.150, wt, (0.034, 0.195, -0.05), dict(zampe=0xD59A6E, alto=0.31), (0.024, 0.13, 0.005, 0.0042, 0.036))


def cigno():
    ms = [Mass("corpo", (0, 0.085, -0.20), (0, 0.105, 0.16), 0.185, 0.165, 0.08, (0.98, 0.86, 1)), Mass("corpo", (0, 0.13, 0.16), (0, 0.19, 0.42), 0.13, 0.035, 0.08), Mass("coda1", (0, 0.17, 0.36), (0, 0.225, 0.52), 0.05, 0.035, 0.04, (1, 0.35, 0.6)),
          Mass("collo", (0, 0.13, -0.32), (0, 0.27, -0.44), 0.095, 0.060, 0.07), Mass("collo", (0, 0.27, -0.44), (0, 0.42, -0.435), 0.060, 0.047, 0.04), Mass("collo2", (0, 0.42, -0.435), (0, 0.58, -0.375), 0.047, 0.042, 0.03), Mass("collo2", (0, 0.58, -0.375), (0, 0.690, -0.405), 0.042, 0.040, 0.03),
          Mass("testa", (0, 0.705, -0.425), (0, 0.690, -0.475), 0.046, 0.037, 0.03, (0.9, 0.95, 1))]
    folded = [Mass("corpo", (0.125, 0.165, -0.18), (0.095, 0.235, 0.24), 0.135, 0.095, 0.02, (0.42, 1, 1)), Mass("corpo", (0.090, 0.245, 0.10), (0.030, 0.285, 0.44), 0.085, 0.022, 0.015, (0.40, 1, 1))]
    beak = tube([(0, 0.683, -0.500), (0, 0.668, -0.545), (0, 0.652, -0.590)], [0.0215, 0.0175, 0.0110], 9, flat=0.75)
    knob = move(ellipsoid(0.0125, 0.0135, 0.0150, 7), 0, 0.708, -0.507)
    lore = [move(ellipsoid(0.0135, 0.0125, 0.024, 7), 0.0175, 0.695, -0.492)]

    def tint(b):
        def f(p, n):
            c = np.tile(C(0xF1EFE9), (len(p), 1)) * (1 + 0.035 * noise(p * [1, 1, 0.3], 0.02, 2)[:, None])
            scallop = np.sin(p[:, 2] * 62 + np.sin(p[:, 1] * 70) * 1.6)
            c = c * (1 - 0.10 * smooth(0.55, 1, scallop) * (np.abs(p[:, 0]) > 0.05) * (p[:, 1] > 0.12))[:, None]
            return blend(c, C(0xD9C9A6), smooth(0.5, 0.75, p[:, 1]) * 0.35 + smooth(0.05, -0.02, p[:, 1]) * 0.4)
        return f
    bird("cigno", ms, folded, dict(corpo=(0, 0.1, 0), collo=(0, 0.17, -0.34), collo2=(0, 0.42, -0.435), testa=(0, 0.685, -0.40), coda1=(0, 0.17, 0.36)), [("testa", beak, 0xD8662A, 0.42), ("testa", knob, 0x111010, 0.5), *[("testa", q(x), 0x111010, 0.5) for x in lore for q in (lambda t: t, flip)], *eyes((0.0385, 0.710, -0.468), 0.0058, 0x1A0F0A)], tint, 0.0088, (12000, 1700), 0.5, 0.2, None, (0.1, 0.2, -0.1), dict(alto=0.75, nuota=1), None, False)


def anatra(name, femmina=False):
    ms = [Mass("corpo", (0, 0.045, -0.085), (0, 0.055, 0.085), 0.088, 0.078, 0.04, (0.95, 0.84, 1)), Mass("corpo", (0, 0.062, 0.08), (0, 0.092, 0.20), 0.062, 0.018, 0.04), Mass("coda1", (0, 0.088, 0.17), (0, 0.106, 0.245), 0.024, 0.020, 0.02, (1, 0.35, 0.6)),
          Mass("collo", (0, 0.075, -0.125), (0, 0.175, -0.160), 0.052, 0.030, 0.035), Mass("testa", (0, 0.196, -0.165), (0, 0.191, -0.188), 0.0335, 0.028, 0.02, (0.88, 1, 1))]
    folded = [Mass("corpo", (0.062, 0.085, -0.075), (0.044, 0.102, 0.13), 0.058, 0.030, 0.008, (0.38, 0.95, 1)), Mass("corpo", (0.042, 0.103, 0.10), (0.012, 0.110, 0.215), 0.026, 0.007, 0.006, (0.45, 1, 1))]
    beak = tube([(0, 0.186, -0.206), (0, 0.178, -0.232), (0, 0.175, -0.258)], [0.0125, 0.0125, 0.0095], 9, flat=0.55)

    def tint(b):
        def f(p, n):
            spot = noise(p * [1, 1, 0.6], 0.011, 2)
            wingp = (np.abs(p[:, 0]) > 0.052) & (p[:, 1] > 0.065) & (p[:, 2] > -0.12)
            if femmina:
                c = np.tile(C(0x84694D), (len(p), 1))
                c = blend(c, C(0x3B2A1C), smooth(0.05, 0.5, spot) * 0.8)
                c = blend(c, C(0xB09270), smooth(0.15, 0.17, p[:, 1]) * 0.55)
                c = blend(c, C(0x3B2A1C), smooth(0.205, 0.217, p[:, 1]))
            else:
                c = np.tile(C(0xB4B2AC), (len(p), 1)) * (1 + 0.10 * spot[:, None])
                c = blend(c, C(0x4A2A1E), smooth(-0.075, -0.10, p[:, 2]) * smooth(0.142, 0.132, p[:, 1]))
                c = blend(c, C(0xEDEBE4), smooth(0.133, 0.137, p[:, 1]) * smooth(-0.09, -0.11, p[:, 2]))
                c = blend(c, C(0x123F2C) + 0.05 * np.stack([0 * spot, 0.5 + spot, 0.3 + 0 * spot], 1), smooth(0.146, 0.150, p[:, 1]) * smooth(-0.09, -0.11, p[:, 2]))
                c = blend(c, C(0x6F6257), wingp * 0.7)
                c = blend(c, C(0x17181A), smooth(0.15, 0.17, p[:, 2]) * (np.abs(p[:, 0]) < 0.05) * smooth(0.225, 0.215, p[:, 2]))
            return blend(c, C(0x2B4FA0), wingp * smooth(0.012, 0.008, np.abs(p[:, 2] - 0.085)) * smooth(0.10, 0.09, p[:, 1]))
        return f
    bird(name, ms, folded, dict(corpo=(0, 0.05, 0), collo=(0, 0.085, -0.13), testa=(0, 0.176, -0.158), coda1=(0, 0.088, 0.17)), [("testa", beak, 0xB07A34 if femmina else 0xC9B23A, 0.42), *eyes((0.0275, 0.200, -0.186), 0.0046, 0x1A0F0A)], tint, 0.0045, (8000, 1200), 0.3, 0.1, None, (0.05, 0.1, -0.05), dict(alto=0.22, nuota=1), None, False)


TUTTI = dict(
    labrador=lambda n: cane(n, dict(base=0xC9A06A, sopra=0xB98B52, sotto=0xE3CBA2, muso=0xC8A272), coda="media"),
    lupo=lambda n: cane(n, dict(base=0x957250, sopra=0x231D1A, sotto=0xB3936A, muso=0x241D1A), scale=1.08, muso=1.12, orecchie="ritte", coda="folta", pelo=0.010, h=0.0076),
    meticcio=lambda n: cane(n, dict(base=0xE9E3D6, sopra=0xE9E3D6, sotto=0xF0EBE0, muso=0xE4DCCB, macchie=[(0x6B4327, 0.16, 0.18, 21), (0x2A211C, 0.20, 0.34, 8)]), scale=0.60, muso=0.72, testa=1.18, coda="su", zampe=0.80, pelo=0.010, largo=1.08),
    nero=lambda n: cane(n, dict(base=0x1E1B1A, sopra=0x161413, sotto=0x2A2523, muso=0x1C1918, calze=0x8F6236), scale=0.86, muso=0.95, coda="media", magro=0.9),
    tigrato=lambda n: gatto(n, dict(base=0x8E7A60, sopra=0x5C4B39, sotto=0xC9B99E, muso=0xD8CCB6, strisce=88), 0x9AA24A),
    rosso=lambda n: gatto(n, dict(base=0xB88350, sopra=0x9A6236, sotto=0xEBD5B4, muso=0xF0E2CA, strisce=80, calze=0xEFE6D6), 0xB98A2E),
    micio=lambda n: gatto(n, dict(base=0x1F1D1D, sopra=0x181616, sotto=0xE9E5DC, muso=0xECE8E0, calze=0xEAE6DD), 0x8FA83E),
    piccione=lambda n: piccione(n, 0x7D858E, 0x3D5A55, 0x9BA3AA), piccione2=lambda n: piccione(n, 0x4C5057, 0x3A3550, 0x5C6168, 0x1C1D20),
    gabbiano=lambda n: gabbiano(), cigno=lambda n: cigno(), germano=lambda n: anatra(n), anatra=lambda n: anatra(n, True))


def one(n):
    TUTTI[n](n)


if __name__ == "__main__":
    with Pool(4) as pool:
        pool.map(one, sys.argv[1:] or list(TUTTI), 1)
