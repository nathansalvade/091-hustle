"""Costruttore di maglie per le opere: superfici rigate con facce piane, colori per vertice e coordinate in metri."""
import numpy as np

STONE, PLASTER, TRIM, FLAT = 0, 128, 150, 255  # come nei muri degli edifici: pietra a vista, intonaco, liscio


class Maglia:
    def __init__(self):
        self.p, self.c, self.u, self.i, self.n = [], [], [], [], 0

    def quads(self, q, color, uv):
        """q: (n, 4, 3) in senso antiorario visto da fuori."""
        q = np.asarray(q, float).reshape(-1, 4, 3)
        if not len(q):
            return
        k = np.arange(len(q))[:, None] * 4 + self.n
        self.p.append(q.reshape(-1, 3))
        self.c.append(np.broadcast_to(np.asarray(color, float), (len(q), 4, 4)).reshape(-1, 4) if np.ndim(color) < 3 else np.asarray(color, float).reshape(-1, 4))
        self.u.append(np.asarray(uv, float).reshape(-1, 2))
        self.i.append(np.concatenate([k + [0, 1, 2], k + [0, 2, 3]]))
        self.n += len(q) * 4

    def loft(self, a, b, color, ua=None, ub=None, v=(3.0, 4.0)):
        """Superficie fra due linee parallele `a` e `b` (n, 3): il davanti si vede con `a` in basso percorsa verso destra."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(a, axis=0), axis=1))])
        va, vb = np.broadcast_to(v[0], s.shape), np.broadcast_to(v[1], s.shape)
        q = np.stack([a[:-1], a[1:], b[1:], b[:-1]], 1)
        uv = np.stack([np.stack([s[:-1], va[:-1]], -1), np.stack([s[1:], va[1:]], -1), np.stack([s[1:], vb[1:]], -1), np.stack([s[:-1], vb[:-1]], -1)], 1)
        self.quads(q, color, uv)

    def box(self, c, d, half, z0, z1, color):
        """Parallelepipedo in piedi: centro in pianta, direzione, mezzi lati."""
        d = np.asarray(d, float)
        d = d / max(np.hypot(*d), 1e-9)
        n = np.array([-d[1], d[0]])
        k = [np.asarray(c, float) + d * i * half[0] + n * j * half[1] for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        lo, hi = [np.append(p, z0) for p in k], [np.append(p, z1) for p in k]
        L = (2 * half[0], 2 * half[1]) * 2
        self.quads([[lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i]] for i in range(4)] + [hi], color,
                   [[(0, 3), (L[i], 3), (L[i], 3 + z1 - z0), (0, 3 + z1 - z0)] for i in range(4)] + [[(0, 3), (L[0], 3), (L[0], 3 + L[1]), (0, 3 + L[1])]])

    def done(self):
        if not self.n:
            return None
        p, i = np.concatenate(self.p), np.concatenate(self.i)
        a, b, c = p[i[:, 0]], p[i[:, 1]], p[i[:, 2]]
        n = np.cross(b - a, c - a)
        ok = np.linalg.norm(n, axis=1) > 1e-7
        i, n = i[ok], n[ok]
        vn = np.zeros_like(p)
        for k in range(3):
            np.add.at(vn, i[:, k], n)
        vn /= np.maximum(np.linalg.norm(vn, axis=1), 1e-9)[:, None]
        return {"pos": p, "normal": vn, "color": np.clip(np.concatenate(self.c), 0, 255), "uv": np.concatenate(self.u), "idx": i}


def frame(line):
    """Normale a sinistra in ogni punto di una linea (n, 2+)."""
    d = np.gradient(np.asarray(line, float)[:, :2], axis=0)
    d /= np.maximum(np.hypot(d[:, 0], d[:, 1]), 1e-9)[:, None]
    return np.column_stack([-d[:, 1], d[:, 0]]), d


def side(line, z, off, up=0.0):
    """Linea spostata di `off` a sinistra e di `up` in alto."""
    n, _ = frame(line)
    return np.column_stack([np.asarray(line)[:, :2] + n * np.reshape(off, (-1, 1)), np.asarray(z) + up])


def resample(p, step):
    """Punti equidistanti lungo una linea, estremi compresi; svolte leggermente arrotondate."""
    p = np.asarray(p, float)
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p[:, :2], axis=0).T))])
    n = max(2, int(np.ceil(s[-1] / step)) + 1)
    t = np.linspace(0, s[-1], n)
    return np.column_stack([np.interp(t, s, p[:, k]) for k in range(p.shape[1])]), t
