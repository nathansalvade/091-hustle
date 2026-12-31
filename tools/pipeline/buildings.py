"""Edifici: tetti e muri da swissBUILDINGS3D, facciate procedurali, portici di Piazza Grande.

Fedeli ai dati: volumi, tetti, colore dei tetti (ortofoto), quota.
Approssimati: colore dei muri, posizione e tipo di finestre, porte, vetrine e arcate.
"""
import hashlib
import json
import pickle
from collections import defaultdict

import mapbox_earcut as earcut
import numpy as np
import shapely

import osm
from common import AREA, BLOCK, CACHE, CFG, OE, OH, ON, OUT, TILE, Grid, dtm, mosaic, tiles, to_local
from glb import write

# tinte viste nelle foto di riferimento di Piazza Grande e del centro
TRAD = [(233, 205, 150), (238, 220, 178), (230, 184, 150), (224, 172, 150), (196, 205, 160), (240, 232, 212), (229, 187, 122),
        (214, 152, 136), (236, 214, 190), (214, 200, 172), (232, 196, 160), (190, 200, 205), (243, 236, 222), (228, 192, 162)]
MODERN = [(224, 218, 206), (206, 198, 184), (232, 224, 208), (190, 182, 170), (220, 204, 180), (202, 200, 196), (228, 212, 186), (236, 233, 226),
          (214, 190, 158), (206, 176, 150), (186, 192, 186), (216, 208, 176), (172, 168, 162), (226, 200, 170)]
W_TRAD, W_MOD, W_BALC, W_BALCM, W_SHOP, W_DOOR, W_ARCH, W_SLIT, W_ATTIC, W_CLOCK, W_BELFRY, W_LOGGIA, W_GARAGE, W_HALL, W_PLAIN, W_SIGN = range(16)
STONE_A, PLASTER_A, TRIM_A, MODERN_A = 0, 128, 150, 255  # TRIM: cornici e fasce, senza zoccolo ne' macchie
# insegne: stesso ordine di SHOPS in src/world/names.ts
SIGNS = {"clothes": 0, "fashion_accessories": 0, "fashion": 0, "hairdresser": 1, "jewelry": 2, "kiosk": 3, "newsagent": 3, "convenience": 4, "supermarket": 4, "variety_store": 4,
         "sports": 5, "interior_decoration": 6, "furniture": 6, "houseware": 6, "kitchen": 6, "shoes": 7, "books": 8, "mobile_phone": 9, "telecommunication": 9, "computer": 9, "electronics": 9,
         "bicycle": 10, "art": 11, "antiques": 11, "optician": 12, "bakery": 13, "pastry": 13, "bakery;pastry": 13, "chocolate": 13, "cosmetics": 14, "perfumery": 14, "travel_agency": 15,
         "florist": 16, "restaurant": 17, "cafe": 18, "bar": 19, "pub": 19, "bank": 20, "pharmacy": 21, "fast_food": 22, "ice_cream": 23}
SIGN_ANY = 24  # da qui in poi negozi generici
STONE_RGB = (150, 142, 128)
POST = 0.7
# facciate di Piazza Grande: tinte lette dalle foto libere, assegnate in sequenza (l'ordine e' approssimato)
PIAZZA = [(226, 176, 128), (214, 148, 134), (225, 214, 190), (194, 204, 160), (232, 178, 156), (238, 216, 160), (222, 162, 132), (238, 226, 200),
          (168, 188, 200), (228, 190, 150)]


def rng_of(key):
    return np.random.default_rng(int(hashlib.md5(str(key).encode()).hexdigest()[:8], 16))


class Mesh:
    def __init__(self):
        self.p, self.n, self.c, self.u, self.i, self.k = [], [], [], [], [], 0

    def add(self, pos, normal, color, uv, idx):
        n = len(pos)
        self.p.append(np.asarray(pos, float))
        self.n.append(np.broadcast_to(np.asarray(normal, float), (n, 3)))
        self.c.append(np.broadcast_to(np.asarray(color), (n, 4)))
        self.u.append(np.asarray(uv, float))
        self.i.append(np.asarray(idx).reshape(-1) + self.k)
        self.k += n

    def done(self):
        if not self.p:
            return {"idx": []}
        nl = np.concatenate(self.n)
        nl = np.stack([nl[:, 0], nl[:, 2], -nl[:, 1]], -1)
        return {"pos": to_local(np.concatenate(self.p)), "normal": nl, "color": np.concatenate(self.c),
                "uv": np.concatenate(self.u), "idx": np.concatenate(self.i)}


def tri2d(poly):
    """Triangola un poligono shapely (con fori)."""
    v, i, k = [], [], 0
    for q in getattr(poly, "geoms", [poly]):
        if q.geom_type != "Polygon" or q.area < 1e-3:
            continue
        rings = [np.asarray(r.coords)[:-1, :2] for r in (q.exterior, *q.interiors)]
        pts = np.concatenate(rings).astype(np.float64)
        t = earcut.triangulate_float64(pts, np.cumsum([len(r) for r in rings]).astype(np.uint32)).reshape(-1, 3)
        v.append(pts)
        i.append(t + k)
        k += len(pts)
    return (np.concatenate(v), np.concatenate(i)) if v else (np.zeros((0, 2)), np.zeros((0, 3), int))


def ccw(pts, idx):
    a, b, c = pts[idx[:, 0]], pts[idx[:, 1]], pts[idx[:, 2]]
    s = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    out = idx.copy()
    out[s < 0] = out[s < 0][:, ::-1]
    return out


