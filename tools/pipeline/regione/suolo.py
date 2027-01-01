"""Suolo di un blocco dell'espansione. Uso: BLOCCO=e,n python tools/pipeline/regione/suolo.py

Stesse superfici della citta' (`ground.py`), piu' cio' che serve in valle:
- il letto delle strade carrabili si liscia sul rilievo a 0,5 m, senza spostarlo: le ruote non sentono il rumore del LiDAR;
- fiumi e laghi hanno un alveo sotto il pelo dell'acqua misurato; i massi che sporgono restano;
- una maschera distingue bosco, roccia e ghiaia, dai poligoni di copertura del suolo di swissTLM3D.
Sotto i ponti il terreno resta vuoto: gli impalcati sono in `opere.py`.
"""
import pickle
import sys
from pathlib import Path

import numpy as np
import shapely
from PIL import Image
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import ground as G  # noqa: E402
from common import AREA, BLOCK, CACHE, CFG, OE, OH, ON, OUT, TILE, Grid, dtm, tiles  # noqa: E402
from streets import Streets  # noqa: E402

VOGORNO = 455.1  # pelo del lago di Vogorno in swissTLM3D, alla data del volo
CITY = CFG["area"]
FOREST, ROCK, GRAVEL = (12, 13, 6), (1, 2, 3, 4), (7, 8, 5)


def smooth_in(a, w, sigma):
    """Media gaussiana dei soli punti con peso `w`; il secondo valore dice quanto peso c'era."""
    k = ndi.gaussian_filter(w.astype(np.float32), sigma)
    return ndi.gaussian_filter(np.where(w > 0, a, 0).astype(np.float32) * w, sigma) / np.maximum(k, 1e-6), k


class Raster:
    """Griglia del rilievo a 0,5 m, margine compreso."""

    def __init__(self, d):
        self.d, self.shape = d, d.a.shape
        self.tf = from_origin(d.e0, d.n1, d.res, d.res)

    def burn(self, geoms):
        geoms = [g for g in geoms if g is not None and not g.is_empty]
        return rasterize([(g, 1) for g in geoms], self.shape, transform=self.tf, dtype="uint8").astype(bool) if geoms else np.zeros(self.shape, bool)


def roads(a, r, st):
    """Liscia il letto delle strade: contano solo i punti in piano, cosi' muri e scarpate vicini non lo inclinano."""
    on = r.burn([st.carriage, st.parking.intersection(st.carriage.buffer(12))])
    if not on.any():
        return a
    # l'altezza di riferimento toglie la pendenza generale prima di misurare quanto e' ripido il punto
    slope = np.hypot(*np.gradient(ndi.gaussian_filter(a, 1.2), 0.5))
    w = on * np.exp(-((slope / 0.28) ** 2)) + on * 1e-3
    z, k = smooth_in(a, w, 5)
    z2, _ = smooth_in(a, w, 12)
    z = np.where(k > 0.02, z, z2)
    z, _ = smooth_in(z, on.astype(np.float32), 3)
    far, idx = ndi.distance_transform_edt(~on, return_indices=True)
    far = far * 0.5
    edge = z[idx[0], idx[1]]
    t = np.clip((far - 0.6) / 2.0, 0, 1)
    t = t * t * (3 - 2 * t)
    return np.where(far < 2.6, edge * (1 - t) + a * t, a).astype(np.float32)


def noise(E, N, step, seed):
    """Rumore morbido legato alle coordinate: uguale nei blocchi vicini."""
    def h(i, j):
        return np.modf(np.abs(np.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453))[0]
    x, y = E / step, N / step
    i, j = np.floor(x), np.floor(y)
    u, v = x - i, y - j
    u, v = u * u * (3 - 2 * u), v * v * (3 - 2 * v)
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v


def flow_lines(tlm):
    """Punti lungo i corsi d'acqua con la direzione della corrente (verso le quote basse)."""
    p, u = [], []
    for g, r in tlm["TLM_FLIESSGEWAESSER"]:
        for l in g.geoms:
            c = np.asarray(l.coords)
            if len(c) < 2:
                continue
            c = c if c[0, 2] >= c[-1, 2] else c[::-1]
            s = shapely.segmentize(shapely.LineString(c[:, :2]), 4)
            q = np.asarray(s.coords)
            v = np.gradient(q, axis=0) if len(q) > 1 else q * 0
            p.append(q)
            u.append(v / np.maximum(np.hypot(v[:, 0], v[:, 1]), 1e-6)[:, None])
    return (np.concatenate(p), np.concatenate(u)) if p else (np.zeros((1, 2)), np.array([[1.0, 0]]))


