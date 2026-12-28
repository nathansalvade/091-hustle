"""Carrozzerie da profili tecnici: fianco, pianta e fronte si intersecano in un volume, poi vetri, giunti e fari si ritagliano nella superficie."""
import math

import numpy as np

from comune import ambient, decimate, smooth

# classi di materiale lette dal gioco (canale alfa di _mat, passi di 20)
PLAIN, PAINT, GLASS, HEAD, TAIL, TURN, SEAT = range(7)


def chaikin(p, n=2, k=0.25):
    """Arrotonda una spezzata chiusa. Un punto con terza coordinata 1 resta uno spigolo."""
    p = [tuple(q) for q in p]
    for _ in range(n):
        out = []
        for i, a in enumerate(p):
            b = p[(i + 1) % len(p)]
            ha, hb = len(a) > 2 and a[2], len(b) > 2 and b[2]
            out.append(a if ha else (a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k))
            if not hb:
                out.append((a[0] + (b[0] - a[0]) * (1 - k), a[1] + (b[1] - a[1]) * (1 - k)))
        p = out
    return np.array([q[:2] for q in p])


def sdf(poly, x, y):
    """Distanza con segno da un poligono (negativa dentro)."""
    x, y = np.asarray(x, np.float32), np.asarray(y, np.float32)
    d = np.full(np.broadcast(x, y).shape, 1e9, np.float32)
    inside = np.zeros(d.shape, bool)
    q = np.roll(poly, -1, 0)
    for (ax, ay), (bx, by) in zip(poly, q):
        ex, ey = bx - ax, by - ay
        wx, wy = x - ax, y - ay
        t = np.clip((wx * ex + wy * ey) / max(ex * ex + ey * ey, 1e-12), 0, 1)
        d = np.minimum(d, (wx - ex * t) ** 2 + (wy - ey * t) ** 2)
        c = (ay > y) != (by > y)
        if ey:
            inside ^= c & (x < ex * (y - ay) / ey + ax)
    return np.where(inside, -np.sqrt(d), np.sqrt(d))


def rmax(a, b, r):
    """Intersezione con spigolo raccordato di raggio r."""
    return np.minimum(np.maximum(a, b), -r) + np.sqrt(np.maximum(a + r, 0) ** 2 + np.maximum(b + r, 0) ** 2)


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def mirror(half):
    """Profilo simmetrico: basta meta' x >= 0, dal basso all'alto (o dal davanti al dietro)."""
    return [tuple(q) for q in half] + [(-q[0], *q[1:]) for q in reversed(half) if abs(q[0]) > 1e-6]


class Block:
    """Volume da tre profili. side: (z, y), front: (x, y), plan: (x, z); bow incurva davanti e dietro in pianta, crown il tetto."""

    def __init__(self, side, front, plan, r=0.05, bow=(0.0, 0.0), crown=0.0, r2=None, soft=2):
        self.s, self.f, self.p = chaikin(side, soft), chaikin(mirror(front), soft), chaikin(mirror(plan), soft)
        self.r, self.r2, self.bow, self.crown = r, r2 or r, bow, crown

    def field(self, x, y, z):
        from scipy.ndimage import map_coordinates
        mid = (self.s[:, 0].min() + self.s[:, 0].max()) / 2
        if any(self.bow) or self.crown:
            gz, gy = np.linspace(z.min() - 0.3, z.max() + 0.3, 700), np.linspace(y.min() - 0.1, y.max() + 0.1, 260)
            tab = sdf(self.s, gz[:, None], gy[None])
            X, Y, Z = np.meshgrid(x, y, z, indexing="ij")
            zz = Z - np.where(Z < mid, self.bow[0], -self.bow[1]) * X * X
            yy = Y + self.crown * X * X
            a = map_coordinates(tab, [(zz - gz[0]) / (gz[1] - gz[0]), (yy - gy[0]) / (gy[1] - gy[0])], order=1, mode="nearest").astype(np.float32)
        else:
            a = sdf(self.s, z[None], y[:, None])[None]
        b = sdf(self.f, x[:, None], y[None])[:, :, None]
        c = sdf(self.p, x[:, None], z[None])[:, None, :]
        return rmax(rmax(a, b, self.r), c, self.r2)