def planes(rec, footprint, tops):
    """Raggruppa i triangoli dei muri in facciate piane: origine, direzione, normale esterna, poligono (u, z)."""
    groups = defaultdict(list)
    ref = np.round(rec["wall"][0][0, :2]) if BLOCK and rec["wall"] else (OE, ON)  # lontano dall'origine le coordinate di facciata sarebbero troppo grandi
    for t in rec["wall"]:
        n = np.cross(t[1] - t[0], t[2] - t[0])
        l = np.linalg.norm(n)
        if l < 1e-4 or abs(n[2] / l) > 0.3:
            continue
        n = n[:2] / np.hypot(*n[:2])
        if n[0] < -1e-6 or (abs(n[0]) <= 1e-6 and n[1] < 0):
            n = -n
        ang = np.arctan2(n[1], n[0])
        off = n @ (t[:, :2].mean(0) - ref)
        groups[(round(ang * 60), round(off * 5))].append((t, n))
    out = []
    for g in groups.values():
        n = g[0][1]
        d = np.array([-n[1], n[0]])
        o = g[0][0][0, :2]
        o = o - d * ((o - ref) @ d)
        polys = []
        for t, _ in g:
            q = shapely.Polygon(np.stack([(t[:, :2] - o) @ d, t[:, 2]], -1))
            if q.area > 1e-3:
                polys.append(q.buffer(0.01, join_style="mitre"))
        if not polys:
            continue
        u = shapely.union_all(polys).simplify(0.02)
        for q in getattr(u, "geoms", [u]):
            c = q.representative_point()
            p = o + d * c.x
            inside = footprint.contains(shapely.Point(p - n * 0.3)), footprint.contains(shapely.Point(p + n * 0.3))
            nn = -n if inside[1] and not inside[0] else n
            if inside[0] == inside[1]:
                # muro arretrato sopra un corpo piu' basso, o fra due parti della stessa casa: fuori e' il lato col tetto piu' basso
                us = np.linspace(q.bounds[0], q.bounds[2], 7)[1:-1]
                e = o + us[:, None] * d
                back, front = (np.nanmedian(tops(*(e + n * k).T)[0]) for k in (-0.8, 0.8))
                nn = -n if front > back + 0.3 else n
            out.append({"o": o, "d": d, "n": nn, "poly": q})
    return out


def band(mesh, pl, u0, u1, z0, z1, depth, color, back=0.0):
    """Fascia sporgente lungo la facciata: marcapiano, cornicione, zoccolo. Solo le facce che si vedono."""
    n = np.append(pl["n"], 0)
    P = lambda u, z, k: np.append(pl["o"] + pl["d"] * u, z) + n * k
    for q, N in (((P(u0, z0, depth), P(u1, z0, depth), P(u1, z1, depth), P(u0, z1, depth)), n), ((P(u0, z1, back), P(u1, z1, back), P(u1, z1, depth), P(u0, z1, depth)), (0, 0, 1)),
                 ((P(u0, z0, back), P(u1, z0, back), P(u1, z0, depth), P(u0, z0, depth)), (0, 0, -1)),
                 ((P(u0, z0, back), P(u0, z0, depth), P(u0, z1, depth), P(u0, z1, back)), np.append(-pl["d"], 0)), ((P(u1, z0, back), P(u1, z0, depth), P(u1, z1, depth), P(u1, z1, back)), np.append(pl["d"], 0))):
        idx = [0, 1, 2, 0, 2, 3]
        if np.cross(q[1] - q[0], q[2] - q[0]) @ np.asarray(N, float) < 0:
            idx = idx[::-1]
        mesh.add(q, N, color, [(u0, 3), (u1, 3), (u1, 3 + z1 - z0), (u0, 3 + z1 - z0)], idx)