def water(a, r, lake, road, tlm):
    """Alveo e pelo dell'acqua. Restituisce terreno, quota dell'acqua (0 = asciutto) e direzione della corrente."""
    d = r.d
    beds = [g for g, q in tlm["TLM_BODENBEDECKUNG"] if q["OBJEKTART"] == 5]
    still = [g for g, q in tlm["TLM_BODENBEDECKUNG"] if q["OBJEKTART"] == 10]
    brooks = [g.buffer(1.1) for g, q in tlm["TLM_FLIESSGEWAESSER"] if q["OBJEKTART"] == 4 and q["STUFE"] >= 0]
    rows, cols = np.indices(r.shape)
    E, N = d.e0 + (cols + 0.5) * 0.5, d.n1 - (rows + 0.5) * 0.5
    level = np.zeros(r.shape, np.float32)
    # laghi e stagni: superficie piana alla quota del rilievo
    # il lago di Vogorno ha la quota di swissTLM3D: nel volo del rilievo era quasi vuoto, e sotto si vede il fondo vero
    basin = r.burn([g for g in still if g.area > 1e6 and g.centroid.y > 1116000]) & ~lake & (a < VOGORNO + 3)
    a = np.where(basin, np.minimum(a, VOGORNO - 0.4), a)
    level[basin] = VOGORNO
    pond = r.burn(still) & ~lake & ~basin
    lab, n = ndi.label(pond)
    for i, s in enumerate(ndi.find_objects(lab), 1):
        m = lab[s] == i
        z = float(np.median(a[s][m]))
        depth = np.clip(0.4 + ndi.distance_transform_edt(np.pad(m, 1))[1:-1, 1:-1] * 0.5 * 0.45, 0, 1.6)
        a[s] = np.where(m, np.minimum(a[s], z - depth), a[s])
        level[s] = np.where(m, z, level[s])
    # corsi d'acqua: il pelo segue il rilievo, i massi che sporgono restano fuori
    shore = ndi.binary_dilation(lake | basin, iterations=5)
    run = (r.burn(beds) | r.burn(brooks)) & ~shore & ~pond & ~road
    if run.any():
        z1, _ = smooth_in(a, run.astype(np.float32), 9)
        rock = run & (a > z1 + 0.38)
        z2, _ = smooth_in(a, (run & ~rock).astype(np.float32) + run * 1e-3, 3)
        far = ndi.distance_transform_edt(run) * 0.5
        depth = np.clip(0.12 + 0.2 * far, 0, 2.3) * (0.55 + 0.9 * noise(E, N, 7.0, 3))
        bed = z2 - depth + 0.25 * (noise(E, N, 1.7, 5) - 0.5) * np.clip(far / 2, 0, 1)
        a = np.where(run & ~rock, np.minimum(bed, a), a)
        level = np.where(run, z2, level)
    wet = level > 0
    if not wet.any():
        return a, level, np.zeros(r.shape, np.uint8), wet
    # il pelo continua un poco sotto le sponde, cosi' la riva la disegna il terreno
    dist, idx = ndi.distance_transform_edt(~wet, return_indices=True)
    level = np.where(dist * 0.5 < 1.6, level[idx[0], idx[1]] - 0.04, 0)
    p, u = flow_lines(tlm)
    _, k = cKDTree(p).query(np.column_stack([E[level > 0], N[level > 0]]))
    ang = np.zeros(r.shape, np.uint8)
    ang[level > 0] = np.round((np.arctan2(u[k, 1], u[k, 0]) + np.pi) / (2 * np.pi) * 254).astype(np.uint8) + 1
    ang[r.burn(still)] = 0  # acqua ferma
    return a, level, ang, wet


