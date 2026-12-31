"""Quote dell'espansione come un'unica superficie: tasselli da 250 m con nodi ogni metro, cuciti fra loro e alla citta'."""
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import CFG, OE, OH, ON, RAW, ROOT, TILE  # noqa: E402

BLOCKS = RAW / "blocchi"
SEAM = 8  # metri in cui si distribuisce lo scalino fra due blocchi calcolati separatamente
CITY = CFG["area"]


def folder(ix, iz):
    e, n = OE + ix * TILE, ON + iz * TILE
    return BLOCKS / f"{e // 1000}-{n // 1000}" / "uscita"


def wanted():
    return [((e - OE) // TILE, (n - ON) // TILE) for e, n in json.loads((RAW / "tasselli.json").read_text())]


class Suolo:
    """h[(ix, iz)]: 253 x 253, riga 0 a nord, un metro di bordo; quote assolute."""

    def __init__(self):
        self.h, self.level, self.ang, self.fixed = {}, {}, {}, set()
        for t in wanted():
            f = folder(*t) / "suolo" / f"{t[0]}_{t[1]}.npz"
            if not f.exists():
                raise SystemExit(f"Manca {f}: esegui prima suolo.py su tutti i blocchi")
            d = np.load(f)
            self.h[t], self.level[t], self.ang[t] = d["h"].astype(np.float64), d["level"], d["ang"]
        for f in (ROOT / "public/data/ground").glob("*.bin"):
            t = tuple(map(int, f.stem.split("_")))
            self.h[t] = np.fromfile(f, "<u2").reshape(TILE + 3, TILE + 3) / 100 - 20 + OH
            self.fixed.add(t)

    def stitch(self):
        """Porta a combaciare i bordi in comune: la citta' non si tocca, fra due tasselli nuovi si va a meta' strada."""
        n = TILE + 1
        fade = np.clip(1 - np.arange(TILE + 3 - 1) / SEAM, 0, 1)
        fade = fade * fade * (3 - 2 * fade)
        worst = 0.0
        for turn in range(4):
            for (ix, iz), a in self.h.items():
                for side in (0, 1):
                    q = (ix + 1, iz) if side == 0 else (ix, iz + 1)
                    b = self.h.get(q)
                    fa, fb = (ix, iz) in self.fixed, q in self.fixed
                    if b is None or (fa and fb):
                        continue
                    A, B = (a[:, 1:n + 1], b[:, 1:n + 1]) if side == 0 else (a[1:n + 1].T, b[1:n + 1].T)
                    # est: ultima colonna di a con prima di b; nord: prima riga di a con ultima di b
                    ea, eb = (A[:, n - 1], B[:, 0]) if side == 0 else (A[:, 0], B[:, n - 1])
                    d = eb - ea
                    if turn == 0:
                        worst = max(worst, float(np.abs(d[1:-1]).max()))
                    if np.abs(d).max() < 1e-4:
                        continue
                    ka = 0 if fa else 1 if fb else 0.5
                    w = fade[:n]
                    A += (d * ka)[:, None] * (w[::-1] if side == 0 else w)
                    B -= (d * (1 - ka))[:, None] * (w if side == 0 else w[::-1])
        self.border()
        print("scalino massimo prima della cucitura: %.2f m" % worst)

    def border(self):
        """Il metro di bordo serve alle normali: si copia dai vicini."""
        for (ix, iz), a in self.h.items():
            if (ix, iz) in self.fixed:
                continue
            for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                b = self.h.get((ix + dx, iz + dz))
                if b is None:
                    continue
                if dx:
                    a[:, -1 if dx > 0 else 0] = b[:, 2 if dx > 0 else -3]
                else:
                    a[0 if dz > 0 else -1] = b[-3 if dz > 0 else 2]

    def z(self, e, n):
        """Quota bilineare; NaN dove non c'e' un tassello."""
        e, n = np.atleast_1d(np.asarray(e, float)), np.atleast_1d(np.asarray(n, float))
        out = np.full(e.shape, np.nan)
        ix, iz = np.floor((e - OE) / TILE).astype(int), np.floor((n - ON) / TILE).astype(int)
        for t in set(zip(ix.ravel().tolist(), iz.ravel().tolist())):
            a = self.h.get(t)
            if a is None:
                continue
            m = (ix == t[0]) & (iz == t[1])
            c, r = e[m] - OE - t[0] * TILE + 1, (t[1] + 1) * TILE - (n[m] - ON) + 1
            i, j = np.floor(c).astype(int), np.floor(r).astype(int)
            u, v = c - i, r - j
            out[m] = (a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v) + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v
        return out

    def patch(self, bounds, f):
        """Riscrive i nodi dentro `bounds` con f(e, n, z): vale per ogni tassello toccato, bordo compreso."""
        x0, y0, x1, y1 = bounds
        for ix in range(int((x0 - 1 - OE) // TILE), int((x1 + 1 - OE) // TILE) + 1):
            for iz in range(int((y0 - 1 - ON) // TILE), int((y1 + 1 - ON) // TILE) + 1):
                a = self.h.get((ix, iz))
                if a is None or (ix, iz) in self.fixed:
                    continue
                e0, n1 = OE + ix * TILE - 1, ON + (iz + 1) * TILE + 1
                c0, c1 = max(0, int(np.floor(x0 - e0))), min(TILE + 3, int(np.ceil(x1 - e0)) + 1)
                r0, r1 = max(0, int(np.floor(n1 - y1))), min(TILE + 3, int(np.ceil(n1 - y0)) + 1)
                if c0 >= c1 or r0 >= r1:
                    continue
                E, N = np.meshgrid(e0 + np.arange(c0, c1), n1 - np.arange(r0, r1))
                a[r0:r1, c0:c1] = f(E, N, a[r0:r1, c0:c1])