def block(mesh, c, half, z0, z1, d, color, lid=0.0):
    """Parallelepipedo in piedi (comignolo, vano tecnico), con un cappello sporgente se `lid`."""
    d = np.asarray(d, float)
    n = np.array([-d[1], d[0]])
    for N, D, a, b in ((n, d, half[0], half[1]), (-n, d, half[0], half[1]), (d, n, half[1], half[0]), (-d, n, half[1], half[0])):
        q = [np.append(c + N * b + D * k * a, z) for k, z in ((-1, z0), (1, z0), (1, z1), (-1, z1))]
        idx = [0, 1, 2, 0, 2, 3]
        if np.cross(q[1] - q[0], q[2] - q[0]) @ np.append(N, 0) < 0:
            idx = idx[::-1]
        mesh.add(q, (*N, 0), color, [(-a, 3), (a, 3), (a, 3 + z1 - z0), (-a, 3 + z1 - z0)], idx)
    top = [np.append(c + d * i * half[0] + n * j * half[1], z1) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    mesh.add(top, (0, 0, 1), color, [(0, 3)] * 4, [0, 1, 2, 0, 2, 3])
    if lid:
        block(mesh, c, (half[0] + lid, half[1] + lid), z1 + 0.12, z1 + 0.2, d, (120, 92, 76, TRIM_A))


def emit_wall(mesh, pl, poly, color, base):
    # 1,5 cm di sovrapposizione: chiude le fessure fra pareti con vertici non coincidenti
    v, i = tri2d(poly.buffer(0.015, join_style="mitre"))
    if not len(i):
        return
    pos = np.column_stack([pl["o"] + v[:, :1] * pl["d"], v[:, 1]])
    i = ccw(v, i)
    # d x z = direzione (d.y, -d.x): se la normale e' opposta si inverte il verso
    if pl["d"][1] * pl["n"][0] - pl["d"][0] * pl["n"][1] < 0:
        i = i[:, ::-1]
    mesh.add(pos, (*pl["n"], 0), color, np.column_stack([v[:, 0], v[:, 1] - base]), i)


# case di sasso della valle: toni di gneiss, qualcuna intonacata a calce
RUSTIC = [(150, 146, 138), (138, 134, 128), (162, 154, 142), (146, 138, 126), (156, 152, 146)]
LIME = [(236, 232, 222), (228, 220, 204), (240, 236, 228), (222, 212, 194)]
VALLEY = 1116600  # da qui a nord si costruiva in sasso


def look(b, r):
    """Carattere della facciata: ogni casa ha proporzioni, infissi, cornici e balconi suoi."""
    p = lambda k: r.random() < k
    if b["style"] == "rustico":
        return {"kind": "casa", "step": r.uniform(2.5, 3.7), "w": r.uniform(0.6, 0.85), "h": r.uniform(0.75, 1.1), "fh": r.uniform(2.3, 2.6), "frame": int(r.choice([2, 2, 0])), "trim": int(r.choice([0, 0, 1])),
                "blind": 0, "band": False, "plinth": False, "shutters": p(0.12), "balcony": p(0.22), "every": int(r.integers(2, 4)), "crown": False, "small": 0, "quoin": False, "tone": int(r.integers(4))}
    if b["style"] == "modern":
        kind = r.choice(["griglia", "francese", "loggia", "nastro", "uffici"], p=[0.30, 0.20, 0.27, 0.13, 0.10])
        return {"kind": kind, "step": {"griglia": r.uniform(3.0, 3.7), "francese": r.uniform(2.6, 3.1), "loggia": r.uniform(3.2, 3.8), "nastro": r.uniform(3.2, 3.9), "uffici": r.uniform(2.5, 3.0)}[kind],
                "w": r.uniform(1.5, 2.1), "h": r.uniform(1.35, 1.6), "fh": r.uniform(2.85, 3.05), "frame": int(r.choice([0, 1, 3, 4])), "trim": 0, "blind": int(r.choice([1, 1, 1, 2])),
                "band": p(0.3), "plinth": p(0.45), "small": int(r.integers(2, 5)) if kind in ("griglia", "francese") and p(0.6) else 0, "crown": p(0.7), "tone": int(r.integers(4))}
    return {"kind": "casa", "step": r.uniform(2.45, 3.15), "w": r.uniform(0.95, 1.15), "h": r.uniform(1.5, 1.8), "fh": r.uniform(2.95, 3.25), "frame": int(r.choice([0, 0, 2, 0])), "trim": int(r.choice([0, 1, 1, 2])),
            "blind": 0, "band": p(0.6), "plinth": p(0.55), "shutters": p(0.86), "balcony": p(0.5), "every": int(r.integers(2, 5)), "crown": p(0.8), "small": 0, "quoin": p(0.22), "tone": int(r.integers(4))}


class Scene:
    def __init__(self):
        self.hung = []
        self.recs = pickle.load(open(CACHE / "buildings.pkl", "rb"))
        g = np.load(CACHE / "ground.npy")
        d = dtm()
        self.ground = Grid(g, d.e0, d.n1, d.res)
        self.zmax, self.ids = np.load(CACHE / "roofz.npy"), np.load(CACHE / "roofid.npy")
        b = (AREA["eMin"] - 130, AREA["nMin"] - 130, AREA["eMax"] + 130, AREA["nMax"] + 130)
        b = tuple(int(x) for x in b)
        # oltre il bordo si usano comunque i tasselli km disponibili
        o = np.moveaxis(mosaic("swissimage*", b, 0.5)[:3], 0, -1).astype(np.float32)
        self.ortho = [Grid(o[..., k], b[0], b[3], 0.5) for k in range(3)]
        pts, ways = osm.load()
        eat = ("restaurant", "cafe", "bar", "bank", "pharmacy", "fast_food", "ice_cream", "pub")
        near = [(shapely.Point(p), t.get("shop") or t["amenity"]) for p, t in pts if "shop" in t or t.get("amenity") in eat]
        near += [(shapely.Point(np.mean(p, 0)), t.get("shop") or t["amenity"]) for p, t in ways if "shop" in t or t.get("amenity") in eat]
        near.append((shapely.Point(0, 0), None))  # nei blocchi di montagna puo' non esserci nessun negozio
        self.shops, self.trade = shapely.STRtree([p for p, _ in near]), [SIGNS.get(k) for _, k in near]
        self.roads = shapely.STRtree([shapely.LineString(p) for p, t in ways if t.get("highway") and t.get("tunnel") != "yes"] or [shapely.LineString([(0, 0), (1, 0)])])
        self.castle = shapely.Polygon() if BLOCK else next(osm.polygon(p) for p, t in ways if t.get("name") == "Castello Visconteo" and "building" in t).buffer(4)
        self.guide = None if BLOCK else shapely.LineString(CFG["portici"])

    def sign(self, p, r, reach=14):
        """Insegna del negozio OSM piu' vicino, altrimenti una generica."""
        k = self.shops.nearest(shapely.Point(p))
        t = self.trade[k] if self.shops.geometries[k].distance(shapely.Point(p)) < reach else None
        return int(t if t is not None else SIGN_ANY + r.integers(8))

    def hang(self, p, r, apart=28):
        """Insegna da appendere in `p`: mai due uguali nei dintorni. Finite le possibilita', la vetrina resta senza."""
        near = {s for q, s in self.hung if abs(q[0] - p[0]) < apart and abs(q[1] - p[1]) < apart}
        free = [self.sign(p, r)] + [int(k) for k in SIGN_ANY + r.permutation(8)] + [int(k) for k in r.permutation(SIGN_ANY)]
        name = next((k for k in free if k not in near), None)
        if name is not None:
            self.hung.append((p, name))
        return name

    def raster(self, e, n):
        c = ((np.asarray(e) - AREA["eMin"]) * 4).astype(int)
        r = ((AREA["nMax"] - np.asarray(n)) * 4).astype(int)
        ok = (c >= 0) & (r >= 0) & (c < self.ids.shape[1]) & (r < self.ids.shape[0])
        c, r = np.where(ok, c, 0), np.where(ok, r, 0)
        return np.where(ok, self.zmax[r, c], 0), np.where(ok, self.ids[r, c], -1)

    def analyse(self, k):
        rec = self.recs[k]
        flats = [shapely.Polygon(t[:, :2]) for t in (rec["ground"] or rec["roof"])]
        fp = shapely.union_all([f.buffer(0.02) for f in flats if f.area > 1e-3])
        roof = np.array(rec["roof"]) if rec["roof"] else np.zeros((0, 3, 3))
        b = {"k": k, "rec": rec, "fp": fp, "kind": rec["attr"].get("OBJEKTART"), "rng": rng_of(rec["id"])}
        if len(roof):
            n = np.cross(roof[:, 1] - roof[:, 0], roof[:, 2] - roof[:, 0])
            ar = np.linalg.norm(n, axis=1) / 2
            b["pitch"] = float((np.abs(n[:, 2]) / 2 / np.maximum(ar, 1e-9) * ar).sum() / max(ar.sum(), 1e-9))
            c = roof.mean(1)
            rgb = np.stack([o(c[:, 0], c[:, 1]) for o in self.ortho], -1)
            b["rgb"] = np.average(rgb, 0, ar + 1e-6)
            b["top"] = roof[..., 2].max()
        else:
            b["pitch"], b["rgb"], b["top"] = 1.0, np.array([150.0, 150, 150]), max(t[:, 2].max() for t in rec["wall"])
        c = np.concatenate([np.asarray(q.exterior.coords)[:, :2] for q in getattr(fp, "geoms", [fp]) if q.geom_type == "Polygon"])
        b["c"] = c.mean(0)
        b["base"] = float(self.ground(c[:, 0], c[:, 1]).min())
        red = b["rgb"][0] / max(b["rgb"][2], 1)
        b["tile"] = b["pitch"] < 0.985 and red > 1.12
        h = b["top"] - b["base"]
        r = b["rng"]
        if self.castle.contains(fp.centroid) or b["kind"] == "Mauer gross":
            b["style"], col, a = "castle", (150, 140, 126), STONE_A
        elif b["kind"] in ("Sakrales Gebaeude", "Kapelle"):
            b["style"], col, a = "church", (240, 237, 229) if BLOCK else (226, 216, 198), PLASTER_A
        elif BLOCK and h > 14 and fp.area < 60:
            b["style"], col, a = "tower", (236, 232, 222), PLASTER_A  # i campanili della valle sono intonacati
        elif BLOCK and b["c"][1] > VALLEY and b["pitch"] < 0.985 and h < 11 and (not b["tile"] or fp.area < 70) and fp.area < 190:
            b["style"] = "rustico"
            col, a = (LIME[r.integers(len(LIME))], PLASTER_A) if r.random() < (0.12 if fp.area < 60 else 0.3) else (RUSTIC[r.integers(len(RUSTIC))], STONE_A)
        elif h > 14 and fp.area < 60:
            b["style"], col, a = "tower", (150, 142, 130), STONE_A
        elif b["pitch"] < 0.985 and h < 21:
            b["style"], col, a = "trad", TRAD[r.integers(len(TRAD))], PLASTER_A
        else:
            b["style"], col, a = "modern", MODERN[r.integers(len(MODERN))], MODERN_A
        b["col"] = (*np.clip(np.array(col) + r.integers(-7, 8), 0, 255), a)
        b["look"] = look(b, r)
        return b


def arcades(sc, blds):
    """Sceglie le facciate lungo la guida dei portici e costruisce la striscia percorribile."""
    segs = []
    if sc.guide is None:
        return [], None
    for b in blds:
        if b["fp"].distance(sc.guide) > 9 or b["style"] not in ("trad", "modern") or b["fp"].area < 40:
            continue
        for pl in b["planes"]:
            u0, z0, u1, z1 = pl["poly"].bounds
            if np.hypot(*(pl["o"] + pl["d"] * (u0 + u1) / 2 - CFG["torreCivica"])) < 5 or z1 < b["base"] + 6 or u1 - u0 < 2.5:
                continue
            mid = pl["o"] + pl["d"] * (u0 + u1) / 2
            s = sc.guide.project(shapely.Point(mid))
            t = np.array(sc.guide.interpolate(s + 1).coords[0]) - np.array(sc.guide.interpolate(max(s - 1, 0)).coords[0])
            t /= np.hypot(*t)
            out = np.array([t[1], -t[0]])  # a destra del verso di marcia: la piazza
            if sc.guide.distance(shapely.Point(mid)) > 9 or pl["n"] @ out < 0.8:
                continue
            q = mid + pl["n"] * 1.2
            z, k = sc.raster(q[0], q[1])
            if k >= 0 and k != b["k"] and z > b["base"] + 4:
                continue
            a, c = pl["o"] + pl["d"] * u0, pl["o"] + pl["d"] * u1
            top = float(sc.ground(*(mid + pl["n"]))) + 3.9
            strip = shapely.Polygon([a + pl["n"] * 0.08, c + pl["n"] * 0.08, c - pl["n"] * 3.5, a - pl["n"] * 3.5])
            segs.append({"b": b, "pl": pl, "a": a, "c": c, "top": top, "strip": strip, "L": u1 - u0, "u0": u0})
    if not segs:
        return [], None
    order = []
    for s in sorted(segs, key=lambda s: sc.guide.project(shapely.Point((s["a"] + s["c"]) / 2))):
        if not any(s["b"] is o for o in order):
            order.append(s["b"])
    for i, b in enumerate(order):
        b["style"], b["col"] = "trad", (*PIAZZA[i % len(PIAZZA)], PLASTER_A)
        b["look"] = look(b, b["rng"])
    allp = shapely.union_all([s["strip"] for s in segs]).buffer(0.7, join_style="mitre").buffer(-0.7, join_style="mitre")
    return segs, allp


def carve(pl, poly, segs, allp):
    a = pl["o"] + pl["d"] * -400
    line = shapely.LineString([pl["o"] + pl["d"] * -800, pl["o"] + pl["d"] * 800])
    u0, _, u1, _ = poly.bounds
    cut = line.intersection(allp)
    for g in getattr(cut, "geoms", [cut]):
        if g.is_empty or g.geom_type != "LineString":
            continue
        us = [(np.array(p) - pl["o"]) @ pl["d"] for p in g.coords]
        if max(us) < u0 or min(us) > u1:
            continue
        near = min(segs, key=lambda s: s["strip"].distance(g))
        poly = poly.difference(shapely.box(min(us) - 0.02, -10, max(us) + 0.02, near["top"]))
    return poly


def civic_tower(b, wins):
    """Torre civica: volume dai dati; pietra, orologi e cella campanaria dalle foto."""
    t = np.array(CFG["torreCivica"])
    for pl in list(b["planes"]):
        u0, _, u1, z1 = pl["poly"].bounds
        c = (t - pl["o"]) @ pl["d"]
        gap = abs((t - pl["o"]) @ pl["n"])
        if gap > 4.5 or z1 < b["base"] + 25 or not u0 - 1 < c < u1 + 1:
            continue
        # se la parete e' allineata al palazzo, solo la parte che emerge dal tetto e' torre
        part = pl["poly"].intersection(shapely.box(c - 3.7, b["base"] + (16.5 if u1 - u0 > 8 else -20), c + 3.7, 999))
        if part.is_empty or part.area < 10:
            continue
        pl["poly"] = pl["poly"].difference(part)
        a0, _, a1, _ = part.bounds
        b["planes"].append({**pl, "poly": part, "color": (150, 142, 128, STONE_A)})
        mid = pl["o"] + pl["d"] * (a0 + a1) / 2
        for off in (-1.15, 1.15):
            wins[b["tile_id"]].append((*(mid + pl["d"] * off), z1 - 2.0, *pl["n"], 1.5, 2.5, W_BELFRY, 0, 0, STONE_RGB))
        wins[b["tile_id"]].append((*mid, z1 - 6.0, *pl["n"], 3.0, 3.0, W_CLOCK, 0, 0, STONE_RGB))


def build_arcades(sc, segs, allp, meshes, trim, wins):
    front = shapely.MultiLineString([[s["a"], s["c"]] for s in segs])
    foot = shapely.union_all([b.buffer(0.05) for b in {id(s["b"]): s["b"]["fp"] for s in segs}.values()])
    for s in segs:
        pl, L, top, b = s["pl"], s["L"], s["top"], s["b"]
        mesh = meshes[b["tile_id"]]
        gz = float(sc.ground(*((s["a"] + s["c"]) / 2 + pl["n"])))
        n = max(1, round(L / 3.3))
        bay = L / n
        w = min(bay - POST, 2.9)
        rise = min(w / 2, 1.0)
        spring = 3.25 - rise
        wall = shapely.box(0, gz - 1.2, L, top)
        arcs = []
        for i in range(n):
            c = (i + 0.5) * bay
            t = np.linspace(0, np.pi, 11)
            pts = [(c + w / 2, gz - 1.0)] + [(c + np.cos(x) * w / 2, gz + spring + np.sin(x) * rise) for x in t] + [(c - w / 2, gz - 1.0)]
            arcs.append(np.array(pts))
        wall = wall.difference(shapely.union_all([shapely.Polygon(p) for p in arcs]))
        # 3 cm avanti rispetto al muro di sopra: le due facce non combattono piu' per la stessa quota
        pf = {"o": s["a"] + pl["n"] * 0.03, "d": pl["d"], "n": pl["n"]}
        pb = {"o": s["a"] - pl["n"] * 0.55, "d": pl["d"], "n": -pl["n"]}
        emit_wall(mesh, pf, wall, b["col"], b["base"])
        emit_wall(mesh, pb, wall, b["col"], b["base"])
        band(trim[b["tile_id"]], pf, 0, L, top - 0.16, top + 0.03, 0.09, (*shade(b["col"], 1.1), TRIM_A), -0.05)
        for p in arcs:
            for q0, q1 in zip(p[:-1], p[1:]):
                e = q1 - q0
                nn = np.array([-e[1], e[0]]) / max(np.hypot(*e), 1e-9)
                N = np.append(pl["d"] * nn[0], nn[1])
                P = [np.append(s["a"] + pl["d"] * q[0] - pl["n"] * k, q[1]) for q, k in ((q0, -.03), (q1, -.03), (q1, .55), (q0, .55))]
                idx = [0, 1, 2, 0, 2, 3]
                if np.cross(P[1] - P[0], P[2] - P[0]) @ N < 0:
                    idx = idx[::-1]
                mesh.add(P, N, b["col"], [(q0[0], 2), (q1[0], 2), (q1[0], 2.5), (q0[0], 2.5)], idx)
    for q in getattr(allp, "geoms", [allp]):
        near = min(segs, key=lambda s: s["strip"].distance(q.centroid))
        # soffitto per segmento, cosi' segue la quota di ogni casa
        for s in segs:
            if not s["strip"].intersects(q):
                continue
            v, i = tri2d(s["strip"])
            z = np.full(len(v), s["top"])
            meshes[s["b"]["tile_id"]].add(np.column_stack([v, z]), (0, 0, -1), (225, 215, 198, PLASTER_A), v - v[0] + [0, 3],
                                          ccw(v, i)[:, ::-1])
        c = np.asarray(shapely.segmentize(q.exterior, 30).coords)
        for p0, p1 in zip(c[:-1], c[1:]):
            L = np.hypot(*(p1 - p0))
            m = (p0 + p1) / 2
            if L < 0.3 or front.distance(shapely.Point(m)) < 0.4:
                continue
            d = (p1 - p0) / L
            n = np.array([-d[1], d[0]])
            if not q.contains(shapely.Point(m + n * 0.2)):
                n = -n
            if not foot.contains(shapely.Point(m - n * 0.6)):
                continue  # lato aperto su un vicolo
            near = min(segs, key=lambda s: s["strip"].distance(shapely.Point(m)))
            gz, b = float(sc.ground(*m)), near["b"]
            pl = {"o": p0, "d": d, "n": n}
            emit_wall(meshes[b["tile_id"]], pl, shapely.box(0, gz - 1.5, L, near["top"] + 0.3), (232, 222, 204, PLASTER_A), gz)
            k = int(L // 3.1)
            for j in range(k):
                pc = p0 + d * (j + 0.5) * L / k
                sign = sc.hang(pc, b["rng"])
                wins[b["tile_id"]].append((*pc, gz + 1.4, *n, 2.5, 2.5, W_SHOP, int(b["rng"].integers(256)), 3 | 3 << 8, (232, 222, 204)))
                if sign is not None:
                    wins[b["tile_id"]].append((*pc, gz + 2.95, *n, 2.3, 0.42, W_SIGN, int(b["rng"].integers(256)), sign, (232, 222, 204)))


def shade(c, k):
    return tuple(int(x) for x in np.clip(np.array(c[:3], float) * k, 0, 255))


def trims(b, mesh, pl, gf, dress, clear=-1e9):
    """Marcapiano, cornicione e lesene di una facciata. `clear`: quota sotto cui ci sono vetrine e insegne."""
    lk, poly = b["look"], pl["poly"]
    u0, _, u1, z1 = poly.bounds
    if u1 - u0 < 2.2 or z1 - b["base"] < 3.2:
        return
    trad = b["style"] == "trad"
    light = (*shade(b["col"], 1.13), TRIM_A)

    def runs(z):
        q = poly.intersection(shapely.LineString([(u0 - 1, z), (u1 + 1, z)]))
        return [(g.bounds[0], g.bounds[2]) for g in getattr(q, "geoms", [q]) if g.geom_type == "LineString" and g.length > 1.2]

    if lk["band"] and not pl.get("carved") and z1 - b["base"] > gf + 2.6 and b["base"] + gf > clear:
        for a, c in runs(b["base"] + gf + 0.12):
            band(mesh, pl, a - 0.04, c + 0.04, b["base"] + gf + 0.02, b["base"] + gf + 0.22, 0.06, light)
    # cornicione sotto la gronda: solo dove il bordo superiore e' orizzontale
    edges = [e for q in getattr(poly, "geoms", [poly]) if q.geom_type == "Polygon" for e in zip(q.exterior.coords[:-1], q.exterior.coords[1:])]
    for p, q in edges:
        if lk["crown"] and abs(p[1] - q[1]) < 0.06 and min(p[1], q[1]) > b["base"] + 5 and abs(q[0] - p[0]) > 2 and not poly.contains(shapely.Point((p[0] + q[0]) / 2, min(p[1], q[1]) + 0.1)):
            a, e, z = min(p[0], q[0]), max(p[0], q[0]), min(p[1], q[1])
            band(mesh, pl, a - 0.05, e + 0.05, z - (0.34 if trad else 0.22), z - 0.02, 0.16 if trad else 0.07, light if trad else (*shade(b["col"], 0.82), TRIM_A))
            if trad:
                band(mesh, pl, a - 0.03, e + 0.03, z - 0.46, z - 0.34, 0.08, light)
    if trad and lk["quoin"] and dress and z1 - b["base"] > 6:
        # lesene agli spigoli
        for a, e in ((u0, u0 + 0.45), (u1 - 0.45, u1)):
            zt = min(z1 - 0.4, max((k for k in np.arange(b["base"] + 3, z1, 0.5) if poly.contains(shapely.box(a + 0.02, b["base"] + 0.5, e - 0.02, k))), default=0))
            if zt > b["base"] + 4:
                band(mesh, pl, a, e, b["base"] - 0.5, zt, 0.045, light)


def rooftop(sc, b, mesh):
    """Comignoli sui tetti di coppi, vani tecnici sui tetti piani."""
    r, roof = b["rng"], np.array(b["rec"]["roof"])
    if not len(roof) or b["style"] not in ("trad", "modern", "rustico") or b["fp"].area < (32 if b["style"] == "rustico" else 60) or b["top"] - b["base"] < 5:
        return
    n = np.cross(roof[:, 1] - roof[:, 0], roof[:, 2] - roof[:, 0])
    l = np.linalg.norm(n, axis=1)
    big = np.argsort(-l)[:6]
    d = max((pl["d"] for pl in b["planes"]), key=lambda d: 1, default=np.array([1.0, 0]))
    tris = [(shapely.Polygon(t[:, :2]), t, m) for t, m in zip(roof, n) if abs(m[2]) > 1e-6]

    def height(p):
        for q, t, m in tris:
            if q.contains(shapely.Point(p)):
                return t[0, 2] - ((np.asarray(p) - t[0, :2]) @ m[:2]) / m[2]
        return None

    for _ in range(int(r.integers(1, 4)) if b["tile"] else int(r.integers(0, 3))):
        t = roof[r.choice(big)]
        w = r.dirichlet((2.5, 2.5, 2.5))
        c = (w @ t)[:2]
        half = (r.uniform(0.24, 0.42), r.uniform(0.22, 0.3)) if b["tile"] else (r.uniform(0.7, 1.7), r.uniform(0.6, 1.2))
        z = [height(c + d * i * half[0] + np.array([-d[1], d[0]]) * j * half[1]) for i, j in ((0, 0), (1, 1), (1, -1), (-1, 1), (-1, -1))]
        if any(x is None for x in z) or max(z) - min(z) > 1.2:
            continue
        if b["tile"]:
            block(mesh, c, half, min(z) - 0.2, max(z) + r.uniform(0.7, 1.2), d, (*shade((206, 190, 168), r.uniform(0.85, 1.08)), TRIM_A), 0.09)
        elif max(z) - min(z) < 0.05:
            block(mesh, c, half, min(z) - 0.1, max(z) + r.uniform(0.8, 1.5), d, (*shade((178, 180, 180), r.uniform(0.85, 1.1)), TRIM_A))


def facades(sc, b, wins, mesh):
    r, st = b["rng"], b["style"]
    if b["kind"] in ("Flugdach", "Offenes Gebaeude", "Mauer gross", "Treibhaus", "Im Bau") or b["fp"].area < (14 if st == "rustico" else 28) or b["top"] - b["base"] < 3.2:
        return
    st = "trad" if st == "rustico" else st  # stesse aperture, con le misure piccole di `look`
    out, lk, wall = wins[b["tile_id"]], b["look"], b["col"][:3]
    shutter = int(r.integers(0, 6))
    seed = lambda: int(r.integers(0, 32)) * 8 + shutter
    code = lk["frame"] | lk["trim"] << 4 | lk["blind"] << 6
    door = (1e9, None)
    has_shop = len(sc.shops.query(b["fp"].buffer(6), predicate="intersects")) > 0
    fh = lk["fh"] if st in ("trad", "modern") else 3.2
    gf = 3.7 if has_shop else 3.15
    awning = int(r.integers(4))
    named = set()
    for pl in b["planes"]:
        poly = pl["poly"]
        if poly.is_empty or "color" in pl:
            continue
        u0, z0, u1, z1 = poly.bounds
        L = u1 - u0
        if L < 1.8 or z1 - b["base"] < 2.4:
            continue
        step = lk["step"] if st in ("trad", "modern") else {"church": 5.5, "castle": 5.0, "tower": 3.0}[st]
        n = max(1, int((L - 0.5) // step)) if L > 2 else 0
        us = u0 + (np.arange(max(1, n)) + 0.5) * L / max(1, n)
        plan = pl["o"] + us[:, None] * pl["d"]
        gz = sc.ground(plan[:, 0] + pl["n"][0] * .6, plan[:, 1] + pl["n"][1] * .6)
        if st in ("trad", "modern"):
            trims(b, mesh, pl, gf, L > 5, gz.max() + 3.15 if has_shop else -1e9)
        if not n:
            continue
        cand = []
        carved = pl.get("carved")
        g0 = carved if carved else b["base"] + gf
        # la facciata sulla strada si apre di piu' di quelle sui cortili
        mid = shapely.Point(plan[n // 2] + pl["n"])
        front = sc.roads.geometries[sc.roads.nearest(mid)].distance(mid) < 13
        if st in ("trad", "modern"):
            nf = int((z1 - g0) // fh) + 1
            bay = L / n
            for f in range(-1, nf):
                for i in range(n):
                    if f < 0:
                        if carved:
                            continue
                        zc = b["base"] + 1.55
                    else:
                        zc = g0 + f * fh + 1.5
                    if st == "trad":
                        t, w, h = (W_TRAD if lk["shutters"] else W_PLAIN), lk["w"], lk["h"]
                        if f >= 0 and lk["balcony"] and front and L > 6 and i % lk["every"] == 1:
                            t, h, zc = W_BALC, 2.2, zc - 0.3
                        elif f == nf - 1 and f > 1:
                            h = min(h, 1.35)
                    else:
                        t, w, h = W_MOD, min(lk["w"], bay - 0.7), lk["h"]
                        if lk["kind"] == "francese":
                            w, h, zc = min(1.25, bay - 0.7), 2.2, zc - 0.3
                            t = W_BALCM if i % 2 == f % 2 and front else W_MOD
                        elif lk["kind"] == "loggia" and f >= 0 and L > 7 and (front or f % 2 == 0) and 0 < i < n - 1:
                            t, w, h, zc = W_LOGGIA, bay, 2.25, zc - 0.28
                        elif lk["kind"] == "nastro":
                            w = bay - 0.22
                        elif lk["kind"] == "uffici":
                            w, h = bay - 0.3, 2.0
                        elif lk["kind"] == "griglia" and front and L > 9 and i % 4 == 1:
                            t, h, zc = W_BALCM, 2.2, zc - 0.3
                        if lk["small"] and i % (lk["small"] + 1) == lk["small"] and t == W_MOD:
                            t, w, h, zc = W_ATTIC, 0.75, 0.95, zc + 0.3
                    if f < 0:
                        if has_shop and front:
                            t, w, h, zc = W_SHOP, bay - (0.55 if st == "trad" else 0.3), 2.55, gz[i] + 1.38
                        elif st == "trad":
                            t, w, h = (W_TRAD if lk["shutters"] else W_PLAIN), lk["w"], 1.4
                        elif t in (W_BALCM, W_LOGGIA) or lk["kind"] == "francese":
                            t, w, h, zc = W_MOD, min(1.5, bay - 0.7), 1.3, b["base"] + 1.75
                        if st == "modern" and not has_shop and not front and i % 3 == 0 and L > 8:
                            t, w, h, zc = W_GARAGE, min(2.6, bay - 0.3), 2.3, gz[i] + 1.16
                    cand.append((i, zc, t, w, h))
            if st == "trad":
                # finestrelle del sottotetto dove non ci sta una finestra intera
                for i in range(n):
                    cand.append((i, z1 - 0.95, W_ATTIC, 0.7, 0.6))
        elif st == "church":
            hh = z1 - b["base"]
            cand = [(i, b["base"] + hh * 0.62, W_ARCH, 1.1, min(3.2, hh * 0.3)) for i in range(n)]
        elif st == "tower":
            cand = [(i, z1 - 2.6, W_ARCH, 1.0, 2.0) for i in range(n)] + [(i, b["base"] + 7, W_SLIT, .35, 1.0) for i in range(n)]
        else:
            cand = [(i, b["base"] + z, W_SLIT, .5, 1.1) for i in range(n) for z in (3.2, 6.4, 9.6)]
        if not cand:
            continue
        ii = np.array([c[0] for c in cand])
        zc, w, h = (np.array([c[j] for c in cand], float) for j in (1, 3, 4))
        m = 0.12
        extra = np.array([lk["w"] * 0.45 if c[2] in (W_TRAD, W_BALC) else -0.1 if c[2] == W_LOGGIA else 0 for c in cand])
        ok = shapely.contains(poly, shapely.box(us[ii] - w / 2 - m - extra, zc - h / 2 + 0.05, us[ii] + w / 2 + m + extra, zc + h / 2 + m))
        shop = np.array([c[2] in (W_SHOP, W_GARAGE) for c in cand])
        ok &= shop | (zc - h / 2 > gz[ii] + 0.35)
        for dist in (0.45, 1.3):
            q = plan[ii] + pl["n"] * dist
            z, k = sc.raster(q[:, 0], q[:, 1])
            ok &= ~((k >= 0) & (k != b["k"]) & (z > zc - h / 2 - 0.2))
        used = set()
        for j in np.flatnonzero(ok):
            i, z, t, ww, hh = cand[j]
            if t == W_ATTIC and any(abs(z - z2) < 1.5 for i2, z2 in used if i2 == i):
                continue
            if t in (W_BALC, W_BALCM) and z - hh / 2 < gz[i] + 1.8:  # niente balconi a filo del marciapiede
                t, hh, z = (W_TRAD if lk["shutters"] else W_PLAIN) if st == "trad" else W_MOD, 1.45, z + 0.3
            used.add((i, z))
            if t == W_SHOP:
                out.append((*plan[i], z, *pl["n"], ww, hh, t, seed(), awning | int(r.random() < 0.4) << 8, wall))
                name = sc.sign(plan[i], r)
                # un negozio con piu' vetrine ha un'insegna sola
                shop, name = name, None if name in named else sc.hang(plan[i], r)
                named.add(shop)
                if name is not None:
                    named.add(name)
                    q = plan[i] + pl["n"] * 0.02
                    out.append((*q, z + hh / 2 + 0.24, *pl["n"], min(ww, 2.7), 0.44, W_SIGN, seed(), name, wall))
                continue
            out.append((*plan[i], z, *pl["n"], ww, hh, t, seed(), code, wall))
        # porta d'ingresso sul fronte strada
        if st in ("trad", "modern", "church") and L > 3 and not carved:
            c = plan[n // 2]
            q = shapely.Point(c + pl["n"])
            dist = sc.roads.geometries[sc.roads.nearest(q)].distance(q)
            z, k = sc.raster(*(c + pl["n"] * 1.0))
            if dist < door[0] and not (k >= 0 and k != b["k"]) and poly.contains(shapely.box(us[n // 2] - .6, gz[n // 2] + .1, us[n // 2] + .6, gz[n // 2] + 2.4)):
                hall = st == "modern"
                door = (dist, (*c, gz[n // 2] + (1.2 if hall else 1.15), *pl["n"], 1.7 if hall else 1.25 if st != "church" else 2.0, 2.4 if hall else 2.3 if st != "church" else 3.0, W_HALL if hall else W_DOOR, seed(), code, wall))
    if door[1]:
        d = np.array(door[1][:3])
        half = door[1][5] / 2 + 0.25
        out[:] = [w for w in out if w[7] in (W_DOOR, W_HALL) or np.hypot(w[0] - d[0], w[1] - d[1]) > half + w[5] / 2 or abs(w[2] - d[2]) > 1.2 + w[6] / 2 + (0.35 if door[1][7] == W_HALL else 0.1) or (w[3], w[4]) != tuple(door[1][3:5])]
        out.append(door[1])


def settle(blds, wins):
    """Toglie le aperture coperte da un altro muro e quelle che si accavallano (facce doppie nei modelli, piani sfalsati in pendenza)."""
    flat = [(pl["o"] + pl["d"] * pl["poly"].bounds[0], pl["o"] + pl["d"] * pl["poly"].bounds[2], pl) for b in blds for pl in b["planes"] if not pl["poly"].is_empty]
    tree = shapely.STRtree([shapely.LineString([a, c]) for a, c, _ in flat])
    rank = lambda w: 0 if w[7] in (W_DOOR, W_HALL) else 1 if w[7] in (W_SHOP, W_GARAGE) else 3 if w[7] == W_ATTIC else 2
    gone = [0, 0]
    for t, lst in wins.items():
        keep, cells = [], defaultdict(list)
        for w in sorted(lst, key=rank):
            p, n = np.array(w[:2]), np.array(w[3:5])
            if w[7] == W_SIGN or w[7] == W_CLOCK:
                keep.append(w)
                continue
            hidden = False
            for i in tree.query(shapely.Point(p + n * 0.3).buffer(0.32)):
                pl = flat[i][2]
                if abs(pl["n"] @ n) > 0.95:
                    off = (pl["o"] - p) @ n
                    if 0.012 < off < 0.6 and pl["poly"].intersects(shapely.box((p - pl["o"]) @ pl["d"] - w[5] * .3, w[2] - w[6] * .3, (p - pl["o"]) @ pl["d"] + w[5] * .3, w[2] + w[6] * .3)):
                        hidden = True
                        break
            if hidden:
                gone[0] += 1
                continue
            d = np.array([-n[1], n[0]])
            wide = lambda v: v[5] / 2 + (0.45 * v[5] if v[7] in (W_TRAD, W_BALC) else 0)
            cx, cy = int(p[0] // 6), int(p[1] // 6)
            near = [v for a in (-1, 0, 1) for c in (-1, 0, 1) for v in cells[cx + a, cy + c]]
            if any(v[3] * n[0] + v[4] * n[1] > 0.95 and abs((v[0] - p[0]) * n[0] + (v[1] - p[1]) * n[1]) < 0.6
                   and abs((v[0] - p[0]) * d[0] + (v[1] - p[1]) * d[1]) < wide(v) + wide(w) - 0.05 and abs(v[2] - w[2]) < (v[6] + w[6]) / 2 + 0.05 for v in near):
                gone[1] += 1
                continue
            cells[cx, cy].append(w)
            keep.append(w)
        # un'insegna resta solo sopra la sua vetrina
        spots = {(round(w[0], 1), round(w[1], 1)) for w in keep if w[7] == W_SHOP}
        lst[:] = [w for w in keep if w[7] != W_SIGN or any((round(w[0] - w[3] * .02 + a, 1), round(w[1] - w[4] * .02 + c, 1)) in spots for a in (-.05, 0, .05) for c in (-.05, 0, .05))]
    print("aperture tolte: coperte da un muro", gone[0], "accavallate", gone[1])


def main():
    sc = Scene()
    ids = {(ix, iz) for ix, iz, _, _ in tiles()}
    blds, outside = [], []
    for k in range(len(sc.recs)):
        b = sc.analyse(k)
        t = (int((b["c"][0] - OE) // TILE), int((b["c"][1] - ON) // TILE))
        if t not in ids:
            # la fascia attorno all'area va nello sfondo, altrimenti resterebbe un anello senza case
            r = sc.recs[k]
            if len(r["roof"]):
                outside.append((np.array(r["roof"], np.float64), np.array(r["wall"], np.float64).reshape(-1, 3, 3)))
            continue
        b["tile_id"] = t
        b["planes"] = planes(b["rec"], b["fp"], sc.raster)
        blds.append(b)
    pickle.dump(outside, open(CACHE / "ring.pkl", "wb"))
    # le cornici stanno a parte: si vedono ma non fermano nessuno
    walls, roofs, trim, wins = ({t: v() for t in ids} for v in (Mesh, Mesh, Mesh, list))
    segs, allp = arcades(sc, blds)
    seg_of = {id(s["pl"]): s["top"] for s in segs}
    for b in blds:
        near = allp is not None and b["fp"].intersects(allp)
        if b["fp"].buffer(1).contains(shapely.Point(CFG["torreCivica"])):
            civic_tower(b, wins)
        for pl in b["planes"]:
            if near:
                pl["poly"] = carve(pl, pl["poly"], segs, allp)
                if id(pl) in seg_of:
                    pl["carved"] = seg_of[id(pl)]
            if not pl["poly"].is_empty:
                emit_wall(walls[b["tile_id"]], pl, pl["poly"], pl.get("color", b["col"]), b["base"])
        facades(sc, b, wins, trim[b["tile_id"]])
        rooftop(sc, b, trim[b["tile_id"]])
        roof = np.array(b["rec"]["roof"])
        if len(roof):
            n = np.cross(roof[:, 1] - roof[:, 0], roof[:, 2] - roof[:, 0])
            l = np.linalg.norm(n, axis=1)
            roof, n = roof[l > 1e-6], (n / np.maximum(l, 1e-9)[:, None])[l > 1e-6]
            # un vertice per (posizione, normale): meno dati, stesse facce piane
            key = np.round(np.column_stack([roof.reshape(-1, 3) * 100, np.repeat(n, 3, 0) * 50])).astype(np.int64)
            _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
            c = np.clip(b["rgb"], 0, 255)
            # 128: piode, le lastre di gneiss dei tetti di valle
            slab = b["style"] == "rustico" or BLOCK and b["style"] in ("church", "tower") and not b["tile"] and b["c"][1] > VALLEY
            col = (*c.astype(int), 128 if slab else 255 if b["tile"] else 0)
            roofs[b["tile_id"]].add(roof.reshape(-1, 3)[first], np.repeat(n, 3, 0)[first], col, np.zeros((len(first), 2)), inv.reshape(-1))
    settle(blds, wins)
    if segs:
        build_arcades(sc, segs, allp, walls, trim, wins)
    (OUT / "buildings").mkdir(parents=True, exist_ok=True)
    tot = [0, 0, 0]
    for t in ids:
        w, r, c = walls[t].done(), roofs[t].done(), trim[t].done()
        write(OUT / "buildings" / f"{t[0]}_{t[1]}.glb", {"walls": w, "roofs": r, "trims": c})
        rec = np.zeros(len(wins[t]), dtype=[("p", "<f4", 3), ("n", "<f4", 2), ("s", "<f4", 2), ("t", "u1"), ("c", "u1"), ("x", "<u2"), ("w", "u1", 4)])
        for i, x in enumerate(wins[t]):
            rec[i] = ((x[0] - OE, x[2] - OH, -(x[1] - ON)), (x[3], -x[4]), (x[5], x[6]), x[7], x[8], x[9], (*x[10], 255))
        rec.tofile(OUT / "buildings" / f"{t[0]}_{t[1]}.win")
        tot[0] += (len(w["idx"]) + len(c["idx"])) // 3
        tot[1] += len(r["idx"]) // 3
        tot[2] += len(rec)
    from collections import Counter
    print("edifici", len(blds), Counter(b["style"] for b in blds), "triangoli muri/tetti, finestre:", tot, "portici:", len(segs), "campate")
    json.dump([[round(b["c"][0] - OE, 1), round(ON - b["c"][1], 1), b["style"], round(b["top"] - b["base"], 1), round(b["fp"].area)] for b in blds], open(CACHE / "bld.json", "w"))
    fps = [q for b in blds for q in getattr(b["fp"], "geoms", [b["fp"]]) if q.geom_type == "Polygon" and q.area > 12]
    json.dump([[[round(x - OE, 1), round(ON - y, 1)] for x, y in q.simplify(0.4).exterior.coords] for q in fps],
              open(OUT / "footprints.json", "w"), separators=(",", ":"))


if __name__ == "__main__":
    main()