def wild(tlm, wet_q, z):
    """Bosco, roccia, ghiaia a 1 m, sfumati: tre canali."""
    out = []
    tracks = [shapely.LineString(p).buffer(1.0) for p, g in pickle.load(open(CACHE / "osm.pkl", "rb"))[1] if g.get("highway") in ("path", "track") and len(p) > 1]
    slope = np.hypot(*np.gradient(ndi.gaussian_filter(z, 1.5), 0.5))
    for kinds in (FOREST, ROCK, GRAVEL):
        m = G.burn([g for g, r in tlm["TLM_BODENBEDECKUNG"] if r["OBJEKTART"] in kinds] + (tracks if kinds == GRAVEL else [])).astype(np.float32)
        if kinds == ROCK:
            m = np.maximum(m, (np.clip((slope - 0.95) / 0.3, 0, 1)).repeat(2, 0).repeat(2, 1))
        if kinds == GRAVEL:
            m = np.maximum(m, ndi.binary_dilation(wet_q, iterations=6))
        m = ndi.gaussian_filter(m, 3)
        out.append(m.reshape(G.H // 4, 4, G.W // 4, 4).mean((1, 3)))
    return np.clip(np.stack(out, -1) * 255, 0, 255).astype(np.uint8)


def main():
    tlm = pickle.load(open(CACHE / "tlm.pkl", "rb"))
    d = dtm()
    r = Raster(d)
    a = np.where(d.a < 150, G.LAKE, d.a).astype(np.float32)
    d.a = a
    lake = G.lake_mask(d)
    dist = ndi.distance_transform_edt(lake) * d.res
    a = a.copy()
    a[lake] = G.LAKE - np.clip(0.8 + dist[lake] * 0.25, 0, 9)
    a = G.level(a, d)
    pad = int((AREA["eMin"] - d.e0) / d.res)
    q = lambda m: m[pad:-pad, pad:-pad].repeat(2, 0).repeat(2, 1)
    lakeq = q(lake)
    st = Streets(G.vector(lakeq, 1.0, 50) if lakeq.any() else shapely.Polygon())
    a = roads(a, r, st)
    a, level, ang, wet = water(a, r, lake, r.burn([st.carriage.buffer(0.7)]), tlm)
    d.a = a
    np.save(CACHE / "ground.npy", a)
    np.savez_compressed(CACHE / "acqua.npz", level=level, ang=ang)
    foot = np.load(CACHE / "roofz.npy") > 0
    s = G.surfaces(d, lakeq | q(wet), foot, st)
    G.sidewalks(st)

    out = OUT / "suolo"
    out.mkdir(exist_ok=True)
    natural = wild(tlm, q(wet), a[pad:-pad, pad:-pad])
    n_px, res = TILE * 2, 0.5
    asphalt = s["asphalt_v"]
    lv = Grid(level, d.e0, d.n1, d.res)
    for ix, iz, e, n in tiles():
        mx, my = int((e - AREA["eMin"]) / G.R), int((AREA["nMax"] - n - TILE) / G.R)
        k = int(TILE / G.R)
        Image.fromarray(s["base"][my:my + k, mx:mx + k]).resize((512, 512), Image.Resampling.BOX if k > 1100 else Image.Resampling.BICUBIC).save(out / f"{ix}_{iz}.webp", quality=80, method=6)
        for name, vs in (("m", (asphalt, s["stone_v"], s["grass_v"])), ("n", (st.walk, s["paved_v"], st.bld))):
            m = np.stack([G.distance(v, e, n + TILE, n_px, res, 4) for v in vs], -1)
            Image.fromarray(m).resize((512, 512), Image.Resampling.BICUBIC).save(out / f"{ix}_{iz}_{name}.webp", quality=82, method=6)
        w = natural[my // 4:(my + k) // 4, mx // 4:(mx + k) // 4]
        Image.fromarray(w).resize((256, 256), Image.Resampling.BICUBIC).save(out / f"{ix}_{iz}_w.webp", quality=78, method=6)
        E, N = np.meshgrid(e + np.arange(-1, TILE + 2), n + TILE - np.arange(-1, TILE + 2))
        np.savez_compressed(out / f"{ix}_{iz}.npz", h=d(E, N).astype(np.float32), level=lv(E, N, 0).astype(np.float32), ang=Grid(ang, d.e0, d.n1, d.res)(E, N, 0).astype(np.uint8))
    quads, col = st.markings()
    np.savez_compressed(CACHE / "segni.npz", q=quads, c=col)
    pickle.dump({"signs": st.signs, "stalls": st.stalls, "bays": st.bays}, open(CACHE / "streets.pkl", "wb"))
    pickle.dump({"carriage": st.carriage, "bld": st.bld, "walk": st.walk}, open(CACHE / "vie.pkl", "wb"))
    print(BLOCK, "carreggiate", round(st.carriage.area), "acqua", int(wet.sum() / 4), "m2, segnaletica", len(col), (OE, ON, OH) and "")


if __name__ == "__main__":
    main()
