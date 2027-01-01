"""Paesaggio dell'espansione: tre livelli di maglie sempre piu' larghe, dal chilometro vicino alle montagne sullo sfondo.

0: riquadri da 1 km, nodi ogni 5 m, foto a 1,3 m, chioma misurata, alberi e case lontane, divisi in 16 parti da 250 m
1: riquadri da 4 km, nodi ogni 25 m, foto a 4 m
2: riquadri da 16 km, nodi ogni 100 m, foto a 16 m
Uso: python paesaggio.py foto|monti|vicino [km]      (`vicino` va dopo `opere.py`: ai bordi usa il terreno finale)
"""
import io
import json
import pickle
import sys
import time
import urllib.request
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path

import numpy as np
import rasterio
import shapely
from PIL import Image
from rasterio.features import rasterize
from rasterio.merge import merge
from rasterio.transform import from_origin
from scipy import ndimage as ndi

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1])]
from common import CFG, OE, ON, RAW, TILE  # noqa: E402
from piano import coarse  # noqa: E402

OUT = RAW / "paesaggio"
LAKE, VOGORNO = 193.4, 455.1
MID = {"eMin": 2697000, "eMax": 2717000, "nMin": 1106000, "nMax": 1142000}
FAR = {"eMin": 2681000, "eMax": 2729000, "nMin": 1090000, "nMax": 1154000}
CITY = CFG["area"]
WOODS = 340  # fin dove si piantano alberi oltre i tasselli dettagliati


def wms_tile(args):
    """Un riquadro di SWISSIMAGE dal servizio WMS di swisstopo."""
    e0, n0, e1, n1, px = args
    u = ("https://wms.geo.admin.ch/?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=ch.swisstopo.swissimage"
         f"&STYLES=&CRS=EPSG:2056&BBOX={e0},{n0},{e1},{n1}&WIDTH={px}&HEIGHT={px}&FORMAT=image/jpeg")
    for attempt in range(4):
        try:
            req = urllib.request.Request(u, headers={"User-Agent": "091-hustle-pipeline"})
            with urllib.request.urlopen(req, timeout=90) as r:
                return Image.open(io.BytesIO(r.read())).convert("RGB")
        except OSError as e:
            err = e
            time.sleep(2 * attempt + 1)
    raise SystemExit(f"WMS non raggiungibile ({err}). Scarica a mano: {u}")


def photo(job):
    b, px, dest = job
    if not dest.exists():
        wms_tile((*b, px)).save(dest, quality=92)


def photos():
    d = OUT / "foto"
    d.mkdir(parents=True, exist_ok=True)
    jobs = [((e, n, e + 1000, n + 1000), 768, d / f"0_{e}_{n}.jpg") for e, n in coarse()]
    jobs += [((e, n, e + 4000, n + 4000), 1024, d / f"1_{e}_{n}.jpg") for e in range(MID["eMin"], MID["eMax"], 4000) for n in range(MID["nMin"], MID["nMax"], 4000)]
    jobs += [((e, n, e + 16000, n + 16000), 1024, d / f"2_{e}_{n}.jpg") for e in range(FAR["eMin"], FAR["eMax"], 16000) for n in range(FAR["nMin"], FAR["nMax"], 16000)]
    with ThreadPoolExecutor(6) as ex:
        list(ex.map(photo, jobs))
    print("foto", len(jobs))


def wet(z, res, reach):
    """I laghi scendono sotto il pelo dell'acqua, che e' una superficie a parte."""
    return np.where(np.abs(z - LAKE) < 0.7, LAKE - reach, z)


def mountains():
    """Livelli 1 e 2 da swissALTIRegio (10 m)."""
    for lv, b, side, step in ((1, MID, 4000, 25), (2, FAR, 16000, 100)):
        n = (b["eMax"] - b["eMin"]) // step, (b["nMax"] - b["nMin"]) // step
        f = OUT / f"regio{lv}.npy"
        if not f.exists():
            item = CFG["sources"]["swissaltiregio"]["item"]
            href = next(iter(json.load(urllib.request.urlopen(f"https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo.swissaltiregio/items/{item}", timeout=60))["assets"].values()))["href"]
            with rasterio.open(href) as d:
                w = rasterio.windows.from_bounds(b["eMin"] - step * 1.5, b["nMin"] - step * 1.5, b["eMax"] + step * 1.5, b["nMax"] + step * 1.5, d.transform)
                a = d.read(1, window=w, out_shape=(n[1] + 3, n[0] + 3), resampling=rasterio.enums.Resampling.average, boundless=True, fill_value=0).astype(np.float32)
            np.save(f, a)
        a = np.load(f)
        a = np.where(a < 150, np.nan, a)
        if np.isnan(a).any():  # oltre i dati: quota del punto valido piu' vicino
            i = ndi.distance_transform_edt(np.isnan(a), return_distances=False, return_indices=True)
            a = a[tuple(i)]
        a = wet(a, step, 9)
        k = side // step
        for e in range(b["eMin"], b["eMax"], side):
            for m in range(b["nMin"], b["nMax"], side):
                c, r = (e - b["eMin"]) // step, (b["nMax"] - m - side) // step
                pickle.dump({"h": a[r:r + k + 3, c:c + k + 3], "step": step}, open(OUT / f"{lv}_{e}_{m}.pkl", "wb"))
        print("livello", lv, a.shape, "quote", a.min(), a.max())