class Sheet:
    """Lamiera triangolata con normali esatte, che si puo' ritagliare lungo curve."""

    def __init__(self, p, f, n):
        self.p, self.f, self.n = p, f, n

    def cut(self, d, mask=None):
        """Divide i triangoli lungo d = 0; d: valore per vertice."""
        f, p, n = self.f, self.p, self.n
        d = np.where(np.abs(d) < 1e-5, 1e-5, d)
        s = d > 0
        t = s[f]
        cross = (t.sum(1) % 3) != 0
        if mask is not None:
            cross &= mask[f].all(1)
        if not cross.any():
            return
        g, u = f[cross], t[cross]
        odd = np.where(u.sum(1) == 1, np.argmax(u, 1), np.argmin(u, 1))  # vertice solo dalla sua parte
        a, b, c = (g[np.arange(len(g)), (odd + k) % 3] for k in range(3))
        def mid(i, j):
            lo, hi = np.minimum(i, j), np.maximum(i, j)
            key, inv = np.unique(lo.astype(np.int64) * len(p) + hi, return_inverse=True)
            i0, j0 = key // len(p), key % len(p)
            w = (d[i0] / (d[i0] - d[j0]))[:, None]
            return key, inv, p[i0] * (1 - w) + p[j0] * w, n[i0] * (1 - w) + n[j0] * w
        k1, _, _, _ = mid(a, b)
        i, j = np.concatenate([a, a]), np.concatenate([b, c])
        _, inv, q, m = mid(i, j)
        ab, ac = inv[:len(a)] + len(p), inv[len(a):] + len(p)
        self.p = np.concatenate([p, q])
        self.n = np.concatenate([n, m / np.linalg.norm(m, axis=1, keepdims=True)])
        self.f = np.concatenate([f[~cross], np.stack([a, ab, ac], 1), np.stack([ab, b, c], 1), np.stack([ab, c, ac], 1)])
        if hasattr(self, "tag"):
            self.tag = np.concatenate([self.tag[~cross]] + [self.tag[cross]] * 3)

    def centers(self):
        return self.p[self.f].mean(1)


def solid(field, x, y, z):
    """Superficie zero del campo su meta' auto (x >= 0), poi specchiata."""
    from skimage.measure import marching_cubes
    h = x[1] - x[0]
    v, f, _, _ = marching_cubes(field, 0.0, spacing=(h, h, h))
    p = v + [x[0], y[0], z[0]]
    from scipy.ndimage import map_coordinates, gaussian_filter
    n = np.stack([map_coordinates(np.gradient(gaussian_filter(field, 0.8), axis=k), (v / h).T, order=1) for k in range(3)], 1)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    # verso dei triangoli concorde con le normali
    q = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
    if (q * n[f[:, 0]]).sum() < 0:
        f = f[:, ::-1]
    return Sheet(p, f.copy(), n)


class Model:
    """Accumula pezzi: posizione, normale, colore, ruvidita', metallo e classe per vertice."""

    def __init__(self):
        self.parts = []

    def add(self, p, f, n=None, color=0x101113, rough=0.6, metal=0.0, cls=PLAIN, both=False, ao=True, group="corpo", crease=35, alpha=255):
        p, f = np.asarray(p, float), np.asarray(f, int)
        src = np.arange(len(p))
        if n is None:
            p, f, n, src = faceted(p, f, crease)
        col = np.asarray(color, float)[src] if np.ndim(color) == 2 else np.tile(hexrgb(color), (len(p), 1))
        if both:
            p, n, col, f = np.concatenate([p, p]), np.concatenate([n, -n]), np.concatenate([col, col]), np.concatenate([f, f[:, ::-1] + len(p)])
        self.parts.append(dict(p=p, f=f, n=n, col=col, rough=np.full(len(p), rough) if np.ndim(rough) == 0 else rough, metal=np.full(len(p), metal), cls=np.full(len(p), cls), ao=ao, group=group, alpha=alpha))
        return self.parts[-1]

    def join(self, groups=None, skip=()):
        q = [x for x in self.parts if (groups is None or x["group"] in groups) and x["group"] not in skip]
        o = np.cumsum([0] + [len(x["p"]) for x in q])
        r = {k: np.concatenate([x[k] for x in q]) for k in ("p", "n", "col", "rough", "metal", "cls")}
        r["f"] = np.concatenate([x["f"] + i for x, i in zip(q, o)])
        r["ao"] = np.concatenate([np.full(len(x["p"]), x["ao"]) for x in q])
        r["dentro"] = np.concatenate([np.full(len(x["p"]), x["group"] == "dentro") for x in q])
        r["alpha"] = np.concatenate([np.full(len(x["p"]), x["alpha"]) for x in q])
        return r


def hexrgb(c):
    return np.array([(c >> 16) & 255, (c >> 8) & 255, c & 255]) / 255


