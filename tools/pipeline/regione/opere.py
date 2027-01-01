"""Opere dell'espansione: ponti, gallerie, diga, Ponte dei Salti, binari, muri, parapetti e massi. Uso: python tools/pipeline/regione/opere.py

Dai dati: tracciato (OpenStreetMap), quote degli impalcati e delle gallerie (swissTLM3D), rilievo (swissALTI3D).
Ricostruiti in modo verosimile perche' nessuna fonte aperta li descrive: sezione di ponti e gallerie, pile, tipo di parapetto,
posizione dei guardrail (dove il terreno scende di oltre un metro e mezzo accanto alla strada).
Scrive in data/raw/opere: una maglia per tassello e gruppo, i fori del terreno, il terreno finale e l'elenco delle gallerie.
"""
import hashlib
import json
import pickle
import sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely
from scipy import ndimage as ndi
from scipy.linalg import solveh_banded
from scipy.spatial import cKDTree

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1])]
from common import OE, OH, ON, RAW, TILE, to_local  # noqa: E402
from diga import diga, salti  # noqa: E402
from maglie import FLAT, PLASTER, STONE, TRIM, Maglia, frame, resample, side  # noqa: E402
from piano import CARS, REG, osm_raw  # noqa: E402
from terreno import BLOCKS, Suolo, folder  # noqa: E402

OUT = RAW / "opere"
VALLEY = 1116600
KIND_W = {"trunk": 8, "trunk_link": 5, "primary": 7, "primary_link": 5, "secondary": 6.5, "secondary_link": 5, "tertiary": 6, "tertiary_link": 5, "residential": 5, "unclassified": 4.5,
          "living_street": 4.5, "service": 3.6, "track": 2.8, "motorway": 8, "motorway_link": 5, "pedestrian": 3, "footway": 1.9, "cycleway": 2.6, "path": 1.4, "steps": 1.8, "rail": 4.6}
TLM_W = {8: 9, 20: 8, 21: 5, 9: 6.6, 10: 5.2, 11: 3.5}
ASPHALT, PAINT = (84, 84, 86, 0), (226, 226, 220, 255)
CONCRETE, STEEL, WOOD = (176, 173, 166, TRIM), (128, 134, 138, 255), (122, 98, 72, TRIM)
GNEISS = (150, 146, 138, STONE)


def ironed(z, ref):
    """Profilo di una strada senza le buche del rilievo: smussa su circa 25 m, e i punti lontani da swissTLM3D contano poco."""
    off = ndi.median_filter(z - ref, 81, mode="nearest")
    guide = ref + off
    w = 1 / (1 + ((z - guide) / 0.35) ** 2) + 0.004
    n, k = len(z), 260.0
    b = np.zeros((3, n))
    b[2] = w + 0.03 + k * np.r_[1, 5, np.full(n - 4, 6), 5, 1]
    b[1, 1:] = k * np.r_[-2, np.full(n - 3, -4), -2]
    b[0, 2:] = k
    return solveh_banded(b, w * z + 0.03 * guide)


def dice(key):
    return np.random.default_rng(int(hashlib.md5(str(key).encode()).hexdigest()[:8], 16))


