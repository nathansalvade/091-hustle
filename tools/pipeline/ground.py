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

LAKE = 193.396  # quota del lago in swissALTI3D, LN02
R = 0.25
W, H = int((AREA["eMax"] - AREA["eMin"]) / R), int((AREA["nMax"] - AREA["nMin"]) / R)
TF = from_origin(AREA["eMin"], AREA["nMax"], R, R)
BOX = shapely.box(AREA["eMin"], AREA["nMin"], AREA["eMax"], AREA["nMax"])
WIDTH = {"trunk": 8, "trunk_link": 5, "primary": 7, "secondary": 6.5, "tertiary": 6, "residential": 5.5, "unclassified": 5,
         "living_street": 5, "service": 3.6, "pedestrian": 4, "footway": 2, "cycleway": 2.4, "steps": 2.2, "path": 1.5,
         "track": 2.5}
CARS = {"trunk", "trunk_link", "primary", "secondary", "tertiary", "residential", "unclassified", "living_street", "service"}
STONE = {"sett", "unhewn_cobblestone", "cobblestone", "paving_stones", "pebblestone", "stone"}
TLM_WIDTH = {8: 10, 20: 8, 9: 6, 21: 5, 10: 4, 11: 3}


def burn(geoms, value=1, touched=False):
    geoms = [g for g in geoms if g is not None and not g.is_empty]
    if not geoms:
        return np.zeros((H, W), np.uint8)
    return rasterize([(g, value) for g in geoms], (H, W), transform=TF, all_touched=touched, dtype="uint8")


def num(v, default):
    try:
        return float(str(v).split()[0].replace("m", ""))
    except (ValueError, IndexError):
        return default


def road_list():
    """Strade OSM; la larghezza viene da OSM, dalle corsie o dalla classe swissTLM3D piu' vicina."""
    tlm = pickle.load(open(CACHE / "tlm.pkl", "rb"))["TLM_STRASSE"]
    lines = [g for g, r in tlm if r["OBJEKTART"] in TLM_WIDTH]
    widths = [TLM_WIDTH[r["OBJEKTART"]] for g, r in tlm if r["OBJEKTART"] in TLM_WIDTH]
    tree = shapely.STRtree(lines)
    out = []
    for p, g in osm.load()[1]:
        h = g.get("highway")
        if h not in WIDTH or g.get("area") == "yes":
            continue
        line = shapely.LineString(p)
        if not line.intersects(BOX):
            continue
        under = g.get("tunnel") == "yes" or num(g.get("layer"), 0) < 0
        w = WIDTH[h]
        if h in CARS:
            k = tree.nearest(line.interpolate(0.5, normalized=True))
            if lines[k].distance(line.interpolate(0.5, normalized=True)) < 4:
                w = widths[k]
            if g.get("oneway") == "yes" and h not in ("primary", "trunk"):
                w = min(w, 4.5)
            if "lanes" in g:
                w = max(w, num(g["lanes"], 1) * 3.1)
        w = num(g.get("width"), w)
        out.append({"p": p, "line": line, "w": w, "kind": h, "name": g.get("name", ""), "oneway": g.get("oneway", ""),
                    "under": under, "surface": g.get("surface", ""), "tags": g})
    return out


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
    d.a = a
    np.save(CACHE / "ground.npy", a)
    return d, lake, n_b


def markings(roads, height):
    """Strisce di mezzeria (bianche) e passaggi pedonali (gialli, come in Svizzera)."""
    quads = []

    def quad(c, u, half_l, half_w, col):
        v = np.array([-u[1], u[0]])
        k = max(1, int(np.ceil(half_l * 2 / 1.0)))
        for i in range(k):
            a0, a1 = -half_l + 2 * half_l * i / k, -half_l + 2 * half_l * (i + 1) / k
            quads.append(([c + u * a0 - v * half_w, c + u * a1 - v * half_w, c + u * a1 + v * half_w, c + u * a0 + v * half_w], col))

    car = [r for r in roads if r["kind"] in CARS and not r["under"]]
    cross = [(p, g) for p, g in osm.load()[0] if g.get("highway") == "crossing" and BOX.contains(shapely.Point(p))
             and g.get("crossing") != "unmarked" and g.get("crossing:markings") != "no"]
    cp = shapely.MultiPoint([p for p, _ in cross]).buffer(5)
    for r in car:
        two = r["oneway"] not in ("yes", "-1") and r["w"] >= 5.5 and r["kind"] in ("primary", "secondary", "tertiary", "residential", "trunk")
        if not two or r["tags"].get("lane_markings") == "no":
            continue
        L = r["line"].length
        s = 4.0
        while s < L - 4:
            a, b = np.array(r["line"].interpolate(s - 1).coords[0]), np.array(r["line"].interpolate(s + 1).coords[0])
            c = (a + b) / 2
            if not cp.contains(shapely.Point(c)):
                quad(c, (b - a) / max(np.hypot(*(b - a)), 1e-6), 1.5, 0.07, 0)
            s += 6
    tree = shapely.STRtree([r["line"] for r in car])
    for p, _ in cross:
        k = tree.nearest(shapely.Point(p))
        r = car[k]
        if r["line"].distance(shapely.Point(p)) > 1.5 or r["kind"] == "service":
            continue
        s = r["line"].project(shapely.Point(p))
        a, b = np.array(r["line"].interpolate(max(0, s - 1)).coords[0]), np.array(r["line"].interpolate(s + 1).coords[0])
        if np.hypot(*(b - a)) < 0.1:
            continue
        u = (b - a) / np.hypot(*(b - a))
        v = np.array([-u[1], u[0]])
        n = int(r["w"] / 1.0)
        for i in range(n):
            quad(np.array(p) + v * (i - (n - 1) / 2) * 1.0, u, 1.6, 0.25, 1)
    pos = np.array([q for q, _ in quads])
    y = height(pos[..., 0], pos[..., 1])
    loc = np.stack([pos[..., 0] - OE, y - OH + 0.025, -(pos[..., 1] - ON)], -1).astype(np.float32)
    col = np.array([c for _, c in quads], np.uint8)
    return loc, col


