"""Terreno, superfici, strade, lago: raster di lavoro in cache e file di gioco per tassello."""
import json
import pickle

import numpy as np
import shapely
import shapely.ops
from PIL import Image
from rasterio.features import rasterize, shapes
from rasterio.transform import from_origin
from scipy import ndimage as ndi

import osm
from common import AREA, CACHE, CFG, OE, OH, ON, OUT, TILE, dtm, mosaic, tiles
from streets import BOX, CARS, STONE, TLM_WIDTH, Streets, lines_of, num, parts, road_list

LAKE = 193.396  # quota del lago in swissALTI3D, LN02
R = 0.25
W, H = int((AREA["eMax"] - AREA["eMin"]) / R), int((AREA["nMax"] - AREA["nMin"]) / R)
TF = from_origin(AREA["eMin"], AREA["nMax"], R, R)
SPREAD = 2.0  # metri coperti dalle distanze scritte nelle maschere


def burn(geoms, value=1, touched=False):
    geoms = [g for g in geoms if g is not None and not g.is_empty]
    if not geoms:
        return np.zeros((H, W), np.uint8)
    return rasterize([(g, value) for g in geoms], (H, W), transform=TF, all_touched=touched, dtype="uint8")


def lake_mask(d):
    flat = np.abs(d.a - LAKE) < 0.03
    lab, n = ndi.label(flat)
    size = np.bincount(lab.ravel())
    size[0] = 0
    return np.isin(lab, np.flatnonzero(size > 20000))


def terrain():
    d = dtm()
    a = d.a.copy()
    lake = lake_mask(d)
    dist = ndi.distance_transform_edt(lake) * d.res
    a[lake] = LAKE - np.clip(0.8 + dist[lake] * 0.25, 0, 9)
    # ponti: swissALTI3D li rimuove, la quota dell'impalcato viene da swissTLM3D
    rows, cols = np.indices(a.shape)
    n_b = 0
    for g, r in pickle.load(open(CACHE / "tlm.pkl", "rb"))["TLM_STRASSE"]:
        if r["KUNSTBAUTE"] != 200 or r["STUFE"] < 0:
            continue
        w = TLM_WIDTH.get(r["OBJEKTART"], 2.5) / 2 + 1.5
        for part in g.geoms:
            c = np.asarray(part.coords)
            flat = shapely.LineString(c[:, :2])
            e0, n0, e1, n1 = flat.buffer(w).bounds
            c0, c1 = int((e0 - d.e0) / d.res), int((e1 - d.e0) / d.res) + 1
            r0, r1 = int((d.n1 - n1) / d.res), int((d.n1 - n0) / d.res) + 1
            if c0 < 0 or r0 < 0 or c1 >= a.shape[1] or r1 >= a.shape[0]:
                continue
            E = d.e0 + (cols[r0:r1, c0:c1] + 0.5) * d.res
            N = d.n1 - (rows[r0:r1, c0:c1] + 0.5) * d.res
            P = shapely.points(E, N)
            near = shapely.distance(flat, P) < w
            s = shapely.line_locate_point(flat, P)
            z = np.interp(s, np.r_[0, np.cumsum(np.hypot(*np.diff(c[:, :2], axis=0).T))], c[:, 2])
            sub = a[r0:r1, c0:c1]
            sub[near] = np.maximum(sub[near], z[near])
            n_b += 1
    d.a = level(a, d)
    np.save(CACHE / "ground.npy", d.a)
    return d, lake, n_b


def level(a, d):
    """Toglie i dossi che swissALTI3D lascia al piede delle case (rampe, terrapieni e resti dei volumi rimossi) dove attorno e' piano.

    La quota attesa viene dal suolo libero oltre 5 m dai muri; nei vicoli in pendenza e sulle scarpate non cambia nulla.
    """
    foot = np.zeros(a.shape, bool)
    pad = int((AREA["eMin"] - d.e0) / d.res)
    f = np.load(CACHE / "roofz.npy") > 0
    foot[pad:-pad, pad:-pad] = f[::2, ::2] | f[1::2, 1::2]
    away = ndi.distance_transform_edt(~foot) * d.res
    free = ((away > 5) | (~foot & (away > 3) & (ndi.maximum_filter(away, 21) < 5))).astype(np.float32)
    w = ndi.gaussian_filter(free, 12)
    want = ndi.gaussian_filter(a * free, 12) / np.maximum(w, 1e-6)
    flat = np.hypot(*np.gradient(ndi.gaussian_filter(want, 6), d.res)) < 0.05
    flat = ndi.gaussian_filter((flat & (w > 0.02)).astype(np.float32), 6)
    over = a - want
    # sopra 1,4 m e' un terrapieno vero (terrazza, sagrato): resta com'e'
    k = flat * np.clip((7 - away) / 3, 0, 1) * np.clip((1.4 - over) / 0.3, 0, 1) * (over > 0)
    return (a - np.maximum(over - 0.05, 0) * k).astype(np.float32)