def faceted(p, f, deg):
    """Normali lisce tranne sugli spigoli piu' vivi di `deg` gradi."""
    q = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
    a = np.linalg.norm(q, axis=1, keepdims=True)
    u = q / np.maximum(a, 1e-12)
    _, inv = np.unique(np.round(p * 2e4).astype(np.int64), axis=0, return_inverse=True)
    inv = inv.reshape(-1)[f]
    c = math.cos(math.radians(deg))
    # coppie di angoli che condividono il vertice
    flat = inv.reshape(-1)
    order = np.argsort(flat, kind="stable")
    _, start, count = np.unique(flat[order], return_index=True, return_counts=True)
    size, begin = np.repeat(count, count), np.repeat(start, count)
    i = np.repeat(np.arange(len(flat)), size)
    j = np.arange(len(i)) - np.repeat(np.cumsum(size) - size, size) + np.repeat(begin, size)
    A, B = order[i], order[j]
    ok = (u[A // 3] * u[B // 3]).sum(1) > c
    n = np.zeros((len(flat), 3))
    for k in range(3):
        n[:, k] = np.bincount(A[ok], q[B[ok] // 3, k], len(flat))
    l = np.linalg.norm(n, axis=1, keepdims=True)
    n = np.where(l > 1e-12, n / np.maximum(l, 1e-12), [0, 1, 0])
    P = p[f].reshape(-1, 3)
    _, first, inv2 = np.unique(np.round(np.concatenate([P * 2e4, n * 200], 1)).astype(np.int64), axis=0, return_index=True, return_inverse=True)
    return P[first], inv2.reshape(-1, 3), n[first], f.reshape(-1)[first]


# ---- forme semplici ----
def box(w, h, d, bevel=0.0):
    b = min(bevel, w / 2.01, h / 2.01, d / 2.01)
    if b <= 0:
        p = np.array([[x, y, z] for x in (-w / 2, w / 2) for y in (-h / 2, h / 2) for z in (-d / 2, d / 2)])
        f = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]
        return p, np.array(f)
    return rounded(w, h, d, b, 2)


def rounded(w, h, d, r, seg=4):
    """Scatola con spigoli tondi."""
    seg = min(seg, 1 if r < 0.012 else 2 if r < 0.05 else 3)
    g = np.concatenate([-1 + 0.0 * np.arange(1), np.linspace(-1, 1, 2 * seg + 2)[1:-1], [1.0]])
    n = len(g)
    P, F = [], []
    for ax in range(3):
        for s in (-1, 1):
            o = len(P) * n * n
            a, b = np.meshgrid(g, g, indexing="ij")
            c = np.full_like(a, s)
            q = [None] * 3
            q[ax], q[(ax + 1) % 3], q[(ax + 2) % 3] = c, a, b
            P.append(np.stack(q, -1).reshape(-1, 3))
            i, j = np.meshgrid(np.arange(n - 1), np.arange(n - 1), indexing="ij")
            k = (o + i * n + j).ravel()
            t = np.concatenate([np.stack([k, k + n, k + n + 1], 1), np.stack([k, k + n + 1, k + 1], 1)])
            F.append(t if s > 0 else t[:, ::-1])
    p, f = np.concatenate(P), np.concatenate(F)
    # la meta' interna della griglia va sulla parte piana, il resto sugli spigoli
    half = np.array([w, h, d]) / 2
    core = half - r
    t = np.sign(p) * np.clip(np.abs(p), 0, 1)
    inner = np.where(np.abs(t) < 1e-9, 0, np.sign(t)) * core
    dirs = np.where(np.abs(p) > 0.999, np.sign(p), np.tan(np.clip(np.abs(p), 0, 1) * math.pi / 4) * np.sign(p))
    face = np.abs(p) > 0.999
    dirs = np.where(face, np.sign(p), dirs)
    u = dirs / np.linalg.norm(dirs, axis=1, keepdims=True)
    return inner + u * r, f


def lathe(profile, seg=32, axis=0):
    """Solido di rotazione; profile: [(raggio, quota lungo l'asse)]."""
    pr = np.array(profile, float)
    a = np.linspace(0, 2 * math.pi, seg + 1)[:-1]
    p = np.stack([np.repeat(pr[:, 1], seg), np.outer(pr[:, 0], np.cos(a)).ravel(), np.outer(pr[:, 0], np.sin(a)).ravel()], 1)
    f = []
    for j in range(len(pr) - 1):
        i = np.arange(seg)
        k, l = j * seg + i, j * seg + (i + 1) % seg
        f += [np.stack([k, l, l + seg], 1), np.stack([k, l + seg, k + seg], 1)]
    f = np.concatenate(f)
    if axis == 1:
        p = p[:, [1, 0, 2]]
        f = f[:, ::-1]
    elif axis == 2:
        p = p[:, [1, 2, 0]]
    return p, f


def cylinder(r, length, seg=20, axis=0, r2=None):
    r2 = r if r2 is None else r2
    return lathe([(1e-4, -length / 2), (r, -length / 2), (r2, length / 2), (1e-4, length / 2)], seg, axis)


def tube(points, r, seg=8, closed=False, flat=1.0):
    """Tubo lungo una linea liscia; r fisso o per punto."""
    from scipy.interpolate import CubicSpline
    q = np.array(points, float)
    if closed:
        q = np.concatenate([q, q[:1]])
    if len(q) > 2:
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]
        c = CubicSpline(s, q, bc_type="periodic" if closed else "natural")
        t = np.linspace(0, s[-1], max(8, min(80, len(q) * 6)))
        rr = np.interp(t, s, np.broadcast_to(r, len(points)) if not closed else np.full(len(s), r))
        q = c(t)
    else:
        rr = np.broadcast_to(np.asarray(r, float), len(q))
    d = np.gradient(q, axis=0)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    up = np.array([0, 1, 0]) if abs(d[:, 1]).max() < 0.95 else np.array([1, 0, 0.01])
    u = np.cross(d, up)
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    v = np.cross(u, d)
    a = np.linspace(0, 2 * math.pi, seg + 1)[:-1]
    p = q[:, None] + rr[:, None, None] * (np.cos(a)[None, :, None] * u[:, None] + flat * np.sin(a)[None, :, None] * v[:, None])
    n = len(q)
    p = p.reshape(-1, 3)
    f = []
    for j in range(n - 1):
        i = np.arange(seg)
        k, l = j * seg + i, j * seg + (i + 1) % seg
        f += [np.stack([k, l + seg, l], 1), np.stack([k, k + seg, l + seg], 1)]
    f = np.concatenate(f)
    if not closed:
        p = np.concatenate([p, q[:1], q[-1:]])
        i = np.arange(seg)
        f = np.concatenate([f, np.stack([np.full(seg, len(p) - 2), i, (i + 1) % seg], 1), np.stack([np.full(seg, len(p) - 1), (n - 1) * seg + (i + 1) % seg, (n - 1) * seg + i], 1)])
    return p, f


def ellipsoid(rx, ry, rz, n=14, power=1.0):
    a, b = np.meshgrid(np.linspace(0, math.pi, n + 1), np.linspace(0, 2 * math.pi, 2 * n + 1)[:-1], indexing="ij")
    e = lambda v: np.sign(v) * np.abs(v) ** power
    p = np.stack([e(np.sin(a) * np.cos(b)) * rx, e(np.cos(a)) * ry, e(np.sin(a) * np.sin(b)) * rz], -1).reshape(-1, 3)
    m = 2 * n
    f = []
    for j in range(n):
        i = np.arange(m)
        k, l = j * m + i, j * m + (i + 1) % m
        f += [np.stack([k, l, l + m], 1), np.stack([k, l + m, k + m], 1)]
    f = np.concatenate(f)
    q = p[f]
    return p, f[np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1) > 1e-12]


def move(pf, x=0, y=0, z=0, rx=0, ry=0, rz=0, scale=1):
    p, f = pf
    p = p * scale
    for ax, a in ((0, rx), (1, ry), (2, rz)):
        if a:
            c, s = math.cos(a), math.sin(a)
            i, j = [(1, 2), (2, 0), (0, 1)][ax]
            q = p.copy()
            q[:, i], q[:, j] = p[:, i] * c - p[:, j] * s, p[:, i] * s + p[:, j] * c
            p = q
    return p + [x, y, z], f


def flip(pf):
    """Copia speculare rispetto alla mezzeria."""
    p, f = pf
    return p * [-1, 1, 1], f[:, ::-1]


def finish(q, reach=0.5, rays=24, floor=True):
    """Occlusione e canali finali di una maglia unita."""
    ao = np.ones(len(q["p"]))
    ao = ambient(q["p"], q["n"], q["p"], q["f"], reach, rays, floor)
    ao = np.where(q["ao"], np.clip(ao * 1.06, 0, 1), 1.0)
    ao = np.where(q["dentro"], 0.38 + 0.62 * ao, ao)  # la luce entra dai vetri, che qui contano come chiusi
    return dict(pos=q["p"], idx=q["f"], nor=q["n"], col=np.concatenate([np.clip(q["col"], 0, 1) * 255, q["alpha"][:, None]], 1),
                mat=np.stack([ao * 255, np.clip(q["rough"], 0, 1) * 255, np.clip(q["metal"], 0, 1) * 255, q["cls"] * 20], 1))


def lighter(m, ratio):
    """Versione con meno triangoli di una maglia finita."""
    a = np.concatenate([m["nor"], m["col"], m["mat"]], 1)
    p, f, b = decimate(m["pos"], m["idx"], ratio, a)
    n = b[:, :3] / np.maximum(np.linalg.norm(b[:, :3], axis=1, keepdims=True), 1e-9)
    mat = b[:, 7:11].copy()
    mat[:, 3] = np.round(mat[:, 3] / 20) * 20
    return dict(pos=p, idx=f, nor=n, col=b[:, 3:7].clip(0, 255), mat=mat.clip(0, 255))
