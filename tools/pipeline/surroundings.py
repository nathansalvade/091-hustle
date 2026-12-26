"""Dintorni (4 km) e montagne (24 km): geometria leggera, non percorribile, da dati reali."""
import pickle

import numpy as np
from PIL import Image

from common import AREA, CACHE, CFG, OE, OH, ON, OUT, Grid, to_local
from glb import write

LAKE = 193.4


def grid_mesh(a, b, step, hole, lower=0.0):
    """Maglia regolare dal raster; `hole` e' il rettangolo gia' coperto a dettaglio maggiore."""
    res = (b["eMax"] - b["eMin"]) / a.shape[1]
    g = Grid(a, b["eMin"], b["nMax"], res)
    es, ns = np.arange(b["eMin"], b["eMax"] + 1, step), np.arange(b["nMax"], b["nMin"] - 1, -step)
    E, N = np.meshgrid(es, ns)
    z = g(E, N)
    z = np.where(np.abs(z - LAKE) < 0.6, LAKE - 6, z) - lower
    nc = len(es)
    r, c = np.mgrid[0:len(ns) - 1, 0:nc - 1]
    ce, cn = es[c] + step / 2, ns[r] - step / 2
    keep = ~((ce > hole["eMin"]) & (ce < hole["eMax"]) & (cn > hole["nMin"]) & (cn < hole["nMax"]))
    i = (r * nc + c)[keep]
    idx = np.stack([i, i + nc, i + 1, i + 1, i + nc, i + nc + 1], -1)
    gz_e, gz_n = np.gradient(z, axis=1) / step, -np.gradient(z, axis=0) / step
    nrm = np.stack([-gz_e, np.ones_like(z), gz_n], -1)
    nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
    uv = np.stack([(E - b["eMin"]) / (b["eMax"] - b["eMin"]), (b["nMax"] - N) / (b["nMax"] - b["nMin"])], -1)
    used, inv = np.unique(idx, return_inverse=True)
    return {"pos": to_local(np.stack([E, N, z], -1).reshape(-1, 3)[used]), "normal": nrm.reshape(-1, 3)[used],
            "uv": uv.reshape(-1, 2)[used], "idx": inv.reshape(-1, 3)}


def far_buildings():
    b = CFG["surroundings"]
    im = np.asarray(Image.open(CACHE / "surroundings.jpg")).astype(np.float32)
    res = (b["eMax"] - b["eMin"]) / im.shape[1]
    out = {}
    rng = np.random.default_rng(7)
    parts = {"walls": [], "roofs": []}
    for roof, wall in pickle.load(open(CACHE / "far.pkl", "rb")) + pickle.load(open(CACHE / "ring.pkl", "rb")):
        c = roof.reshape(-1, 3)
        m, size = c.mean(0), np.ptp(c[:, :2], axis=0)
        gap = max(AREA["eMin"] - m[0], m[0] - AREA["eMax"], AREA["nMin"] - m[1], m[1] - AREA["nMax"])
        if gap > 1300 or size.prod() < (30 if gap < 400 else 80) or not (b["eMin"] < m[0] < b["eMax"] and b["nMin"] < m[1] < b["nMax"]):
            continue
        ct = roof.mean(1)
        px = im[((b["nMax"] - ct[:, 1]) / res).astype(int).clip(0, im.shape[0] - 1), ((ct[:, 0] - b["eMin"]) / res).astype(int).clip(0, im.shape[1] - 1)]
        parts["roofs"].append((roof, np.median(px, 0)))
        if len(wall):
            parts["walls"].append((wall, np.array([225, 212, 190]) + rng.integers(-22, 12) + np.array([0, 0, rng.integers(-18, 10)])))
    for k, v in parts.items():
        p, c, i, n = [], [], [], 0
        for tri, col in v:
            u, inv = np.unique(np.round(tri.reshape(-1, 3), 2), axis=0, return_inverse=True)
            p.append(u)
            c.append(np.broadcast_to((*np.clip(col, 0, 255).astype(int), 255), (len(u), 4)))
            i.append(inv.reshape(-1) + n)
            n += len(u)
        p = np.concatenate(p)
        out[k] = {"pos": to_local(p), "normal": np.tile([0, 1, 0], (n, 1)), "color": np.concatenate(c), "idx": np.concatenate(i)}
    return out


def main():
    s, h = CFG["surroundings"], CFG["horizon"]
    m = {"near": grid_mesh(np.load(CACHE / "surroundings.npy"), s, 10, AREA),
         "horizon": grid_mesh(np.load(CACHE / "horizon.npy"), h, 80, s)}
    b = far_buildings()
    write(OUT / "surroundings.glb", {**m, **b})
    print({k: (len(v["pos"]), len(v["idx"].reshape(-1)) // 3) for k, v in {**m, **b}.items()})
    Image.open(CACHE / "surroundings.jpg").save(OUT / "surroundings.webp", quality=80, method=5)
    Image.open(CACHE / "horizon.jpg").save(OUT / "horizon.webp", quality=78, method=5)


if __name__ == "__main__":
    main()