def heights(d):
    """Nodi ogni metro con un bordo di 1 m per le normali; centimetri sopra OH-20."""
    for ix, iz, e, n in tiles():
        E, N = np.meshgrid(e + np.arange(-1, TILE + 2), n + TILE - np.arange(-1, TILE + 2))
        np.round((d(E, N) - OH + 20) * 100).astype("<u2").tofile(OUT / "ground" / f"{ix}_{iz}.bin")


def distance(geom, e0, n1, size, res=0.25, fine=4):
    """Distanza con segno dal bordo di un poligono (positiva dentro), da 0 a 255: a 0,25 m resta precisa al centimetro."""
    pad = int(SPREAD / res) + 2
    k = (size + pad * 2) * fine
    tf = from_origin(e0 - pad * res, n1 + pad * res, res / fine, res / fine)
    clip = geom.intersection(shapely.box(e0 - pad * res - 1, n1 - (size + pad) * res - 1, e0 + (size + pad) * res + 1, n1 + pad * res + 1))
    if clip.is_empty:
        return np.zeros((size, size), np.uint8)
    m = rasterize([(clip, 1)], (k, k), transform=tf, dtype="uint8").astype(bool)
    if m.all():
        return np.full((size, size), 255, np.uint8)
    d = ndi.distance_transform_edt(m) - ndi.distance_transform_edt(~m)
    d -= 0.5 * np.sign(d)
    d = d.reshape(size + pad * 2, fine, size + pad * 2, fine).mean((1, 3))[pad:-pad, pad:-pad] * res / fine
    return np.clip(np.round(127.5 + d / SPREAD * 127.5), 0, 255).astype(np.uint8)


def vector(mask, smooth=1.0, area=6.0):
    """Poligoni morbidi da una maschera a 0,25 m."""
    k = ndi.gaussian_filter(mask.astype(np.float32), smooth * 2) > 0.5
    p = [shapely.geometry.shape(s) for s, v in shapes(k.astype(np.uint8), mask=k, transform=TF) if v == 1]
    return shapely.union_all([q.simplify(0.35).buffer(0.8, quad_segs=3).buffer(-0.8, quad_segs=3) for q in p if q.area > area])