def raster(folder, b, res, pad_nan=0.0):
    km = [f"{e}-{n}" for e in range(int(b[0]) // 1000, int(b[2] - 1) // 1000 + 1) for n in range(int(b[1]) // 1000, int(b[3] - 1) // 1000 + 1)]
    src = [rasterio.open(f) for f in sorted((RAW / folder).glob("*.tif")) if any(k in f.name for k in km)]
    if not src:
        return None
    a = merge(src, bounds=b, res=res, resampling=rasterio.enums.Resampling.average, nodata=0)[0][0].astype(np.float32)
    return a


def near(job):
    """Un chilometro del livello 0."""
    e, n, fine = job
    done = {tuple(t) for t in fine}
    b = (e - 20, n - 20, e + 1020, n + 1020)
    a = raster("dtm2", b, 2)
    if a is None:
        a = np.full((520, 520), LAKE, np.float32)
    a = np.where(a < 150, LAKE, a)
    g = ndi.gaussian_filter(a, 1.0)
    x, y = e + np.arange(-1, 202) * 5.0, n + 1000 - np.arange(-1, 202) * 5.0
    X, Y = np.meshgrid(x, y)
    h = ndi.map_coordinates(g, [(b[3] - Y) / 2 - 0.5, (X - b[0]) / 2 - 0.5], order=1, mode="nearest")
    h = wet(h, 5, 7)
    # sui tasselli dettagliati vale il terreno finale, nodo per nodo: i bordi combaciano
    for ix in range((e - OE) // TILE - 1, (e - OE) // TILE + 5):
        for iz in range((n - ON) // TILE - 1, (n - ON) // TILE + 5):
            f = RAW / "opere" / f"{ix}_{iz}.pkl"
            if (ix, iz) in done:
                t = pickle.load(open(f, "rb"))["h"]
            elif CITY["eMin"] <= OE + ix * TILE < CITY["eMax"] and CITY["nMin"] <= ON + iz * TILE < CITY["nMax"]:
                t = np.fromfile(RAW.parents[1] / "public/data/ground" / f"{ix}_{iz}.bin", "<u2").reshape(TILE + 3, TILE + 3) / 100 - 20 + CFG["origin"]["h"]
            else:
                continue
            c, r = (X - OE - ix * TILE + 1).astype(int), ((iz + 1) * TILE - (Y - ON) + 1).astype(int)
            m = (c >= 1) & (c <= TILE + 1) & (r >= 1) & (r <= TILE + 1)
            h[m] = t[r[m], c[m]]
    # chioma: altezza media della vegetazione per nodo
    top = raster("dsm", b, 1)
    chm = np.zeros((1040, 1040), np.float32)
    if top is not None:
        chm = top - np.repeat(np.repeat(a, 2, 0), 2, 1)
        chm[(top < 150) | (chm < 1.5) | (chm > 50)] = 0
        # sul lago artificiale i due voli hanno livelli diversi: la differenza e' acqua, non bosco
        water = [q for q in lakes() if q.intersects(shapely.box(*b))]
        if water:
            chm[rasterize([(q, 1) for q in water], chm.shape, transform=from_origin(b[0], b[3], 1, 1), dtype="uint8") > 0] = 0
    km = [RAW / "edifici_km" / f"{e // 1000 + i}-{n // 1000 + j}.pkl" for i in (-1, 0, 1) for j in (-1, 0, 1)]
    recs = [r for f in km if f.exists() for r in pickle.load(open(f, "rb")) if e - 60 < r["c"][0] < e + 1060 and n - 60 < r["c"][1] < n + 1060 and r["roof"]]
    if recs:
        feet = [shapely.convex_hull(shapely.MultiPoint(np.concatenate(r["roof"])[:, :2])) for r in recs]
        feet = [f.buffer(1.5) for f in feet if f.geom_type == "Polygon"]
        if feet:
            chm[rasterize([(f, 1) for f in feet], chm.shape, transform=from_origin(b[0], b[3], 1, 1), dtype="uint8") > 0] = 0
    mean = ndi.uniform_filter(chm, 5)
    canopy = ndi.map_coordinates(mean, [(b[3] - Y) - 0.5, (X - b[0]) - 0.5], order=1, mode="nearest")
    # alberi oltre i tasselli dettagliati
    trees = np.zeros((0, 5), np.float32)
    around = [t for t in done if abs(OE + (t[0] + .5) * TILE - e - 500) < 1200 and abs(ON + (t[1] + .5) * TILE - n - 500) < 1200]
    boxes = [shapely.box(OE + i * TILE, ON + j * TILE, OE + (i + 1) * TILE, ON + (j + 1) * TILE) for i, j in around] + [shapely.box(CITY["eMin"], CITY["nMin"], CITY["eMax"], CITY["nMax"])]
    core = shapely.union_all(boxes)
    ring = core.buffer(WOODS, quad_segs=3).difference(core).intersection(shapely.box(e, n, e + 1000, n + 1000))
    if not ring.is_empty and top is not None:
        sm = ndi.gaussian_filter(chm, 0.9)
        r, c = np.nonzero((sm == ndi.maximum_filter(sm, 5)) & (sm > 3))
        ex, ny = b[0] + c + 0.5, b[3] - r - 0.5
        m = shapely.contains_xy(ring, ex, ny)
        ex, ny, r, c = ex[m], ny[m], r[m], c[m]
        if len(ex):
            hh = ndi.maximum_filter(chm, 3)[r, c]
            z = ndi.map_coordinates(g, [(b[3] - ny) / 2 - 0.5, (ex - b[0]) / 2 - 0.5], order=1)
            from trees import BROAD, SHRUB, mountain
            dice = np.modf(np.abs(np.sin(ex * 12.9898 + ny * 78.233) * 43758.5453))[0]
            kind = np.where(hh < 3.8, SHRUB, BROAD)
            mountain(np.column_stack([ex, ny]), hh, kind, z, dice)
            from scipy.spatial import cKDTree
            p = np.column_stack([ex, ny])
            nn = cKDTree(p).query(p, k=2)[0][:, 1] if len(p) > 1 else np.full(len(p), 5.0)
            rad = np.clip(np.minimum(hh * 0.3, np.maximum(nn * 0.95, 1.2)), hh * np.where(kind == 1, 0.17, 0.24), hh * 0.5)
            trees = np.column_stack([ex - OE, ON - ny, hh, rad, kind]).astype(np.float32)
    pickle.dump({"h": h.astype(np.float32), "chioma": np.clip(canopy, 0, 50), "alberi": trees, "case": houses(recs, e, n)}, open(OUT / f"0_{e}_{n}.pkl", "wb"))
    return len(trees), sum(len(r["roof"]) + len(r["wall"]) for r in recs)


@lru_cache
def lakes():
    return [shapely.force_2d(q).buffer(3) for q, a in pickle.load(open(RAW / "tlm.pkl", "rb"))["TLM_BODENBEDECKUNG"] if a["OBJEKTART"] == 10]


def houses(recs, e, n):
    """Case lontane: triangoli veri di tetti e muri, un colore per edificio, divise per parte da 250 m."""
    im = np.asarray(Image.open(OUT / "foto" / f"0_{e}_{n}.jpg")).astype(np.float32)
    res = 1000 / im.shape[0]
    out = {}
    for r in recs:
        if not (e <= r["c"][0] < e + 1000 and n <= r["c"][1] < n + 1000):
            continue
        roof = np.array(r["roof"], np.float64)
        if np.ptp(roof[..., 0]) * np.ptp(roof[..., 1]) < 26:
            continue
        wall = np.array(r["wall"], np.float64).reshape(-1, 3, 3)
        ct = roof.mean(1)
        px = im[((n + 1000 - ct[:, 1]) / res).astype(int).clip(0, im.shape[0] - 1), ((ct[:, 0] - e) / res).astype(int).clip(0, im.shape[1] - 1)]
        rng = np.random.default_rng(abs(hash(tuple(np.round(r["c"], 1)))) % 2 ** 32)
        rock = r["c"][1] > 1116600 and np.ptp(roof[..., 0]) * np.ptp(roof[..., 1]) < 260
        tone = np.array([150, 145, 136]) + rng.integers(-14, 14) if rock else np.array([225, 212, 190]) + rng.integers(-22, 12) + np.array([0, 0, rng.integers(-18, 10)])
        k = int((r["c"][0] - e) // TILE), int((n + 1000 - r["c"][1]) // TILE)
        d = out.setdefault(k, {"p": [], "c": []})
        d["p"] += [roof, wall]
        d["c"] += [np.repeat(np.append(np.median(px, 0), 0)[None], len(roof), 0), np.repeat(np.append(tone, 255)[None], len(wall), 0)]
    return {k: (np.concatenate(v["p"]), np.clip(np.concatenate(v["c"]), 0, 255).astype(np.uint8)) for k, v in out.items()}


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    what = sys.argv[1]
    if what == "foto":
        photos()
    elif what == "monti":
        mountains()
    else:
        fine = [((a - OE) // TILE, (b - ON) // TILE) for a, b in json.loads((RAW / "tasselli.json").read_text())]
        todo = [(e, n, fine) for e, n in coarse() if len(sys.argv) < 3 or f"{e // 1000}-{n // 1000}" in sys.argv[2:]]
        with ProcessPoolExecutor(4) as ex:
            r = list(ex.map(near, todo))
        print("riquadri", len(r), "alberi", sum(a for a, _ in r), "triangoli case", sum(b for _, b in r))
