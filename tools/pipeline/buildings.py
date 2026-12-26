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
from common import AREA, CACHE, CFG, OE, OH, ON, OUT, TILE, Grid, dtm, mosaic, tiles, to_local
from glb import write

# tinte viste nelle foto di riferimento di Piazza Grande e del centro
TRAD = [(233, 205, 150), (238, 220, 178), (230, 184, 150), (224, 172, 150), (196, 205, 160), (240, 232, 212), (229, 187, 122),
        (214, 152, 136), (236, 214, 190), (214, 200, 172), (232, 196, 160), (190, 200, 205), (243, 236, 222), (228, 192, 162)]
MODERN = [(224, 218, 206), (206, 198, 184), (232, 224, 208), (190, 182, 170), (220, 204, 180), (202, 200, 196), (228, 212, 186)]
W_TRAD, W_MOD, W_BALC, W_BALCM, W_SHOP, W_DOOR, W_ARCH, W_SLIT, W_ATTIC, W_CLOCK, W_BELFRY = range(11)
STONE_A, PLASTER_A, MODERN_A = 0, 128, 255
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


def planes(rec, footprint):
    """Raggruppa i triangoli dei muri in facciate piane: origine, direzione, normale esterna, poligono (u, z)."""
    groups = defaultdict(list)
    for t in rec["wall"]:
        n = np.cross(t[1] - t[0], t[2] - t[0])
        l = np.linalg.norm(n)
        if l < 1e-4 or abs(n[2] / l) > 0.3:
            continue
        n = n[:2] / np.hypot(*n[:2])
        if n[0] < -1e-6 or (abs(n[0]) <= 1e-6 and n[1] < 0):
            n = -n
        ang = np.arctan2(n[1], n[0])
        off = n @ (t[:, :2].mean(0) - (OE, ON))
        groups[(round(ang * 60), round(off * 5))].append((t, n))
    out = []
    for g in groups.values():
        n = g[0][1]
        d = np.array([-n[1], n[0]])
        o = g[0][0][0, :2]
        o = o - d * ((o - (OE, ON)) @ d)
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
            out.append({"o": o, "d": d, "n": nn, "poly": q})
    return out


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


class Scene:
    def __init__(self):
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
        self.shops = shapely.STRtree([shapely.Point(p) for p, t in pts if "shop" in t or t.get("amenity") in
                                      ("restaurant", "cafe", "bar", "bank", "pharmacy", "fast_food", "ice_cream", "pub")] or [shapely.Point(0, 0)])
        self.roads = shapely.STRtree([shapely.LineString(p) for p, t in ways if t.get("highway") and t.get("tunnel") != "yes"])
        self.castle = next(osm.polygon(p) for p, t in ways if t.get("name") == "Castello Visconteo" and "building" in t).buffer(4)
        self.guide = shapely.LineString(CFG["portici"])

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
            b["style"], col, a = "church", (226, 216, 198), PLASTER_A
        elif h > 14 and fp.area < 60:
            b["style"], col, a = "tower", (150, 142, 130), STONE_A
        elif b["pitch"] < 0.985 and h < 21:
            b["style"], col, a = "trad", TRAD[r.integers(len(TRAD))], PLASTER_A
        else:
            b["style"], col, a = "modern", MODERN[r.integers(len(MODERN))], MODERN_A
        b["col"] = (*np.clip(np.array(col) + r.integers(-7, 8), 0, 255), a)
        return b


def arcades(sc, blds):
    """Sceglie le facciate lungo la guida dei portici e costruisce la striscia percorribile."""
    segs = []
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
            wins[b["tile_id"]].append((*(mid + pl["d"] * off), z1 - 2.0, *pl["n"], 1.5, 2.5, W_BELFRY, 0))
        wins[b["tile_id"]].append((*mid, z1 - 6.0, *pl["n"], 3.0, 3.0, W_CLOCK, 0))


def build_arcades(sc, segs, allp, meshes, wins):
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
        pf = {"o": s["a"], "d": pl["d"], "n": pl["n"]}
        pb = {"o": s["a"] - pl["n"] * 0.55, "d": pl["d"], "n": -pl["n"]}
        emit_wall(mesh, pf, wall, b["col"], b["base"])
        emit_wall(mesh, pb, wall, b["col"], b["base"])
        for p in arcs:
            for q0, q1 in zip(p[:-1], p[1:]):
                e = q1 - q0
                nn = np.array([-e[1], e[0]]) / max(np.hypot(*e), 1e-9)
                N = np.append(pl["d"] * nn[0], nn[1])
                P = [np.append(s["a"] + pl["d"] * q[0] - pl["n"] * k, q[1]) for q, k in ((q0, 0), (q1, 0), (q1, .55), (q0, .55))]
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
                wins[b["tile_id"]].append((*pc, gz + 1.45, *n, 2.5, 2.6, W_SHOP, int(b["rng"].integers(256))))