def sidewalks(st):
    """Marciapiedi tagliati sulla stessa maglia da 1 m del terreno, piu' i bordi: il gioco li posa sulle sue quote."""
    (OUT / "walks").mkdir(parents=True, exist_ok=True)
    walk = st.walk
    shapely.prepare(walk)
    edge_all = shapely.segmentize(shapely.union_all(lines_of(walk.boundary)), 1.0)
    near_bld = st.bld.buffer(0.15)
    shapely.prepare(near_bld)
    tot = 0
    for ix, iz, e, n in tiles():
        c, r = np.meshgrid(np.arange(TILE), np.arange(TILE))
        x0, y1 = e + c.ravel(), n + TILE - r.ravel()
        cells = shapely.box(x0, y1 - 1, x0 + 1, y1)
        hit = shapely.intersects(walk, cells)
        x0, y1 = x0[hit], y1[hit]
        verts, idx = {}, []

        def vid(p):
            k = (int(round((p[0] - e) * 100)), int(round((n + TILE - p[1]) * 100)))
            return verts.setdefault(k, len(verts))

        # due triangoli per cella, con la stessa diagonale della maglia del gioco
        for tri in (((0, 0), (0, -1), (1, 0)), ((1, 0), (0, -1), (1, -1))):
            t = np.stack([np.column_stack([x0 + a, y1 + b]) for a, b in tri], 1)
            if not len(t):
                continue
            q = shapely.polygons(t)
            full = shapely.contains(walk, q)
            for k in np.flatnonzero(full):
                idx.append([vid(v) for v in t[k]])
            for g in shapely.intersection(walk, q[~full]):
                for part in parts(g, 1e-3):
                    ring = np.asarray(part.exterior.coords)[:-1]
                    if len(part.interiors) or shapely.convex_hull(part).area > part.area + 1e-3:
                        tris = [np.asarray(w.exterior.coords)[:3] for w in shapely.constrained_delaunay_triangles(part).geoms]
                    else:
                        tris = [ring[[0, i, i + 1]] for i in range(1, len(ring) - 1)]
                    for w in tris:
                        a = np.cross(np.append(w[1] - w[0], 0), np.append(w[2] - w[0], 0))[2]
                        if abs(a) > 1e-4:
                            idx.append([vid(v) for v in (w if a > 0 else w[::-1])])
        k = np.array(list(verts) or np.zeros((0, 2)), np.uint16).reshape(-1, 2)
        lift = np.round(st.lift(np.column_stack([e + k[:, 0] / 100, n + TILE - k[:, 1] / 100])) * 1000).astype(np.uint8) if len(k) else np.zeros(0, np.uint8)
        # bordi: a sinistra di ogni tratto c'e' il marciapiede
        seg = []
        for l in lines_of(edge_all.intersection(shapely.box(e, n, e + TILE, n + TILE))):
            p = np.asarray(l.coords)
            for a, b in zip(p[:-1], p[1:]):
                L = np.hypot(*(b - a))
                if L < 0.03:
                    continue
                m, v = (a + b) / 2, np.array([-(b - a)[1], (b - a)[0]]) / L
                if not walk.contains(shapely.Point(m + v * 0.05)):
                    a, b, v = b, a, -v
                pt = shapely.Point(m - v * 0.08)
                if near_bld.contains(pt):
                    continue
                seg.append((*a, *b, 1 if st.kerb_near.contains(pt) else 0))
        s = np.array(seg).reshape(-1, 5)
        ends = np.column_stack([(s[:, 0] - e), (n + TILE - s[:, 1]), (s[:, 2] - e), (n + TILE - s[:, 3])]) * 100
        ls = [np.round(st.lift(s[:, i:i + 2]) * 1000).astype(np.uint8) if len(s) else np.zeros(0, np.uint8) for i in (0, 2)]
        i32 = np.array(idx, np.uint32).reshape(-1)
        with open(OUT / "walks" / f"{ix}_{iz}.bin", "wb") as f:
            np.array([len(k), len(i32), len(s)], "<u4").tofile(f)
            i32.astype("<u4").tofile(f)
            k.astype("<u2").tofile(f)
            np.clip(np.round(ends), 0, TILE * 100).astype("<u2").tofile(f)
            lift.tofile(f)
            ls[0].tofile(f)
            ls[1].tofile(f)
            s[:, 4].astype(np.uint8).tofile(f)
        tot += len(i32) // 3
    print("marciapiedi:", round(walk.area), "m2,", tot, "triangoli")