class Opere:
    def __init__(self):
        self.su = Suolo()
        self.su.stitch()
        self.mesh = defaultdict(lambda: defaultdict(Maglia))
        self.holes = defaultdict(set)
        self.tubes, self.decks, self.boulders = [], [], defaultdict(list)
        self.tlm = pickle.load(open(RAW / "tlm.pkl", "rb"))
        nodes, ways, _ = osm_raw()
        zone = shapely.union_all([shapely.box(OE + ix * TILE, ON + iz * TILE, OE + (ix + 1) * TILE, ON + (iz + 1) * TILE) for ix, iz in self.su.h if (ix, iz) not in self.su.fixed])
        shapely.prepare(zone)
        self.zone = zone
        self.ways = []
        for i, (refs, g) in ways.items():
            h = g.get("highway") or ("rail" if g.get("railway") in ("rail", "narrow_gauge") else None)
            p = [nodes[k][:2] for k in refs if k in nodes]
            if h in KIND_W and len(p) > 1:
                l = shapely.LineString(p)
                if zone.intersects(l):
                    self.ways.append({"id": i, "k": h, "g": g, "p": np.array(p), "l": l})
        self.ends = defaultdict(list)
        for w in self.ways:
            if w["g"].get("bridge", "no") == "no" and w["g"].get("tunnel", "no") == "no":
                for p in (w["p"], w["p"][::-1]):
                    self.ends[tuple(np.round(p[0], 2))].append(p)
        tubes = [w for w in self.ways if w["g"].get("tunnel", "no") not in ("no", "culvert", "building_passage")]
        self.tube_ends = {tuple(np.round(q, 2)) for w in tubes for q in (w["p"][0], w["p"][-1])}
        self.z3 = {}
        for name, layer, codes in (("ponte", "TLM_STRASSE", (200,)), ("ferro", "TLM_EISENBAHN", (200,)), ("tubo", "TLM_STRASSE", (700, 1000, 1100)), ("tubof", "TLM_EISENBAHN", (1000, 1100, 700))):
            q = [shapely.get_coordinates(shapely.segmentize(g, 2.0), include_z=True) for g, r in self.tlm[layer] if r["KUNSTBAUTE"] in codes]
            q = np.concatenate(q) if q else np.zeros((1, 3))
            self.z3[name] = (cKDTree(q[:, :2]), q[:, 2])
        car = [(g, TLM_W[int(r["OBJEKTART"])]) for g, r in self.tlm["TLM_STRASSE"] if int(r["OBJEKTART"]) in TLM_W]
        g3 = np.concatenate([shapely.get_coordinates(shapely.segmentize(g, 2.0), include_z=True) for g, r in self.tlm["TLM_STRASSE"] if int(r["OBJEKTART"]) in TLM_W])
        self.road3 = cKDTree(g3[:, :2]), g3[:, 2]
        self.wide = shapely.STRtree([g for g, _ in car]), [w for _, w in car]
        self.car_lines = [w for w in self.ways if w["k"] in CARS and w["g"].get("bridge", "no") == "no" and w["g"].get("tunnel", "no") == "no"]
        self.car_tree = shapely.STRtree([w["l"] for w in self.car_lines])

    # --- utilita' ---
    def tile(self, p):
        t = int((p[0] - OE) // TILE), int((p[1] - ON) // TILE)
        if t in self.su.h and t not in self.su.fixed:
            return t
        free = [k for k in self.su.h if k not in self.su.fixed]
        return min(free, key=lambda k: max(abs(OE + (k[0] + .5) * TILE - p[0]), abs(ON + (k[1] + .5) * TILE - p[1])))

    def at(self, p, group):
        return self.mesh[self.tile(p)][group]

    def width(self, line, kind, g):
        if kind in CARS:
            k = self.wide[0].nearest(line.interpolate(0.5, normalized=True))
            if self.wide[0].geometries[k].distance(line.interpolate(0.5, normalized=True)) < 5:
                w = self.wide[1][k]
                return min(w, 4.5) if g.get("oneway") == "yes" and kind not in ("primary", "trunk", "motorway") else w
        return KIND_W[kind]

    def extend(self, p, reach):
        """Prolunga la linea oltre la fine seguendo la via che continua, altrimenti diritta."""
        d = p[-1] - p[-2]
        d = d / np.hypot(*d)
        best = max(self.ends.get(tuple(np.round(p[-1], 2)), []), key=lambda q: (q[1] - q[0]) @ d / np.hypot(*(q[1] - q[0])), default=None)
        if best is not None and (best[1] - best[0]) @ d / np.hypot(*(best[1] - best[0])) > 0.6:
            q, _ = resample(best, 1.0)
            q = q[1:int(reach) + 1]
        else:
            q = np.zeros((0, 2))
        last, u = (q[-1], (q[-1] - q[-2]) / np.hypot(*(q[-1] - q[-2]))) if len(q) > 1 else (p[-1], d)
        rest = int(reach) - len(q)
        return np.concatenate([p, q, last + u * np.arange(1, rest + 1)[:, None]]) if rest > 0 else np.concatenate([p, q])

    def chains(self, test):
        """Unisce i tratti consecutivi della stessa opera."""
        by = defaultdict(list)
        for w in self.ways:
            if test(w):
                g = w["g"]
                by[(w["k"], g.get("layer"), g.get("oneway"), g.get("name"))].append(w)
        for (k, *_), v in by.items():
            m = shapely.line_merge(shapely.union_all([w["l"] for w in v]))
            for l in getattr(m, "geoms", [m]):
                w = max((w for w in v if w["l"].intersects(l)), key=lambda w: w["l"].intersection(l).length)
                yield k, w, l

    def on_road(self, pts, more=0.0):
        """Quali punti stanno su una carreggiata in superficie."""
        out = np.zeros(len(pts), bool)
        q = shapely.points(pts)
        for i, j in zip(*self.car_tree.query(q, predicate="dwithin", distance=5 + more)):
            if not out[i]:
                w = self.car_lines[j]
                out[i] = w["l"].distance(q[i]) < self.width(w["l"], w["k"], w["g"]) / 2 + more
        return out

    def deck_end(self, q):
        """Quota dell'impalcato che finisce in un punto, o None."""
        for d in self.decks:
            if d["k"] in CARS:
                for i in (0, -1):
                    if np.hypot(*(d["p"][i, :2] - q)) < 2.5:
                        return float(d["p"][i, 2])
        return None

    def ground3(self, p, half):
        """Quota al centro e ai due bordi lungo una linea."""
        n, _ = frame(p)
        return np.stack([self.su.z(*(p + n * o).T) for o in (0, -half, half)])

    # --- letto delle strade ---
    def letto(self):
        """Dove il rilievo ha un vuoto sotto la strada (tombini, sottopassi e ponticelli non segnati), il piano stradale lo riempie; dove una scarpata lo invade, la taglia."""
        tree, tz = self.road3
        rank = ["track", "service", "living_street", "unclassified", "residential", "tertiary_link", "tertiary", "secondary_link", "secondary", "primary_link", "primary", "trunk_link", "trunk"]
        by = defaultdict(list)
        for w in self.car_lines:
            by[(rank.index(w["k"]) if w["k"] in rank else 0, w["g"].get("name") or w["g"].get("ref") or w["id"], w["g"].get("oneway"))].append(w)
        tot = 0
        for (_, *_), ws in sorted(by.items(), key=lambda v: v[0][0]):
            m = shapely.line_merge(shapely.union_all([w["l"] for w in ws]))
            half = max(self.width(w["l"], w["k"], w["g"]) for w in ws) / 2 + 0.9
            for l in getattr(m, "geoms", [m]):
                if l.length < 8:
                    continue
                p, _ = resample(np.array(l.coords)[:, :2], 1.0)
                z = self.su.z(*p.T)
                known = np.flatnonzero(~np.isnan(z))
                if len(known) < 8:
                    continue
                p, z = p[known[0]:known[-1] + 1], z[known[0]:known[-1] + 1]
                z = np.interp(np.arange(len(z)), np.flatnonzero(~np.isnan(z)), z[~np.isnan(z)])
                d, k = tree.query(p)
                ref = np.where(d < 5, tz[k], np.nan)
                ok = ~np.isnan(ref)
                close = ndi.grey_closing(np.pad(z, 30, mode="edge"), 41)[30:-30]
                ref = np.interp(np.arange(len(z)), np.flatnonzero(ok), ref[ok]) if ok.mean() > 0.8 else close
                new = ironed(z, ref)
                # ai capi la via incontra le altre: si resta sul rilievo, salvo che sia proprio li' il vuoto
                end = np.clip(np.minimum(np.arange(len(z)), np.arange(len(z))[::-1]) / 6, 0, 1)
                new = np.where(np.abs(new - z) < 0.6, z + (new - z) * end, new)
                need = ndi.gaussian_filter1d(ndi.maximum_filter1d(np.clip((np.abs(new - z) - 0.12) / 0.25, 0, 1), 7), 1.5)
                lab, n = ndi.label(need > 0.02)
                for sl in ndi.find_objects(lab):
                    sl = slice(max(0, sl[0].start - 1), sl[0].stop + 1)
                    q, zn, kk = p[sl], new[sl], need[sl]
                    t2, reach = cKDTree(q), half + float(np.abs(new - z)[sl].max()) / 1.8 + 1
                    def f(E, N, a):
                        dist, i = t2.query(np.column_stack([E.ravel(), N.ravel()]))
                        dist, i = dist.reshape(E.shape), i.reshape(E.shape)
                        over = np.maximum(dist - half, 0)
                        flat = np.where(over > 0, np.clip(a, zn[i] - over * 1.8, zn[i] + over * 1.8), zn[i])
                        return a + (flat - a) * kk[i] * (dist < reach)
                    self.su.patch((*q.min(0) - reach, *q.max(0) + reach), f)
                    tot += len(q)
        print("letto stradale corretto per", tot, "m", flush=True)

    # --- ponti ---
    def ponte(self, kind, way, line):
        g = way["g"]
        w = self.width(line, kind, g)
        car, rail = kind in CARS, kind == "rail"
        p, _ = resample(np.array(line.coords)[:, :2], 1.0)
        if len(p) < 4:
            return
        reach = 14 if car or rail else 5
        L0 = len(p)
        # dove il ponte finisce dentro una galleria il terreno li' accanto e' il monte: si ferma al filo e tiene la quota di swissTLM3D
        in_a, in_b = (car and tuple(np.round(p[i], 2)) in self.tube_ends for i in (0, -1))
        p = self.extend(p, reach)
        p = self.extend(p[::-1], reach)[::-1]
        G = self.ground3(p, w / 2 * 0.8)
        if np.isnan(G[0]).all():
            return
        G = np.where(np.isnan(G), np.nanmedian(G), G)
        flat = np.abs(np.gradient(G[0]))
        spread = G.max(0) - G.min(0)
        ok = (ndi.maximum_filter1d(flat, 3) < 0.2) & (spread < 0.45)

        def bank(order):
            for i in order:
                if ok[i]:
                    return i
            return order[min(len(order) - 1, 3)]
        i0, i1 = reach if in_a else bank(range(reach, -1, -1)), reach + L0 - 1 if in_b else bank(range(reach + L0 - 1, len(p)))
        p, G = p[i0:i1 + 1], G[:, i0:i1 + 1]
        s = np.arange(len(p), dtype=float)
        za, zb = (float(self.road3[1][self.road3[0].query(p[i])[1]]) if hit else G[0, i] for i, hit in ((0, in_a), (-1, in_b)))
        base = za + (zb - za) * s / s[-1]
        tree, q = self.z3["ferro" if rail else "ponte"]
        d, k = tree.query(p)
        z = base
        if np.median(d) < 4:
            t = np.where(d < 6, q[k], np.nan)
            m = ~np.isnan(t)
            t = np.interp(s, s[m], t[m])
            fix = za - t[0] + ((zb - t[-1]) - (za - t[0])) * s / s[-1]
            if np.abs(fix).max() < 2.6:
                z = ndi.gaussian_filter1d(t + fix, 2.5, mode="nearest")
                z += (za - z[0]) + ((zb - z[-1]) - (za - z[0])) * s / s[-1]
        if car and np.abs(np.gradient(z)).max() > 0.24:
            z = base
        # il terreno non deve bucare l'impalcato
        n, _ = frame(p)
        kerb = 0.45 if car else 0.0
        half = w / 2 + kerb + (0.3 if car else 0.12)
        tree2 = cKDTree(p)

        def under(E, N, a):
            d, i = tree2.query(np.column_stack([E.ravel(), N.ravel()]))
            d, i = d.reshape(E.shape), i.reshape(E.shape)
            inside = (d < half + 0.6) & (i > 0) & (i < len(p) - 1)
            if not car and not rail and inside.any():
                # una passerella che passa sotto una strada non deve scavarla
                inside[inside] = ~self.on_road(np.column_stack([E[inside], N[inside]]), 1.6)
            return np.where(inside, np.minimum(a, z[i] - 0.55), a)
        self.su.patch((*p.min(0) - half - 2, *p.max(0) + half + 2), under)
        G = np.nan_to_num(self.ground3(p, half), nan=float(np.nanmin(z)) - 3).min(0)
        clear = z - G
        mid = p[len(p) // 2]
        self.decks.append({"p": np.column_stack([p, z]), "w": w, "k": kind})
        stone = car and p[:, 1].min() > VALLEY and len(p) < 46 and kind != "trunk" and clear.max() < 40 or (kind in ("path", "footway", "track") and len(p) < 28 and p[:, 1].min() > VALLEY and dice(way["id"]).random() < 0.4)
        thick = 0.9 if car or rail else 0.28
        muri, strade, metal, urti = (self.at(mid, k) for k in ("muri", "strade", "metallo", "urti"))
        tone = GNEISS if stone else CONCRETE if car or rail else WOOD
        # faccia inferiore: ad arco per i ponti in pietra, piana per gli altri
        bottom = z - thick
        if stone:
            open_ = np.flatnonzero(clear > 1.7)
            bottom = np.minimum(z - thick, G - 0.8)
            if len(open_) > 3:
                a, b = open_[0], open_[-1]
                c, r = (a + b) / 2, (b - a) / 2 + 0.6
                u = np.clip((s - c) / r, -1, 1)
                rise = min(r * 0.95, clear[a:b + 1].max() - 0.9)
                arch = z[int(round(c))] - 0.75 - rise * (1 - np.sqrt(np.maximum(1 - u * u, 0)))
                bottom = np.where((s > c - r) & (s < c + r), np.minimum(arch, z - 0.6), bottom)
        # carreggiata a strisce affiancate, con la segnaletica dentro la stessa superficie
        if car:
            e = w / 2
            lines = kind in ("trunk", "motorway", "primary", "secondary", "tertiary") and w >= 5
            cuts = [-e, -e + 0.2, -e + 0.32, -0.06, 0.06, e - 0.32, e - 0.2, e] if lines else [-e, 0, e]
            twoway = lines and g.get("oneway") != "yes" and w > 5.5
            for j, (a, b) in enumerate(zip(cuts[:-1], cuts[1:])):
                col = np.zeros((len(p) - 1, 4, 4))
                col[:] = PAINT if lines and j in (1, 5) else ASPHALT
                if twoway and j == 3:
                    col[(np.arange(len(p) - 1) % 8) < 3] = PAINT
                strade.loft(side(p, z, a), side(p, z, b), col, v=(0, 1))
        else:
            top = (142, 134, 124, 0) if rail or stone else (128, 104, 78, 40)
            strade.loft(side(p, z, -w / 2), side(p, z, w / 2), top, v=(0, w))
        for sgn in (1, -1):
            f = (lambda a: a) if sgn > 0 else (lambda a: a[::-1])
            zk = z + (0.16 if car else 0)
            out = sgn * half
            if car:
                e = sgn * w / 2
                muri.loft(f(side(p, z, e)), f(side(p, zk, e)), (188, 186, 180, TRIM), v=(3, 3.16))
                muri.loft(f(side(p, zk, e)), f(side(p, zk, out)), (178, 176, 170, TRIM), v=(3, 4))
            else:
                muri.loft(f(side(p, z, sgn * w / 2)), f(side(p, z, out)), tone, v=(3, 3.2))
            top = zk + (0.85 if stone else 0.3 if car else 0.02)
            muri.loft(f(side(p, bottom, out))[::-1], f(side(p, top, out))[::-1], tone, v=(f(43 + bottom - z)[::-1], f(43 + top - z)[::-1]))
            if stone or car:
                inn = sgn * (half - (0.34 if stone else 0.26))
                muri.loft(f(side(p, zk, inn)), f(side(p, top, inn)), tone, v=(3, 3 + float((top - zk).max())))
                muri.loft(f(side(p, top, inn)), f(side(p, top, out)), tone, v=(3, 3.3))
            if not stone:
                self.railing(metal, side(p, top, sgn * (half - 0.13)), 0.75 if car else 1.05, wood=not car and not rail)
                rail_line = side(p, z, sgn * (half - 0.13))
                urti.loft(rail_line, rail_line + [0, 0, 1.15], (0, 0, 0, 0))
        muri.loft(side(p, bottom, half), side(p, bottom, -half), tone, v=(3, 3 + 2 * half))
        if not stone and (car or rail):
            self.pile(muri, p, bottom, G, w, way)

    def railing(self, m, l, h, wood=False):
        """Ringhiera: correnti e montanti ogni 2 m."""
        col = (112, 88, 62, 255) if wood else STEEL
        n, d = frame(l)
        for up, t in ((h, 0.05), (h * 0.55, 0.03)):
            a = l + [0, 0, up]
            for sgn in (1, -1):
                o = np.column_stack([n * t / 2 * sgn, np.zeros(len(l))])
                q0, q1 = a + o - [0, 0, t], a + o
                m.loft(q0 if sgn < 0 else q0[::-1], q1 if sgn < 0 else q1[::-1], col)
            m.loft((a - np.column_stack([n * t / 2, np.zeros(len(l))])), (a + np.column_stack([n * t / 2, np.zeros(len(l))])), col)
        for i in range(0, len(l), 2):
            m.box(l[i, :2], d[i], (0.03, 0.03), l[i, 2] - 0.1, l[i, 2] + h, col)

    def pile(self, m, p, bottom, G, w, way):
        n = int((len(p) - 1) // 24)
        _, d = frame(p)
        for k in range(1, n + 1):
            i0 = round(k * (len(p) - 1) / (n + 1))
            for off in (0, 2, -2, 4, -4, 6, -6, 8, -8):
                i = i0 + off
                if not 2 < i < len(p) - 3 or bottom[i] - G[i] < 2.2:
                    continue
                c = shapely.Point(p[i])
                hit = [j for j in self.car_tree.query(c.buffer(8)) if self.car_lines[j]["l"].distance(c) < self.width(self.car_lines[j]["l"], self.car_lines[j]["k"], self.car_lines[j]["g"]) / 2 + 1.0]
                if not hit:
                    m.box(p[i], d[i], (0.55, max(0.6, w * 0.32)), G[i] - 2, bottom[i] + 0.05, CONCRETE)
                    break

    # --- gallerie ---
    def galleria(self, kind, way, line, closed=False):
        rail = kind == "rail"
        w = self.width(line, kind, way["g"]) if not rail else 4.4
        if closed and way["g"].get("oneway") == "yes":
            w = min(w, 4.5)
        p, _ = resample(np.array(line.coords)[:, :2], 1.0)
        if len(p) < 6:
            return
        reach, L0 = 18, len(p)
        p = self.extend(p, reach)
        p = self.extend(p[::-1], reach)[::-1]
        G = self.ground3(p, 0.5)[0]
        tree, q = self.z3["tubof" if rail else "tubo"]
        d, k = tree.query(p)
        s = np.arange(len(p), dtype=float)
        in0, in1 = reach, reach + L0 - 1
        # quota del piano: swissTLM3D fra i due imbocchi, raccordata al terreno fuori
        a, b = (np.nanmedian(G[max(0, in0 - 6):in0 - 1]) if not np.isnan(G[in0 - 6:in0 - 1]).all() else np.nan), (np.nanmedian(G[in1 + 2:in1 + 7]) if not np.isnan(G[in1 + 2:in1 + 7]).all() else np.nan)
        if np.isnan(a) and np.isnan(b):
            return
        t = np.where(d < 8, q[k], np.nan)
        if np.isnan(a):
            a = t[in0] if not np.isnan(t[in0]) else b
        if np.isnan(b):
            b = t[in1] if not np.isnan(t[in1]) else a
        decks = [self.deck_end(p[i]) for i in (in0, in1)] if kind in CARS else [None, None]
        dr, kr = self.road3[0].query(p)
        z = np.interp(s, [in0 - 3, in1 + 4], [a, b])
        if kind in CARS and (dr < 7).mean() > 0.8:
            # quote di swissTLM3D lungo tutta la via, spostate di quanto il manto fuori dalla galleria se ne scosta
            # dentro contano solo le vie in galleria: la strada vecchia che gira attorno al monte passa vicino, ma piu' in basso
            inner = (s >= in0) & (s <= in1)
            use = np.where(inner, d < 8, dr < 7)
            t = np.interp(s, s[use], np.where(inner, q[k], self.road3[1][kr])[use])
            def shift(sl, i, deck):
                if deck is not None:
                    return deck - t[i]
                o = (G - t)[sl]
                o = o[np.abs(o) < 2.5]
                return float(np.median(o)) if len(o) else 0.0
            z = t + np.interp(s, [in0 - 3, in1 + 4], [shift(slice(0, in0 - 1), in0, decks[0]), shift(slice(in1 + 2, len(p)), in1, decks[1])])
            z = ndi.gaussian_filter1d(z, 4, mode="nearest")
            for deck, i, sl in ((decks[0], in0, slice(0, in0)), (decks[1], in1, slice(in1 + 1, len(p)))):
                if deck is None:
                    z[sl] = np.where(np.abs(G[sl] - z[sl]) < 2.5, G[sl], z[sl])
        else:
            if (~np.isnan(t[in0:in1 + 1])).mean() > 0.5:
                m = ~np.isnan(t)
                tt = np.interp(s, s[m], t[m])
                fix = np.interp(s, [in0 - 3, in1 + 4], [a - tt[in0 - 3], b - tt[in1 + 4]])
                if np.abs(fix).max() < 4:
                    z = ndi.gaussian_filter1d(tt + fix, 4, mode="nearest")
            out = np.r_[:in0 - 3, in1 + 5:len(p)]
            z[out] = np.where(np.isnan(G[out]), z[out], G[out])
        z = ndi.gaussian_filter1d(z, 1.5, mode="nearest")
        # l'imbocco sta dove il monte supera i due metri sopra la strada
        cover = np.nan_to_num(G, nan=1e4) - z
        side3 = np.nan_to_num(self.ground3(p, w / 2), nan=1e4).max(0) - z
        gallery = way["g"].get("tunnel") == "avalanche_protector"
        def mouth(order):
            for i in order:
                if cover[i] > 2 or side3[i] > 5 and cover[i] > 0.6 or gallery and in0 <= i <= in1:
                    return i
            return order[-1]
        m0, m1 = mouth(range(in0 - 2, in0 + 14)) - 2, mouth(range(in1 + 2, in1 - 14, -1)) + 2
        # accanto a un ponte la galleria comincia al filo dell'impalcato
        m0, m1 = in0 if decks[0] is not None else m0, in1 if decks[1] is not None else m1
        if m1 - m0 < 5:
            return
        m0, m1 = max(1, m0), min(len(p) - 2, m1)
        if not rail:
            for sl, deck, out in ((slice(max(0, m0 - 14), m0 + 1), decks[0], False), (slice(m1, min(len(p), m1 + 15)), decks[1], True)):
                if sl.stop - sl.start > 2:
                    # su un ponte la scarpata resta sotto l'impalcato
                    self.trincea(p[sl], self.manto(G[sl], z[sl], out) if deck is None else z[sl] - 0.9, w / 2 + 0.8)
        p, z, G = p[m0:m1 + 1], z[m0:m1 + 1], G[m0:m1 + 1]
        # il piano parte esattamente dal manto fuori, e raggiunge la sua quota in 25 m
        for i, o, deck in ((0, -1, decks[0]), (-1, 1, decks[1])):
            q = p[i] + (p[i] - p[1 if i == 0 else -2]) * np.arange(1, 4)[:, None]
            g = np.nanmedian(self.su.z(*q.T)) if deck is None else np.nan
            if not np.isnan(g) and abs(g - z[i]) < 4:
                far = np.arange(len(p)) if i == 0 else np.arange(len(p))[::-1]
                z = z + (g - z[i]) * np.clip(1 - far / min(25, len(p) - 1), 0, 1)
        full = len(p)
        if closed:
            p, z = p[:60], z[:60]
        hw, wall = w / 2 + 0.75, 3.1
        crown = 1.9 if w > 4.5 else 1.5
        th = np.linspace(0, np.pi, 9)
        ring = [(hw, 0.0), (hw, wall)] + [(hw * np.cos(x), wall + crown * np.sin(x)) for x in th[1:-1]] + [(-hw, wall), (-hw, 0.0)]
        top = wall + crown
        self.tubes.append({"p": np.column_stack([p, z]), "hw": hw, "top": top, "chiusa": closed})
        lamps = np.abs(((np.arange(len(p)) + 5) % 10) - 5) if not rail else np.full(len(p), 9)
        glow = 0.30 + 0.55 * np.exp(-((lamps / 3.2) ** 2))
        for i0 in range(0, len(p) - 1, 60):
            sl = slice(i0, min(i0 + 61, len(p)))
            pp, zz, gl = p[sl], z[sl], glow[sl]
            m = self.at(pp[len(pp) // 2], "tubi")
            shade = lambda rgb, k=1.0: np.stack([np.stack([np.append(np.array(rgb) * x * k, 0) for x in c]) for c in np.stack([gl[:-1], gl[1:], gl[1:], gl[:-1]], 1)])
            for j, ((o0, h0), (o1, h1)) in enumerate(zip(ring[:-1], ring[1:])):
                m.loft(side(pp, zz + h0, o0), side(pp, zz + h1, o1), shade((205, 198, 182), 1.0 if j in (0, len(ring) - 2) else 0.8))
            e = w / 2
            for a_, b_, up, rgb in ((-hw, -e, 0.16, (150, 148, 142)), (e, hw, 0.16, (150, 148, 142)), (-e, -0.06, 0, (96, 96, 98)), (-0.06, 0.06, 0, (200, 200, 190)), (0.06, e, 0, (96, 96, 98))):
                if rail:
                    rgb = (120, 112, 104)
                m.loft(side(pp, zz + up, a_), side(pp, zz + up, b_), shade(rgb))
            for o in (-e, e):
                pts = side(pp, zz, o), side(pp, zz + 0.16, o)
                m.loft(pts[0] if o > 0 else pts[0][::-1], pts[1] if o > 0 else pts[1][::-1], (120, 118, 112, 0))
            if not rail:
                n, dd = frame(pp)
                for i in range(len(pp)):
                    if lamps[i0 + i] == 0:
                        for sg in (-1, 1):
                            c = pp[i] + n[i] * sg * hw * 0.72
                            m.box(c, dd[i], (0.9, 0.12), zz[i] + wall + crown * 0.62, zz[i] + wall + crown * 0.62 + 0.09, (255, 244, 214, 255))
        ends = [(0, 1)] + ([] if closed else [(len(p) - 1, -1)])
        if closed:
            n, dd = frame(p)
            self.at(p[-1], "tubi").quads([[np.append(p[-1] + n[-1] * hw, z[-1] - .2), np.append(p[-1] - n[-1] * hw, z[-1] - .2), np.append(p[-1] - n[-1] * hw, z[-1] + top), np.append(p[-1] + n[-1] * hw, z[-1] + top)]], (14, 14, 16, 0), [[(0, 0)] * 4])
            # sbarre davanti all'imbocco: la galleria autostradale non si percorre
            c = self.at(p[0], "muri")
            for i in np.arange(-hw + 1, hw, 2.05):
                c.box(p[3] + n[3] * i, n[3], (0.95, 0.28), z[3] - 0.1, z[3] + 0.95, (196, 190, 180, TRIM))
        for i, sgn in ends:
            self.imbocco(p, z, i, sgn, ring, hw, top, rail or p[i, 1] > VALLEY)
            if (decks[0] if i == 0 else decks[1]) is None and not rail:
                # soglia: i fori del terreno sono a celle da un metro, questa lastra chiude la fessura
                d = p[i] - p[1 if i == 0 else -2]
                q = np.array([p[i] + d * 3, p[i]]) if i == 0 else np.array([p[i], p[i] + d * 3])
                self.at(p[i], "tubi").loft(side(q, np.full(2, z[i] - 0.05), -hw - 0.8), side(q, np.full(2, z[i] - 0.05), hw + 0.8), (96 * 0.85, 96 * 0.85, 98 * 0.85, 0))
        # involucro in vista dove il monte non copre ancora la volta
        cas = hw + 1.5
        bare = np.nan_to_num(self.ground3(p, cas), nan=1e4).min(0) < z + top + 1.2
        for i0 in range(0, len(p) - 1, 30):
            sl = slice(i0, min(i0 + 31, len(p)))
            if not bare[sl].any():
                continue
            m, pp, zz = self.at(p[i0], "muri"), p[sl], z[sl]
            tone = (158, 154, 146, TRIM)
            for sg in (1, -1):
                a_, b_ = side(pp, zz - 1.5, sg * cas), side(pp, zz + top + 0.6, sg * cas)
                m.loft(a_ if sg < 0 else a_[::-1], b_ if sg < 0 else b_[::-1], tone, v=(3, 3 + top + 2))
            m.loft(side(pp, zz + top + 0.6, -cas), side(pp, zz + top + 0.6, cas), tone, v=(3, 3 + 2 * cas))
        # fori nel terreno dove taglierebbe il vano
        tree2 = cKDTree(p)
        lo, hi = p.min(0) - hw - 2, p.max(0) + hw + 2

        def lintel(E, N, a):
            """Sull'imbocco la scarpata sale di colpo oltre la volta: cosi' il bordo dei fori resta dietro il fronte."""
            dist, i = tree2.query(np.column_stack([E.ravel(), N.ravel()]))
            dist, i = dist.reshape(E.shape), i.reshape(E.shape)
            near = (i < 4) if closed else (i < 4) | (i > len(p) - 5)
            return np.where(near & (i > 0) & (i < len(p) - 1) & (dist < hw + 1.6) & (a > z[i] + top * 0.4), np.maximum(a, z[i] + top + 0.9), a)
        if not rail:
            self.su.patch((*lo, *hi), lintel)
        E, N = np.meshgrid(np.arange(np.floor(lo[0]), np.ceil(hi[0])) + 0.5, np.arange(np.floor(lo[1]), np.ceil(hi[1])) + 0.5)
        E, N = E.ravel(), N.ravel()
        dist, k = tree2.query(np.column_stack([E, N]))
        # davanti all'imbocco il terreno resta
        q = np.column_stack([E, N])
        ahead = ((q - p[0]) @ (p[0] - p[1]) > 0.3) & (k == 0) | ((q - p[-1]) @ (p[-1] - p[-2]) > 0.3) & (k == len(p) - 1)
        m = (dist < hw + 0.75) & ~ahead
        E, N, k = E[m], N[m], k[m]
        c = np.stack([self.su.z(E + a_, N + b_) for a_, b_ in ((-.49, -.49), (.49, -.49), (-.49, .49), (.49, .49))])
        cut = ~np.isnan(c).any(0) & (c.max(0) > z[k] + np.where((k > 0) & (k < len(p) - 1), -1.0, 0.25)) & (c.min(0) < z[k] + top + 0.5)
        for e, n in zip(E[cut], N[cut]):
            t = int((e - OE) // TILE), int((n - ON) // TILE)
            if t not in self.su.fixed:
                self.holes[t].add((int(e - OE - t[0] * TILE), int((t[1] + 1) * TILE - (n - ON))))
        print("galleria", way["id"], way["g"].get("name"), full, "m, pendenza massima %.2f," % np.abs(np.gradient(z)).max(), "fori", int(cut.sum()), "chiusa" if closed else "", flush=True)

    @staticmethod
    def manto(g, z, out):
        """Quota della strada davanti a un imbocco: parte dal terreno lontano e segue la pendenza di swissTLM3D, scostandosene poco."""
        g, z = (g[::-1], z[::-1]) if out else (g, z)
        r = np.empty(len(z))
        r[0] = np.median(g[:4]) if np.isfinite(g[:4]).all() and abs(np.median(g[:4]) - z[0]) < 4 else z[0]
        for i in range(1, len(z)):
            r[i] = np.clip(g[i] if np.isfinite(g[i]) else z[i], r[i - 1] + np.clip(z[i] - z[i - 1], -0.15, 0.15) - 0.05, r[i - 1] + np.clip(z[i] - z[i - 1], -0.15, 0.15) + 0.05)
        return r[::-1] if out else r

    def trincea(self, p, z, half):
        """Davanti a un imbocco la scarpata non invade la carreggiata."""
        tree = cKDTree(p)

        def dig(E, N, a):
            dist, i = tree.query(np.column_stack([E.ravel(), N.ravel()]))
            dist, i = dist.reshape(E.shape), i.reshape(E.shape)
            return np.where((dist < half + 6) & (a > z[i] + 0.15), np.minimum(a, z[i] + np.maximum(dist - half, 0) * 2.4), a)
        self.su.patch((*(p.min(0) - half - 7), *(p.max(0) + half + 7)), dig)

    def imbocco(self, p, z, i, sgn, ring, hw, top, stone):
        """Fronte dell'imbocco: un muro attorno al vano, con un cappello."""
        n, d = frame(p)
        m = self.at(p[i], "muri")
        c, zz = p[i], z[i]
        out = -d[i] * sgn
        lat = np.array([-out[1], out[0]])  # chi guarda l'imbocco ha `lat` a sinistra... la faccia guarda verso `out`
        W, H = hw + 1.6, top + 1.1
        outer = [(W, -1.5), (W, wall_of(ring))] + [(W * k, H) for k in np.linspace(1, -1, len(ring) - 4)] + [(-W, wall_of(ring)), (-W, -1.5)]
        inner = [(ring[0][0], -1.5)] + ring[1:-1] + [(ring[-1][0], -1.5)]
        P = lambda o, h, k=0.05: np.append(c + lat * o + out * k, zz + h)
        tone = GNEISS if stone else CONCRETE
        q, uv = [], []
        for (a, b), (e, f) in zip(zip(inner[:-1], inner[1:]), zip(outer[:-1], outer[1:])):
            quad = [P(*a), P(*b), P(*f), P(*e)]
            nn = np.cross(quad[1] - quad[0], quad[2] - quad[0]) + np.cross(quad[2] - quad[0], quad[3] - quad[0])
            us = [(x[0] + 20, x[1] + 6) for x in (a, b, f, e)]
            if nn[:2] @ out < 0:
                quad, us = quad[::-1], us[::-1]
            q.append(quad)
            uv.append(us)
        m.quads(q, tone, uv)
        m.box(c + out * 0.1, lat, (W + 0.15, 0.28), zz + H - 0.05, zz + H + 0.28, (170, 166, 158, TRIM))

    # --- binari ---
    def binari(self):
        """Rotaie e traversine lungo le linee in superficie, sul rilievo lisciato."""
        n_m = 0
        rails = [w for w in self.ways if w["k"] == "rail" and w["g"].get("tunnel", "no") == "no"]
        decks = [(shapely.LineString(d["p"][:, :2]).buffer(3), d) for d in self.decks if d["k"] == "rail"]
        for w in rails:
            for part in getattr(w["l"].intersection(self.zone), "geoms", [w["l"].intersection(self.zone)]):
                if part.geom_type != "LineString" or part.length < 2:
                    continue
                p, _ = resample(np.array(part.coords)[:, :2], 1.0)
                z = self.su.z(*p.T)
                if np.isnan(z).any():
                    z = np.interp(np.arange(len(z)), np.flatnonzero(~np.isnan(z)), z[~np.isnan(z)]) if (~np.isnan(z)).any() else None
                if z is None:
                    continue
                z = ndi.gaussian_filter1d(z, 6, mode="nearest")
                for poly, d in decks:
                    m = shapely.contains_xy(poly, *p.T)
                    if m.any():
                        z[m] = d["p"][cKDTree(d["p"][:, :2]).query(p[m])[1], 2]
                n_m += part.length
                for i0 in range(0, len(p) - 1, 50):
                    sl = slice(i0, min(i0 + 51, len(p)))
                    pp, zz = p[sl], z[sl]
                    if len(pp) < 2:
                        continue
                    m = self.at(pp[len(pp) // 2], "metallo")
                    n, d = frame(pp)
                    for o in (-0.75, 0.75):
                        for a, b, ha, hb in ((o - 0.035, o - 0.035, 0.02, 0.17), (o - 0.035, o + 0.035, 0.17, 0.17), (o + 0.035, o + 0.035, 0.17, 0.02)):
                            m.loft(side(pp, zz + ha, a), side(pp, zz + hb, b), (150, 140, 132, 255))
                    t = np.arange(0.3, len(pp) - 1, 0.65)
                    c = np.column_stack([np.interp(t, np.arange(len(pp)), pp[:, k]) for k in (0, 1)] + [np.interp(t, np.arange(len(pp)), zz)])
                    k = np.minimum(t.astype(int), len(pp) - 1)
                    a, b = d[k] * 0.13, n[k] * 1.25
                    q = np.stack([np.column_stack([c[:, :2] + a * i + b * j, c[:, 2] + 0.045]) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))], 1)
                    m.quads(q, (92, 82, 72, 0), np.zeros((len(q), 4, 2)))
        print("binari", round(n_m), "m")

    # --- muri e parapetti ---
    def muri_osm(self):
        tot = defaultdict(float)
        for f in sorted(BLOCKS.glob("*/uscita/props.json")):
            for w in json.loads(f.read_text())["walls"]:
                p = np.array([(x + OE, ON - z) for x, _, z in w["p"]])
                p = p[np.r_[True, np.hypot(*np.diff(p, axis=0).T) > 0.05]]
                if len(p) < 2:
                    continue
                self.muro(p, w["h"], w["k"])
                tot[w["k"]] += shapely.LineString(p).length
        known = shapely.STRtree([shapely.LineString([(x + OE, ON - z) for x, _, z in w["p"]]) for f in BLOCKS.glob("*/uscita/props.json") for w in json.loads(f.read_text())["walls"] if len(w["p"]) > 1])
        for g, _ in self.tlm["TLM_MAUER"]:
            for l in getattr(g.intersection(self.zone), "geoms", [g.intersection(self.zone)]):
                if l.geom_type != "LineString" or l.length < 3:
                    continue
                c = l.interpolate(0.5, normalized=True)
                k = known.nearest(c)
                if known.geometries[k].distance(c) < 3:
                    continue
                p, _ = resample(np.array(l.coords)[:, :2], 2.0)
                self.muro(p, 0.35, "retaining_wall")
                tot["tlm"] += l.length
        print("muri, m:", {k: round(v) for k, v in tot.items()})

    def muro(self, p, h, kind):
        """Un muro, tolti i tratti che finirebbero su una carreggiata o davanti a una galleria."""
        p, _ = resample(p, 1.5)
        if len(p) < 2:
            return
        off = self.on_road(p, 0.3)
        for d in self.tubes:
            if np.hypot(*(d["p"][:, None, :2] - p[None]).transpose(2, 0, 1)).min() < d["hw"] + 1:
                off |= cKDTree(d["p"][:, :2]).query(p)[0] < d["hw"] + 0.4
        lab, _ = ndi.label(~off)
        for sl in ndi.find_objects(lab):
            if sl[0].stop - sl[0].start > 1:
                self.tratto(p[sl[0]], h, kind)

    def tratto(self, p, h, kind):
        n, d = frame(p)
        zs = np.stack([self.su.z(*(p + n * o).T) for o in (-0.9, 0, 0.9)])
        if np.isnan(zs).all(0).any():
            return
        lo, hi = np.nanmin(zs, 0), np.nanmax(zs, 0)
        mid = p[len(p) // 2]
        m = self.at(mid, "muri")
        if kind in ("fence", "guard_rail"):
            z = np.nanmedian(zs, 0)
            q = np.column_stack([p, z])
            if kind == "fence":
                self.railing(self.at(mid, "metallo"), q, h)
            else:
                self.guardrail(q)
            self.at(mid, "urti").loft(q - [0, 0, 0.3], q + [0, 0, h], (0, 0, 0, 0))
            return
        t = 0.35 if kind == "hedge" else 0.2
        top, bot = hi + h, lo - 0.5
        r = dice(tuple(np.round(p[0])))
        tone = (62 + r.integers(18), 84 + r.integers(18), 44, FLAT) if kind == "hedge" else GNEISS if p[0, 1] > VALLEY or r.random() < 0.55 else (196, 190, 178, PLASTER)
        for a, b in ((side(p, bot, -t), side(p, top, -t)), (side(p, bot, t)[::-1], side(p, top, t)[::-1])):
            m.loft(a, b, tone, v=(3, 3 + float((top - bot).max())))
        m.loft(side(p, top, -t), side(p, top, t), tone, v=(3, 3.4))
        for i, j in ((0, 1), (-1, -1)):
            a, b = side(p, bot, t * j)[i], side(p, bot, -t * j)[i]
            m.quads([[a, b, [*b[:2], top[i]], [*a[:2], top[i]]]], tone, [[(0, 3), (2 * t, 3), (2 * t, 4), (0, 4)]])

    def guardrail(self, l):
        """Nastro d'acciaio a due onde su paletti: il lato lavorato guarda la strada, a sinistra della linea."""
        m = self.at(l[len(l) // 2], "metallo")
        prof = [(0.02, 0.42), (0.09, 0.48), (0.02, 0.56), (0.09, 0.64), (0.02, 0.72)]
        for (a, za), (b, zb) in zip(prof[:-1], prof[1:]):
            m.loft(side(l, l[:, 2] + za, a)[::-1], side(l, l[:, 2] + zb, b)[::-1], (158, 162, 164, 255))
        _, d = frame(l)
        for i in range(0, len(l), 2):
            m.box(side(l, l[:, 2], -0.06)[i, :2], d[i], (0.05, 0.06), l[i, 2] - 0.4, l[i, 2] + 0.68, (120, 122, 122, 255))

    def parapetti(self):
        """Protezioni verso valle: dove a pochi metri dal ciglio il terreno scende di piu' di 1,6 m."""
        roads = []
        for f in BLOCKS.glob("*/vie.pkl"):
            v = pickle.load(open(f, "rb"))
            roads.append((shapely.unary_union([v["carriage"].buffer(0.25)]), v["bld"]))
        tree, solid = shapely.STRtree([r for r, _ in roads]), shapely.STRtree([b for _, b in roads])
        for g in (*tree.geometries, *solid.geometries):
            shapely.prepare(g)
        fences = [shapely.LineString([(x + OE, ON - z) for x, _, z in w["p"]]) for f in BLOCKS.glob("*/uscita/props.json") for w in json.loads(f.read_text())["walls"] if len(w["p"]) > 1]
        ftree = shapely.STRtree(fences)
        blocked = shapely.STRtree([shapely.LineString(d["p"][:, :2]).buffer(d["w"] / 2 + 0.6) for d in self.decks] + [shapely.LineString(d["p"][:, :2]).buffer(d["hw"] + 1.5) for d in self.tubes])
        tot = [0, 0]
        for w in self.car_lines:
            if w["k"] in ("service", "living_street", "motorway", "trunk") or w["l"].length < 12:
                continue
            half = self.width(w["l"], w["k"], w["g"]) / 2
            for part in getattr(w["l"].intersection(self.zone), "geoms", [w["l"].intersection(self.zone)]):
                if part.geom_type != "LineString" or part.length < 12:
                    continue
                p, _ = resample(np.array(part.coords)[:, :2], 2.0)
                p = np.column_stack([ndi.gaussian_filter1d(p[:, k], 1, mode="nearest") for k in (0, 1)])
                n, _ = frame(p)
                zr = self.su.z(*p.T)
                for sgn in (1, -1):
                    q = p + n * sgn * (half + 0.55)
                    drop = zr - np.minimum(self.su.z(*(p + n * sgn * (half + 2.6)).T), self.su.z(*(p + n * sgn * (half + 4.2)).T))
                    need = np.nan_to_num(drop, nan=0) > 1.6
                    if not need.any():
                        continue
                    need = ndi.binary_closing(np.pad(need, 4), iterations=3)[4:-4]
                    pts = shapely.points(q)
                    bad = np.zeros(len(q), bool)
                    for t, pre in ((tree, "contains"), (solid, "contains"), (blocked, "contains")):
                        i, _ = t.query(pts, predicate="within")
                        bad[i] = True
                    i, _ = ftree.query(shapely.buffer(pts, 1.6), predicate="intersects")
                    bad[i] = True
                    ok = need & ~ndi.binary_dilation(bad)
                    lab, k = ndi.label(ok)
                    for sl in ndi.find_objects(lab):
                        sl = sl[0]
                        if sl.stop - sl.start < 5:
                            continue
                        l = np.column_stack([q[sl], self.su.z(*q[sl].T)])
                        l[:, 2] = np.maximum(l[:, 2], zr[sl] - 0.35)
                        r = dice((w["id"], sgn, sl.start))
                        if sgn > 0:
                            l = l[::-1]  # il lato lavorato guarda sempre la strada
                        for a in range(0, len(l) - 1, 40):
                            seg = l[a:a + 41]
                            if len(seg) < 2:
                                continue
                            if w["k"] in ("primary", "secondary", "tertiary") and dice(w["id"]).random() < 0.75:
                                self.guardrail(seg)
                                tot[0] += len(seg) * 2
                                self.at(seg[len(seg) // 2], "urti").loft(seg - [0, 0, 0.4], seg + [0, 0, 0.8], (0, 0, 0, 0))
                            else:
                                m, t = self.at(seg[len(seg) // 2], "muri"), 0.2
                                top = seg[:, 2] + 0.62
                                for a_, b_ in ((side(seg, seg[:, 2] - 1.6, -t), side(seg, top, -t)), (side(seg, seg[:, 2] - 1.6, t)[::-1], side(seg, top, t)[::-1])):
                                    m.loft(a_, b_, GNEISS, v=(3, 5.2))
                                m.loft(side(seg, top, -t), side(seg, top, t), (168, 164, 156, STONE), v=(3, 3.4))
                                tot[1] += len(seg) * 2
        print("guardrail", tot[0], "m, parapetti in pietra", tot[1], "m")

    # --- massi ---
    def massi(self):
        """Massi nel letto e sulle rive dei fiumi e nelle pietraie: posizione sorteggiata, solo dove il suolo e' ghiaia o acqua corrente."""
        beds = shapely.union_all([g for g, r in self.tlm["TLM_BODENBEDECKUNG"] if r["OBJEKTART"] == 5 and g.intersects(self.zone)])
        scree = shapely.union_all([g for g, r in self.tlm["TLM_BODENBEDECKUNG"] if r["OBJEKTART"] in (7, 8) and g.intersects(self.zone)])
        keep = shapely.union_all([w["l"].buffer(4) for w in self.car_lines] + [shapely.LineString(d["p"][:, :2]).buffer(1.5) for d in self.decks if len(d["p"]) > 1])
        tot = 0
        for t in self.su.h:
            if t in self.su.fixed:
                continue
            e, n = OE + t[0] * TILE, ON + t[1] * TILE
            cell = shapely.box(e, n, e + TILE, n + TILE)
            r = np.random.default_rng((t[0] + 1000) * 7919 + t[1])
            for area, per, big in ((beds.buffer(2).intersection(cell), 55, 1.0), (scree.intersection(cell), 90, 0.8)):
                k = int(area.area / per)
                if k < 1:
                    continue
                xy = np.column_stack([r.uniform(e, e + TILE, k * int(TILE * TILE / area.area + 2)), r.uniform(n, n + TILE, k * int(TILE * TILE / area.area + 2))])
                xy = xy[shapely.contains_xy(area, *xy.T)][:min(k, 420)]
                xy = xy[~shapely.contains_xy(keep, *xy.T)]
                if not len(xy):
                    continue
                size = np.clip(r.pareto(2.2, len(xy)) * 0.35 + 0.28, 0.28, 2.6) * big
                z = self.su.z(*xy.T)
                for (x, y), q, s in zip(xy, z, size):
                    self.boulders[t].append((x - OE, q - OH - s * 0.25, ON - y, s))
                tot += len(xy)
        print("massi", tot)

    # --- tutto ---
    def run(self):
        self.letto()
        diga(self)
        for k, w, l in self.chains(lambda w: w["g"].get("bridge", "no") != "no" and w["id"] not in REG["salti"]["osm"]):
            self.ponte(k, w, l)
        salti(self)
        print("ponti", len(self.decks), flush=True)
        def tunnel(w):
            g = w["g"]
            return g.get("tunnel", "no") not in ("no", "building_passage", "culvert") and (w["k"] in CARS or w["k"] == "rail" and g.get("railway") == "rail") and not w["l"].intersects(shapely.box(2704250, 1113500, 2705750, 1114500).buffer(-5) if w["k"] != "trunk" else shapely.Point(0, 0))
        tubes = list(self.chains(tunnel))
        motorway = [l for k, _, l in tubes if k in ("trunk", "trunk_link")]
        for k, w, l in tubes:
            # la galleria autostradale e i suoi rami non si percorrono: se ne fa solo l'imbocco, dai capi che escono all'aperto
            others = [q for q in motorway if q is not l and q.distance(l) < 1.5]
            if k in ("trunk", "trunk_link") and (l.length > 2000 or any(q.length > 2000 for q in others)):
                for way in (l, shapely.reverse(l)):
                    if all(q.distance(shapely.Point(way.coords[0])) > 1.5 for q in others):
                        self.galleria(k, w, way, closed=True)
            else:
                self.galleria(k, w, l)
        self.binari()
        self.muri_osm()
        self.parapetti()
        self.massi()
        self.su.stitch()  # il letto stradale puo' aver mosso i nodi sul confine con la citta'
        self.su.border()

    def save(self):
        OUT.mkdir(parents=True, exist_ok=True)
        for f in OUT.glob("*.pkl"):
            f.unlink()
        tris = defaultdict(int)
        for t, a in self.su.h.items():
            if t in self.su.fixed:
                continue
            groups = {}
            for k, m in self.mesh.get(t, {}).items():
                d = m.done()
                if d:
                    d["pos"] = to_local(d["pos"])
                    d["normal"] = np.stack([d["normal"][:, 0], d["normal"][:, 2], -d["normal"][:, 1]], -1)
                    groups[k] = d
                    tris[k] += len(d["idx"])
            hl = sorted(self.holes.get(t, ()))
            pickle.dump({"h": a, "level": self.su.level[t], "ang": self.su.ang[t], "maglie": groups, "fori": np.array([r * TILE + c for c, r in hl], np.uint16), "massi": np.array(self.boulders.get(t, []), np.float32).reshape(-1, 4)},
                        open(OUT / f"{t[0]}_{t[1]}.pkl", "wb"))
        L = lambda a: np.round(np.column_stack([a[:, 0] - OE, a[:, 2] - OH, ON - a[:, 1]]), 2).tolist()
        json.dump({"gallerie": [{"p": L(d["p"][:: 2] if len(d["p"]) % 2 else np.vstack([d["p"][::2], d["p"][-1:]])), "w": round(d["hw"], 2), "h": round(d["top"], 2)} for d in self.tubes],
                   "ponti": [{"p": L(d["p"]), "w": round(d["w"], 2), "k": d["k"]} for d in self.decks],
                   "carreggiate": [{"p": [[round(x - OE, 1), round(ON - y, 1)] for x, y in np.array(w["l"].coords)[:, :2]], "w": round(float(self.width(w["l"], w["k"], w["g"])), 1), "k": w["k"]} for w in self.car_lines]}, open(OUT / "opere.json", "w"))
        print("triangoli", dict(tris))


def wall_of(ring):
    return ring[1][1]


if __name__ == "__main__":
    o = Opere()
    o.run()
    o.save()
    print("cartella", OUT, folder(0, 5).name)