def main():
    d, lake, n_b = terrain()
    print("ponti ricostruiti:", n_b)
    pts, ways = osm.load()
    roads = road_list()
    foot = np.load(CACHE / "roofz.npy") > 0  # impronte degli edifici

    surf = lambda f: [r["line"].buffer(r["w"] / 2, cap_style="flat" if r["kind"] in CARS else "round") for r in roads if not r["under"] and f(r)]
    poly = lambda f: [osm.polygon(p) for p, g in ways if f(g)]
    carriage = burn(surf(lambda r: r["kind"] in CARS and r["surface"] not in STONE)) > 0
    # raccordi arrotondati agli incroci
    carriage = ndi.binary_closing(np.pad(carriage, 12), ndi.generate_binary_structure(2, 1), iterations=8)[12:-12, 12:-12]
    kerbed = burn(surf(lambda r: r["kind"] in CARS - {"service", "living_street"} and r["surface"] not in STONE)) > 0
    parking = burn(poly(lambda g: g.get("amenity") == "parking" and g.get("parking", "surface") in ("surface", "street_side", "lane"))) > 0
    stone = burn(surf(lambda r: r["surface"] in STONE or (r["kind"] in ("pedestrian", "living_street") and not r["surface"]))
                 + poly(lambda g: g.get("highway") == "pedestrian" and g.get("surface", "sett") in STONE)) > 0
    paved = burn(poly(lambda g: g.get("highway") in ("pedestrian", "footway") or g.get("place") == "square")
                 + surf(lambda r: r["kind"] in ("footway", "cycleway", "steps", "pedestrian"))) > 0
    rail = burn([shapely.LineString(p).buffer(1.6) for p, g in ways
                 if g.get("railway") in ("rail", "funicular") and g.get("tunnel") != "yes" and num(g.get("layer"), 0) >= 0]) > 0
    lawn = burn(poly(lambda g: g.get("landuse") in ("grass", "meadow", "flowerbed", "village_green", "forest", "vineyard", "orchard")
                     or g.get("leisure") == "garden" or g.get("natural") in ("grassland", "scrub", "wood"))) > 0

    b = (AREA["eMin"], AREA["nMin"], AREA["eMax"], AREA["nMax"])
    ortho = np.moveaxis(mosaic("swissimage*", b, R)[:3], 0, -1).astype(np.float32)
    lum = ortho.mean(-1)
    exg = 2 * ortho[..., 1] - ortho[..., 0] - ortho[..., 2]
    chm = np.load(CACHE / "veg.npz")["chm"].repeat(2, 0).repeat(2, 1)
    ig = ndi.gaussian_filter((exg > 14).astype(np.float32), 3) > 0.45
    lakeq = Image.fromarray(lake.astype(np.uint8))
    pad = int((AREA["eMin"] - d.e0) / d.res)
    lakeq = np.asarray(lakeq)[pad:-pad, pad:-pad].repeat(2, 0).repeat(2, 1).astype(bool)

    hard = carriage | parking | stone | paved
    grass = (lawn | ig) & ~hard & ~rail
    near = ndi.distance_transform_edt(~kerbed) * R
    walk = (near > 0) & (near < 2.2) & ~carriage & ~parking & ~stone & ~grass & ~foot & ~lakeq & ~rail
    asphalt = (carriage | parking) & ~stone
    stone &= ~foot
    # le superfici carrabili si "ripuliscono" da auto e ombre: colore mediano locale dell'ortofoto
    clean = (asphalt | stone | walk | paved) & ~foot
    idx = ndi.distance_transform_edt(~(clean & (chm < 2)), return_distances=False, return_indices=True)
    fill = ortho[idx[0], idx[1]]
    small = np.stack([ndi.median_filter(ndi.zoom(fill[..., i], 0.2, order=1), size=13) for i in range(3)], -1)
    med = np.stack([ndi.zoom(ndi.gaussian_filter(small[..., i], 2), 5, order=1) for i in range(3)], -1)[:H, :W]
    g = med.mean(-1, keepdims=True)
    med = g + (med - g) * 0.45
    med *= np.clip(g, 112, 148) / np.maximum(g, 1)
    base = ortho.copy()
    soft = ndi.gaussian_filter(clean.astype(np.float32), 0.8)[..., None]
    tone = np.where(carriage[..., None], 0.80, np.where(stone[..., None], 1.04, np.where(walk[..., None], 1.18, 1.0)))
    base = base * (1 - soft) + med * tone * soft
    # sotto le chiome l'ortofoto mostra le foglie: si sfuma e si schiarisce
    can = ndi.gaussian_filter(((chm > 2.5) & ~clean & ~foot).astype(np.float32), 2)[..., None]
    blur = np.stack([ndi.gaussian_filter(ortho[..., i], 6) for i in range(3)], -1) * 1.12
    base = base * (1 - can) + blur * can
    # l'ortofoto contiene gia' le ombre del giorno del volo: si schiariscono, altrimenti raddoppiano
    L = ndi.gaussian_filter(base.mean(-1), 2)
    gain = np.where(clean | lakeq | foot, 1, np.clip(np.where(grass, 78, 104) / np.maximum(L, 1), 1, 2.4) ** 0.85)
    gain = ndi.gaussian_filter(gain, 1.5)[..., None]
    base = base * gain * (1 + (gain - 1) * np.array([0.06, 0.0, -0.12]))
    # cordolo del marciapiede
    kerb = carriage & (ndi.distance_transform_edt(carriage) * R <= 0.3) & ndi.binary_dilation(walk, iterations=2)
    base[kerb] = 168
    base[rail] = base[rail] * 0.4 + np.array([112, 100, 90]) * 0.6
    base = np.clip(base, 0, 255).astype(np.uint8)
    np.savez_compressed(CACHE / "surf.npz", carriage=carriage, asphalt=asphalt, stone=stone, walk=walk, grass=grass, rail=rail,
                        lake=lakeq, parking=parking, hard=hard)

    hi = np.moveaxis(mosaic("swissimage*", b, 1000 / 8192)[:3], 0, -1)
    hh, hw = hi.shape[:2]
    up = lambda m, o=Image.Resampling.BILINEAR: np.asarray(Image.fromarray(m).resize((hw, hh), o))
    # il pavimento dei portici sta sotto i tetti: solo nella texture del suolo prende la pietra della piazza
    arc = burn([shapely.LineString(CFG["portici"]).buffer(11)]).astype(bool) & foot
    floor = med * 1.04
    k = ndi.gaussian_filter(arc.astype(np.float32), 1)[..., None]
    under = base * (1 - k) + floor * k
    stone |= arc
    gh = up((np.clip(gain[..., 0] - 1, 0, 1.5) / 1.5 * 255).astype(np.uint8)).astype(np.float32)[..., None] / 255 * 1.5 + 1
    hi = np.clip(hi * gh * (1 + (gh - 1) * np.array([0.06, 0.0, -0.12])), 0, 255)
    soft = np.maximum(soft, k)
    keep = up(((1 - np.maximum(soft, can)[..., 0]) * 255).astype(np.uint8)).astype(np.float32)[..., None] / 255
    hi = (hi * keep + up(np.clip(under, 0, 255).astype(np.uint8)) * (1 - keep)).astype(np.uint8)
    mask = np.stack([asphalt | walk | (paved & ~stone), stone, grass], -1).astype(np.uint8) * 255
    mask = np.stack([ndi.gaussian_filter(mask[..., i].astype(np.float32), 1.2) for i in range(3)], -1).astype(np.uint8)

    (OUT / "ground").mkdir(parents=True, exist_ok=True)
    ts = 2048
    for ix, iz, e, n in tiles():
        cx, cy = int(round((e - AREA["eMin"]) * 8.192)), int(round((AREA["nMax"] - n - TILE) * 8.192))
        Image.fromarray(hi[cy:cy + ts, cx:cx + ts]).save(OUT / "ground" / f"{ix}_{iz}.webp", quality=84, method=5)
        mx, my = int((e - AREA["eMin"]) / R), int((AREA["nMax"] - n - TILE) / R)
        Image.fromarray(mask[my:my + 1000, mx:mx + 1000]).save(OUT / "ground" / f"{ix}_{iz}_m.webp", quality=80, method=5)
        # altezze: nodi ogni metro con un bordo di 1 m per le normali; centimetri sopra OH-20
        E, N = np.meshgrid(e + np.arange(-1, TILE + 2), n + TILE - np.arange(-1, TILE + 2))
        z = d(E, N)
        np.round((z - OH + 20) * 100).astype("<u2").tofile(OUT / "ground" / f"{ix}_{iz}.bin")
    Image.fromarray(base).resize((4096, 2731), Image.Resampling.LANCZOS).save(OUT / "overview.webp", quality=84, method=5)
    Image.fromarray(mask).resize((2048, 1366)).save(OUT / "overview_m.webp", quality=80)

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
    loc, col = markings(roads, d)
    loc.reshape(-1).tofile(OUT / "markings.bin")
    col.tofile(OUT / "markings_col.bin")
    print("strade:", len(roads), "segnaletica:", len(col), "moli:", len(parts(deck)))


if __name__ == "__main__":
    main()