def surfaces(d, lakeq, foot, st):
    """Colore del suolo e poligoni delle superfici; scrive in cache `surf.npz` per alberi e arredo."""
    b = (AREA["eMin"], AREA["nMin"], AREA["eMax"], AREA["nMax"])
    ortho = np.moveaxis(mosaic("swissimage*", b, R)[:3], 0, -1).astype(np.float32)
    lum = ortho.mean(-1)
    exg = 2 * ortho[..., 1] - ortho[..., 0] - ortho[..., 2]
    chm = np.load(CACHE / "veg.npz")["chm"].repeat(2, 0).repeat(2, 1)
    carriage, parking, stone, walk = (burn([g]) > 0 for g in (st.carriage, st.parking, st.stone, st.walk))
    paved = burn([st.paved]) > 0
    pad = int((AREA["eMin"] - d.e0) / d.res)
    rail, lawn = burn([st.rail]) > 0, burn([st.lawn]) > 0
    hard = carriage | parking | stone | walk | paved | rail
    # verde: prati OSM, ortofoto verde, terreno sotto le chiome vicino ai prati, scarpate
    green = ndi.gaussian_filter((exg > 14).astype(np.float32), 3) > 0.45
    z = d.a[pad:-pad, pad:-pad]
    slope = np.hypot(*np.gradient(ndi.gaussian_filter(z, 2), 0.5)).repeat(2, 0).repeat(2, 1)
    open_green = green & (chm < 2)
    grass = lawn | open_green | ((chm > 2.5) & (ndi.distance_transform_edt(~(open_green | lawn)) * R < 5)) | (slope > 0.45)
    grass &= ~hard & ~foot & ~lakeq
    grass_v = vector(grass, 0.9, 8).difference(shapely.union_all([st.carriage, st.parking, st.stone, st.walk, st.paved, st.bld]).buffer(0.02))
    asphalt_v, paved_v = shapely.union_all([st.carriage, st.parking]), st.paved.difference(shapely.union_all([st.carriage, st.parking, st.stone, st.walk]))

    # il pavimento dei portici sta sotto i tetti: solo nella texture del suolo prende la pietra della piazza
    arc_v = shapely.LineString(CFG["portici"]).buffer(11).intersection(st.bld.buffer(0.3))
    stone_v = st.stone.union(arc_v).difference(asphalt_v).difference(st.walk)

    # colore del suolo: la mediana locale dell'ortofoto senza auto, chiome e ombre, separata per verde e superfici dure
    def tint(valid, size=13):
        idx = ndi.distance_transform_edt(~valid, return_distances=False, return_indices=True)
        fill = ortho[idx[0], idx[1]]
        small = np.stack([ndi.median_filter(ndi.zoom(fill[..., i], 0.2, order=1), size=size) for i in range(3)], -1)
        return np.stack([ndi.zoom(ndi.gaussian_filter(small[..., i], 2), 5, order=1) for i in range(3)], -1)[:H, :W]

    lit = ~foot & ~lakeq & (chm < 2) & (lum < 225)
    med = tint(lit & ~green & (lum > 90))
    g = med.mean(-1, keepdims=True)
    med = (g + (med - g) * 0.5) * np.clip(g, 118, 156) / np.maximum(g, 1)
    turf = tint(lit & green & (lum > 58), 9)
    g = turf.mean(-1, keepdims=True)
    turf *= np.clip(g, 74, 100) / np.maximum(g, 1)
    soft = lambda m, s=0.8: ndi.gaussian_filter(m.astype(np.float32), s)[..., None]
    tone = np.where(carriage[..., None], 0.80, np.where(stone[..., None], 1.04, np.where(walk[..., None], 1.12, 1.0)))
    k = soft(burn([grass_v]) > 0)
    base = med * tone * (1 - k) + turf * k
    # un po' della trama vera dell'ortofoto dove il suolo e' libero, senza ombre nette
    detail = np.clip(lum / np.maximum(ndi.gaussian_filter(lum, 6), 1), 0.75, 1.3)[..., None]
    free = soft(lit & (lum > 70) & ~carriage & ~parking & ~walk, 4)
    base = base * (1 + (detail - 1) * 0.55 * free)
    base[lakeq] = ortho[lakeq]
    base[rail] = base[rail] * 0.4 + np.array([112, 100, 90]) * 0.6
    base = np.clip(base, 0, 255).astype(np.uint8)
    np.savez_compressed(CACHE / "surf.npz", carriage=carriage, asphalt=carriage | parking, stone=stone, walk=walk, grass=grass, rail=rail,
                        lake=lakeq, parking=parking, hard=hard)
    return {"base": base, "asphalt_v": asphalt_v, "stone_v": stone_v, "grass_v": grass_v, "paved_v": paved_v}


