"""Funzioni condivise: configurazione, percorsi, mosaici raster, coordinate locali."""
import json
from pathlib import Path

import numpy as np
import rasterio
from rasterio.merge import merge
from scipy.ndimage import map_coordinates

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
CACHE = RAW / "cache"
OUT = ROOT / "public" / "data"
CFG = json.loads((Path(__file__).parent / "config.json").read_text())
AREA = CFG["area"]
OE, ON, OH = CFG["origin"]["e"], CFG["origin"]["n"], CFG["origin"]["h"]
TILE = CFG["tileSize"]
CACHE.mkdir(parents=True, exist_ok=True)


def tiles():
    """Tasselli (ix, iz) relativi all'origine: valgono anche fuori dall'area attuale."""
    for e in range(AREA["eMin"], AREA["eMax"], TILE):
        for n in range(AREA["nMin"], AREA["nMax"], TILE):
            yield (e - OE) // TILE, (n - ON) // TILE, e, n


def to_local(p):
    """LV95/LN02 -> metri locali Three.js: x=est, y=quota, z=-nord."""
    p = np.asarray(p, dtype=np.float64)
    return np.stack([p[..., 0] - OE, p[..., 2] - OH, -(p[..., 1] - ON)], -1)


def mosaic(pattern, bounds, res=None):
    src = [rasterio.open(f) for f in sorted(RAW.glob(pattern))]
    if not src:
        raise SystemExit(f"Manca {pattern}: esegui prima download.py")
    a, _ = merge(src, bounds=bounds, res=res, resampling=rasterio.enums.Resampling.average)
    return a


class Grid:
    """Raster regolare con riga 0 a nord; campionamento bilineare in LV95."""

    def __init__(self, a, e0, n1, res):
        self.a, self.e0, self.n1, self.res = a, e0, n1, res

    def __call__(self, e, n, order=1):
        c = (np.asarray(e) - self.e0) / self.res - 0.5
        r = (self.n1 - np.asarray(n)) / self.res - 0.5
        shape = np.shape(r)
        v = map_coordinates(self.a, [np.atleast_1d(r), np.atleast_1d(c)], order=order, mode="nearest")
        return v.reshape(shape) if shape else float(v[0])


def dtm(pad=100):
    """Terreno swissALTI3D a 0,5 m sull'area, con un margine."""
    b = (AREA["eMin"] - pad, AREA["nMin"] - pad, AREA["eMax"] + pad, AREA["nMax"] + pad)
    f = CACHE / "dtm.npy"
    if f.exists():
        a = np.load(f)
    else:
        a = mosaic("swissalti3d_*_0.5_*.tif", b)[0].astype(np.float32)
        np.save(f, a)
    return Grid(a, b[0], b[3], 0.5)


def game_ground():
    """La stessa superficie del gioco: nodi ogni metro, interpolazione bilineare. Serve per posare gli oggetti."""
    d = dtm()
    fine = Grid(np.load(CACHE / "ground.npy"), d.e0, d.n1, d.res)
    e, n = np.arange(AREA["eMin"] - 1, AREA["eMax"] + 2), np.arange(AREA["nMax"] + 1, AREA["nMin"] - 2, -1)
    E, N = np.meshgrid(e, n)
    return Grid(fine(E, N), e[0] - 0.5, n[0] + 0.5, 1.0)