def facades(sc, b, wins):
    r, st = b["rng"], b["style"]
    if b["kind"] in ("Flugdach", "Offenes Gebaeude", "Mauer gross", "Treibhaus", "Im Bau") or b["fp"].area < 28 or b["top"] - b["base"] < 3.2:
        return
    out = wins[b["tile_id"]]
    shutter = int(r.integers(0, 6))
    seed = lambda: int(r.integers(0, 32)) * 8 + shutter
    door = (1e9, None)
    has_shop = len(sc.shops.query(b["fp"].buffer(6), predicate="intersects")) > 0
    fh = {"trad": 3.05, "modern": 2.95}.get(st, 3.2)
    gf = 3.5 if has_shop else 3.1
    balcony = r.random() < (0.45 if st == "trad" else 0.6)
    for pl in b["planes"]:
        poly = pl["poly"]
        if poly.is_empty or "color" in pl:
            continue
        u0, z0, u1, z1 = poly.bounds
        L = u1 - u0
        if L < 1.8 or z1 - b["base"] < 2.4:
            continue
        step = {"trad": 2.7, "modern": 3.3, "church": 5.5, "castle": 5.0, "tower": 3.0}[st]
        n = max(1, int((L - 0.5) // step)) if L > 2 else 0
        if not n:
            continue
        us = u0 + (np.arange(n) + 0.5) * L / n
        plan = pl["o"] + us[:, None] * pl["d"]
        gz = sc.ground(plan[:, 0] + pl["n"][0] * .6, plan[:, 1] + pl["n"][1] * .6)
        cand = []
        carved = pl.get("carved")
        g0 = carved if carved else b["base"] + gf
        if st in ("trad", "modern"):
            nf = int((z1 - g0) // fh) + 1
            for f in range(-1, nf):
                for i in range(n):
                    if f < 0:
                        if carved:
                            continue
                        zc = b["base"] + 1.55
                    else:
                        zc = g0 + f * fh + 1.5
                    t, w, h = (W_TRAD, 1.0, 1.6) if st == "trad" else (W_MOD, min(2.0, L / n - 0.7), 1.45)
                    if f < 0:
                        if has_shop:
                            t, w, h, zc = W_SHOP, min(2.3, L / n - 0.35), 2.5, gz[i] + 1.4
                        elif st == "trad":
                            h = 1.4
                    elif balcony and L > 6 and (i % 3 == 1 if st == "trad" else i % 2 == 0):
                        t, h, zc = (W_BALC if st == "trad" else W_BALCM), 2.2, zc - 0.3
                    cand.append((i, zc, t, w, h))
            if st == "trad":
                # finestrelle del sottotetto dove non ci sta una finestra intera
                for i in range(n):
                    cand.append((i, z1 - 0.75, W_ATTIC, 0.7, 0.6))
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
        extra = np.array([0.45 if c[2] in (W_TRAD, W_BALC) else 0 for c in cand])
        ok = shapely.contains(poly, shapely.box(us[ii] - w / 2 - m - extra, zc - h / 2 + 0.05, us[ii] + w / 2 + m + extra, zc + h / 2 + m))
        shop = np.array([c[2] == W_SHOP for c in cand])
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
            used.add((i, z))
            out.append((*plan[i], z, *pl["n"], ww, hh, t, seed()))
        # porta d'ingresso sul fronte strada
        if st in ("trad", "modern", "church") and L > 3 and not carved:
            c = plan[n // 2]
            q = shapely.Point(c + pl["n"])
            dist = sc.roads.geometries[sc.roads.nearest(q)].distance(q)
            z, k = sc.raster(*(c + pl["n"] * 1.0))
            if dist < door[0] and not (k >= 0 and k != b["k"]) and poly.contains(shapely.box(us[n // 2] - .6, gz[n // 2] + .1, us[n // 2] + .6, gz[n // 2] + 2.4)):
                door = (dist, (*c, gz[n // 2] + 1.15, *pl["n"], 1.15 if st != "church" else 2.0, 2.3 if st != "church" else 3.0, W_DOOR, seed()))
    if door[1]:
        d = np.array(door[1][:3])
        out[:] = [w for w in out if w[7] == W_DOOR or np.hypot(w[0] - d[0], w[1] - d[1]) > 1.3 + (0.6 if w[7] == W_SHOP else 0) or abs(w[2] - d[2]) > 1.9 or (w[3], w[4]) != tuple(door[1][3:5])]
        out.append(door[1])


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
        b["planes"] = planes(b["rec"], b["fp"])
        blds.append(b)
    pickle.dump(outside, open(CACHE / "ring.pkl", "wb"))
    walls, roofs, wins = ({t: v() for t in ids} for v in (Mesh, Mesh, list))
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
        facades(sc, b, wins)
        roof = np.array(b["rec"]["roof"])
        if len(roof):
            n = np.cross(roof[:, 1] - roof[:, 0], roof[:, 2] - roof[:, 0])
            l = np.linalg.norm(n, axis=1)
            roof, n = roof[l > 1e-6], (n / np.maximum(l, 1e-9)[:, None])[l > 1e-6]
            # un vertice per (posizione, normale): meno dati, stesse facce piane
            key = np.round(np.column_stack([roof.reshape(-1, 3) * 100, np.repeat(n, 3, 0) * 50])).astype(np.int64)
            _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
            c = np.clip(b["rgb"], 0, 255)
            col = (*c.astype(int), 255 if b["tile"] else 0)
            roofs[b["tile_id"]].add(roof.reshape(-1, 3)[first], np.repeat(n, 3, 0)[first], col, np.zeros((len(first), 2)), inv.reshape(-1))
    if segs:
        build_arcades(sc, segs, allp, walls, wins)
    (OUT / "buildings").mkdir(parents=True, exist_ok=True)
    tot = [0, 0, 0]
    for t in ids:
        w, r = walls[t].done(), roofs[t].done()
        write(OUT / "buildings" / f"{t[0]}_{t[1]}.glb", {"walls": w, "roofs": r})
        rec = np.zeros(len(wins[t]), dtype=[("p", "<f4", 3), ("n", "<f4", 2), ("s", "<f4", 2), ("t", "u1"), ("c", "u1"), ("x", "<u2")])
        for i, x in enumerate(wins[t]):
            rec[i] = ((x[0] - OE, x[2] - OH, -(x[1] - ON)), (x[3], -x[4]), (x[5], x[6]), x[7], x[8], 0)
        rec.tofile(OUT / "buildings" / f"{t[0]}_{t[1]}.win")
        tot[0] += len(w["idx"]) // 3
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