def main():
    d, lake, n_b = terrain()
    print("ponti ricostruiti:", n_b)
    pts, ways = osm.load()
    roads = road_list()
    foot = np.load(CACHE / "roofz.npy") > 0  # impronte degli edifici
    pad = int((AREA["eMin"] - d.e0) / d.res)
    lakeq = lake[pad:-pad, pad:-pad].repeat(2, 0).repeat(2, 1)
    lake_v = vector(lakeq, 1.0, 50)
    st = Streets(lake_v)
    print("carreggiate", round(st.carriage.area), "marciapiedi", round(st.walk.area), "parcheggi", round(st.parking.area), "pietra", round(st.stone.area), flush=True)

    s = surfaces(d, lakeq, foot, st)
    base, asphalt_v, stone_v, grass_v, paved_v = (s[k] for k in ("base", "asphalt_v", "stone_v", "grass_v", "paved_v"))
    sidewalks(st)

    (OUT / "ground").mkdir(parents=True, exist_ok=True)
    ts = 1024
    m1, m2 = np.zeros((H, W, 3), np.uint8), np.zeros((H, W, 3), np.uint8)
    n_px = int(TILE / R)
    for ix, iz, e, n in tiles():
        mx, my = int((e - AREA["eMin"]) / R), int((AREA["nMax"] - n - TILE) / R)
        box = np.s_[my:my + n_px, mx:mx + n_px]
        for m, vs in ((m1, (asphalt_v, stone_v, grass_v)), (m2, (st.walk, paved_v, st.bld))):
            for i, v in enumerate(vs):
                m[box + (i,)] = distance(v, e, n + TILE, n_px)
        Image.fromarray(base[box]).resize((ts, ts), Image.Resampling.BICUBIC).save(OUT / "ground" / f"{ix}_{iz}.webp", quality=86, method=5)
        Image.fromarray(m1[box]).save(OUT / "ground" / f"{ix}_{iz}_m.webp", lossless=True, quality=90, method=4)
        Image.fromarray(m2[box]).save(OUT / "ground" / f"{ix}_{iz}_n.webp", lossless=True, quality=90, method=4)
    Image.fromarray(base).resize((4096, 2731), Image.Resampling.LANCZOS).save(OUT / "overview.webp", quality=84, method=5)
    heights(d)
    # da lontano bastano distanze a 0,7 m
    for m, suffix in ((m1, "m"), (m2, "n")):
        Image.fromarray(m).resize((2048, 1366), Image.Resampling.BOX).save(OUT / f"overview_{suffix}.webp", quality=92)

    # lago, moli e barriera invisibile lungo la riva
    polys = [shapely.geometry.shape(s) for s, v in shapes(lakeq.astype(np.uint8), mask=lakeq, transform=TF) if v == 1]
    lake_p = shapely.union_all([p for p in polys if p.area > 200]).simplify(0.4)
    decks = [shapely.LineString(p).buffer(1.1, cap_style="square") if not osm.polygon(p) else osm.polygon(p)
             for p, g in ways if g.get("man_made") == "pier"]
    decks = [q for q in decks if q.intersects(BOX)]
    # i moli a meno di 4 m da terra vengono collegati alla riva
    land = BOX.difference(lake_p)
    for q in list(decks):
        dist = q.distance(land)
        if 0 < dist < 4:
            a, c = shapely.ops.nearest_points(q, land)
            decks.append(shapely.LineString([a, c]).buffer(1.0, cap_style="square"))
    deck = shapely.union_all(decks).intersection(lake_p.buffer(2.5)).intersection(BOX).simplify(0.1)
    free = lake_p.difference(deck.buffer(-0.15)).buffer(-0.2)
    ring = lambda q: [[round(x - OE, 2), round(-(y - ON), 2)] for x, y in q]
    parts = lambda g: [q for q in getattr(g, "geoms", [g]) if q.geom_type == "Polygon" and q.area > 1]
    fence = [ring(r.coords) for q in parts(free) for r in (q.exterior, *q.interiors)]
    names = [{"p": ring(shapely.LineString(r["p"]).simplify(0.3).coords), "w": round(r["w"], 1), "k": r["kind"], "n": r["name"],
              "o": r["oneway"], "u": int(r["under"])} for r in roads]
    json.dump({"lakeY": round(LAKE - OH, 3), "fence": fence, "lake": [ring(q.exterior.coords) for q in parts(lake_p)],
               "decks": [{"o": ring(q.exterior.coords), "h": [ring(i.coords) for i in q.interiors]} for q in parts(deck)],
               "roads": names}, open(OUT / "map.json", "w"), separators=(",", ":"), ensure_ascii=False)
    # segnaletica: solo pianta, le quote le mette il gioco sulla sua maglia
    q, col = st.markings()
    np.stack([q[..., 0] - OE, ON - q[..., 1]], -1).astype("<f4").tofile(OUT / "markings.bin")
    col.tofile(OUT / "markings_col.bin")
    pickle.dump({"signs": st.signs, "stalls": st.stalls, "bays": st.bays}, open(CACHE / "streets.pkl", "wb"))
    print("strade:", len(roads), "segnaletica:", len(col), "moli:", len(parts(deck)))


if __name__ == "__main__":
    main()
