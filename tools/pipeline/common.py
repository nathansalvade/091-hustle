"""Funzioni condivise: configurazione, percorsi, mosaici raster, coordinate locali."""
import json
import os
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
# L'espansione passa dagli stessi moduli un chilometro alla volta: BLOCCO="e,n" sposta area, cache e uscita su quel blocco.
BLOCK = tuple(map(int, os.environ["BLOCCO"].split(","))) if "BLOCCO" in os.environ else None
if BLOCK:
    AREA = {"eMin": BLOCK[0], "eMax": BLOCK[0] + 1000, "nMin": BLOCK[1], "nMax": BLOCK[1] + 1000}
    CACHE = RAW / "blocchi" / f"{BLOCK[0] // 1000}-{BLOCK[1] // 1000}"
    OUT = CACHE / "uscita"
    OUT.mkdir(parents=True, exist_ok=True)
FOLDER = {"swissalti3d": "dtm", "swissimage": "orto", "swisssurface3d-raster": "dsm"}
CACHE.mkdir(parents=True, exist_ok=True)


def tiles():
    """Tasselli (ix, iz) relativi all'origine: valgono anche fuori dall'area attuale. Nei blocchi solo quelli scelti da `regione/piano.py`."""
    wanted = {tuple(t) for t in json.loads((RAW / "tasselli.json").read_text())} if BLOCK else None
    for e in range(AREA["eMin"], AREA["eMax"], TILE):
        for n in range(AREA["nMin"], AREA["nMax"], TILE):
            if wanted is None or (e, n) in wanted:
                yield (e - OE) // TILE, (n - ON) // TILE, e, n


def to_local(p):
    """LV95/LN02 -> metri locali Three.js: x=est, y=quota, z=-nord."""
    p = np.asarray(p, dtype=np.float64)
    return np.stack([p[..., 0] - OE, p[..., 2] - OH, -(p[..., 1] - ON)], -1)


def mosaic(pattern, bounds, res=None):
    files = sorted(RAW.glob(pattern))
    if BLOCK:
        km = {f"{e}-{n}" for e in range(int(bounds[0]) // 1000, int(bounds[2] - 1) // 1000 + 1) for n in range(int(bounds[1]) // 1000, int(bounds[3] - 1) // 1000 + 1)}
        files = [f for f in sorted((RAW / FOLDER[pattern.split("_")[0].rstrip("*")]).glob("*.tif")) if any(k in f.name for k in km)]
    src = [rasterio.open(f) for f in files]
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
