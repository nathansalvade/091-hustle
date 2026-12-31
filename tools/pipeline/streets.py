"""Rete stradale vettoriale: carreggiate, marciapiedi, cordoli, segnaletica orizzontale e verticale.

Tutto nasce dai dati OSM (corsie, sensi unici, limiti, stop, precedenze, passaggi pedonali, parcheggi) e dalle impronte
di swissBUILDINGS3D. Sono approssimati: larghezza dei marciapiedi, posizione esatta degli stalli, tombini e rappezzi.
"""
import pickle
from collections import defaultdict
from functools import lru_cache

import numpy as np
import shapely
import shapely.ops

import osm
from common import AREA, BLOCK, CACHE, CFG

BOX = shapely.box(AREA["eMin"], AREA["nMin"], AREA["eMax"], AREA["nMax"])
WIDTH = {"trunk": 8, "trunk_link": 5, "primary": 7, "secondary": 6.5, "tertiary": 6, "residential": 5.5, "unclassified": 5,
         "living_street": 5, "service": 3.6, "pedestrian": 4, "footway": 2, "cycleway": 2.4, "steps": 2.2, "path": 1.5,
         "track": 2.5}
RANK = {"trunk": 6, "trunk_link": 5, "primary": 5, "secondary": 4, "tertiary": 3, "residential": 2, "unclassified": 2, "living_street": 1, "service": 0}
CARS = set(RANK)
STONE = {"sett", "unhewn_cobblestone", "cobblestone", "paving_stones", "pebblestone", "stone"}
TLM_WIDTH = {8: 10, 20: 8, 9: 6, 21: 5, 10: 4, 11: 3}
if BLOCK:
    # Nell'espansione le classi swissTLM3D prendono la larghezza media della loro fascia: una «strada da 4 m» va da 4,2 a 6,2 m.
    WIDTH |= {"primary_link": 5, "secondary_link": 5, "tertiary_link": 5, "motorway": 8, "motorway_link": 5}
    RANK |= {"primary_link": 4, "secondary_link": 3, "tertiary_link": 3, "motorway": 6, "motorway_link": 5}
    CARS = set(RANK)
    TLM_REGION = {**TLM_WIDTH, 9: 6.6, 10: 5.2, 11: 3.5}
    CITY = shapely.box(CFG["area"]["eMin"], CFG["area"]["nMin"], CFG["area"]["eMax"], CFG["area"]["nMax"])
WALK = 1.9  # larghezza dei marciapiedi quando OSM non la indica
WHITE, YELLOW, BLUE, MANHOLE, PATCH, DRAIN = range(6)


def num(v, default):
    try:
        return float(str(v).split()[0].replace("m", ""))
    except (ValueError, IndexError):
        return default


@lru_cache(1)
def road_list():
    """Strade OSM; la larghezza viene da OSM, dalle corsie o dalla classe swissTLM3D piu' vicina."""
    tlm = pickle.load(open(CACHE / "tlm.pkl", "rb"))["TLM_STRASSE"]
    lines = [g for g, r in tlm if r["OBJEKTART"] in TLM_WIDTH]
    widths = [TLM_WIDTH[r["OBJEKTART"]] for g, r in tlm if r["OBJEKTART"] in TLM_WIDTH]
    tlm_kind = [r["OBJEKTART"] for g, r in tlm if r["OBJEKTART"] in TLM_WIDTH]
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
                if BLOCK and not line.intersects(CITY):  # le vie che entrano in citta' tengono la larghezza che hanno la'
                    w = TLM_REGION[int(tlm_kind[k])]
            if g.get("oneway") == "yes" and h not in ("primary", "trunk"):
                w = min(w, 4.5)
            if "lanes" in g:
                w = max(w, num(g["lanes"], 1) * 3.1)
        w = num(g.get("width"), w)
        out.append({"p": p, "line": line, "w": w, "kind": h, "name": g.get("name", ""), "oneway": g.get("oneway", ""),
                    "under": under, "surface": g.get("surface", ""), "tags": g})
    return out


def parts(g, area=0.0):
    return [q for q in getattr(g, "geoms", [g]) if q.geom_type == "Polygon" and q.area > area]


def lines_of(g):
    if g is None or g.is_empty:
        return []
    if g.geom_type in ("LineString", "LinearRing"):
        return [g]
    return [q for k in getattr(g, "geoms", []) for q in lines_of(k)]


def footprints():
    out = []
    for r in pickle.load(open(CACHE / "buildings.pkl", "rb")):
        if r["attr"].get("OBJEKTART") in ("Flugdach", "Mauer gross"):
            continue
        t = [shapely.Polygon(q[:, :2]) for q in (r["ground"] or r["roof"])]
        t = [q.buffer(0.02) for q in t if q.area > 1e-3]
        if t:
            out.append(shapely.union_all(t))
    return shapely.union_all(out)


def rounded(g, r):
    """Raccordi curvi agli angoli rientranti, come i cordoli degli incroci."""
    return g.buffer(r, quad_segs=6).buffer(-r, quad_segs=6)


def key(p):
    return round(p[0], 2), round(p[1], 2)


class Streets:
    def __init__(self, lake):
        pts, ways = osm.load()
        self.pts, self.ways = pts, ways
        # nell'espansione i ponti sono impalcati veri (regione/opere.py): sul terreno non si dipinge nulla
        self.roads = [r for r in road_list() if not r["under"] and not (BLOCK and r["tags"].get("bridge", "no") != "no")]
        self.car = [r for r in self.roads if r["kind"] in CARS]
        self.bld = footprints()
        poly = lambda f: shapely.union_all([q for q in (osm.polygon(p) for p, g in ways if f(g)) if q is not None] or [shapely.Polygon()])
        near = BOX.buffer(30)
        band = lambda rs, extra=0.0: shapely.union_all([r["line"].buffer(r["w"] / 2 + extra, quad_segs=5) for r in rs] or [shapely.Polygon()])
        paved = [r for r in self.car if r["surface"] not in STONE]
        main = [r for r in paved if r["kind"] not in ("service", "living_street")]
        wall = self.bld.buffer(0.9)
        self.main = rounded(band(main).difference(wall), 4).difference(self.bld.buffer(0.6)).intersection(near)
        self.side = band([r for r in paved if r["kind"] in ("service", "living_street")]).difference(self.bld).intersection(near)
        carriage = rounded(self.main.union(self.side), 1.5).difference(self.bld).union(self.main)
        self.parking = poly(lambda g: g.get("amenity") == "parking" and g.get("parking", "surface") in ("surface", "street_side", "lane")
                            and num(g.get("layer"), 0) == 0).difference(self.bld).intersection(near)
        self.stone = shapely.union_all([band([r for r in self.roads if r["surface"] in STONE or (r["kind"] in ("pedestrian", "living_street") and not r["surface"])]),
                                        poly(lambda g: g.get("highway") == "pedestrian" and g.get("surface", "sett") in STONE)]).difference(self.bld).intersection(near)
        self.carriage = carriage.difference(self.stone.difference(self.main)).buffer(-0.05).buffer(0.05)
        self.stone = self.stone.difference(self.carriage)
        rail = shapely.union_all([shapely.LineString(p).buffer(1.9) for p, g in ways if g.get("railway") in ("rail", "funicular") and g.get("tunnel") != "yes" and num(g.get("layer"), 0) >= 0])
        self.rail = rail
        self.lawn = poly(lambda g: g.get("landuse") in ("grass", "meadow", "flowerbed", "village_green", "forest", "vineyard", "orchard")
                         or g.get("leisure") == "garden" or g.get("natural") in ("grassland", "scrub", "wood"))
        self.crossings = [(p, g) for p, g in pts if g.get("highway") == "crossing" and BOX.contains(shapely.Point(p))
                          and g.get("crossing") not in ("unmarked", "informal", "no") and g.get("crossing:markings") != "no"]
        self.walk = self._walks(main, lake)
        self.paved = shapely.union_all([poly(lambda g: g.get("highway") in ("pedestrian", "footway") or g.get("place") == "square"),
                                        band([r for r in self.roads if r["kind"] in ("footway", "cycleway", "steps", "pedestrian")])]).intersection(near)
        self.wall_near, self.roadway = self.bld.buffer(0.15), self.carriage.buffer(-0.1)
        for g in (self.carriage, self.wall_near, self.roadway):
            shapely.prepare(g)
        self.degree = defaultdict(list)
        for r in self.car:
            if r["kind"] == "service":
                continue
            for i, q in enumerate(r["p"]):
                self.degree[key(q)] += [r] * (1 if i in (0, len(r["p"]) - 1) else 2)
        self.quads, self.signs, self.stalls, self.zebra = [], [], [], []

    # ---- marciapiedi ----
    def _walks(self, main, lake):
        strips = []
        for r in main:
            g = r["tags"]
            both, s = g.get("sidewalk:both"), g.get("sidewalk")
            side = {"left": True, "right": True}
            if s in ("no", "none", "left", "right"):
                side = {"left": s == "left", "right": s == "right"}
            if both:
                side = dict.fromkeys(side, both != "no")
            for k in side:
                if f"sidewalk:{k}" in g:
                    side[k] = g[f"sidewalk:{k}"] != "no"
            if r["kind"] in ("trunk", "motorway"):
                continue
            if BLOCK and not any(k.startswith("sidewalk") for k in g):
                # senza indicazioni di OSM: in paese due lati sulle vie principali e uno su quelle residenziali, in montagna nessuno
                town = AREA["nMin"] < 1116000 and r["line"].centroid.distance(self.bld) < 25
                side = {"left": town and RANK[r["kind"]] >= 3, "right": town and (RANK[r["kind"]] >= 3 or r["w"] >= 5)}
            for k, sign in (("left", 1), ("right", -1)):
                if side[k]:
                    strips.append(r["line"].buffer(sign * (r["w"] / 2 + WALK), single_sided=True, quad_segs=5))
        for r in self.roads:
            if r["tags"].get("footway") == "sidewalk":
                strips.append(r["line"].buffer(1.0, quad_segs=5))
        w = rounded(shapely.union_all(strips), 1.2)
        # lo spazio stretto fra marciapiede e facciate e' lastricato anche nella realta'
        w = w.union(self.main.buffer(4.6).intersection(self.bld.buffer(2.4)).intersection(w.buffer(2.6)))
        w = w.difference(shapely.union_all([self.carriage, self.parking, self.stone, self.bld, self.rail, lake.buffer(0.3)]))
        # scale e passaggi restano a livello del terreno
        w = w.difference(shapely.union_all([r["line"].buffer(r["w"] / 2) for r in self.roads if r["kind"] == "steps"]))
        w = w.buffer(-0.4).buffer(0.4, quad_segs=4).intersection(w)
        w = shapely.union_all(parts(w, 4)).simplify(0.04)
        self.kerb = shapely.union_all([self.carriage, self.parking])
        self.kerb_near = self.kerb.buffer(0.12)
        shapely.prepare(self.kerb_near)
        return w.intersection(BOX)

    def lift(self, xy):
        """Rialzo del marciapiede: 11 cm, 2,5 cm davanti ai passaggi pedonali e agli accessi carrabili."""
        xy = np.asarray(xy, float).reshape(-1, 2)
        if not len(xy):
            return np.zeros(0)
        p, zone = shapely.points(xy), shapely.box(*xy.min(0) - 3, *xy.max(0) + 3)
        side, stone = self.side.intersection(zone), self.stone.intersection(zone)
        low = [shapely.Point(p) for p, _ in self.crossings]
        k = np.clip((shapely.distance(p, shapely.MultiPoint(low)) - self._half(p)) / 1.3, 0, 1) if low else np.ones(len(p))
        if not side.is_empty:
            k = np.minimum(k, np.clip((shapely.distance(p, side) - 0.2) / 1.3, 0, 1))
        if not stone.is_empty:
            k = np.minimum(k, np.clip(shapely.distance(p, stone), 0, 1))
        k = k * k * (3 - 2 * k)
        return 0.025 + 0.085 * k

    @lru_cache(1)
    def _cross_tree(self):
        c = [shapely.Point(p) for p, _ in self.crossings]
        lines = shapely.STRtree([r["line"] for r in self.car])
        w = np.array([self.car[lines.nearest(q)]["w"] for q in c])
        return shapely.STRtree(c), w

    def _half(self, p):
        """Mezza carreggiata al passaggio piu' vicino, piu' la larghezza delle strisce."""
        t, w = self._cross_tree()
        return w[t.nearest(p)] / 2 + 2.3

    # ---- utilita' per la segnaletica ----
    def quad(self, c, u, half_l, half_w, col, step=1.0):
        c, u = np.asarray(c, float), np.asarray(u, float)
        v = np.array([-u[1], u[0]])
        k, m = max(1, int(np.ceil(half_l * 2 / step))), max(1, int(np.ceil(half_w * 2 / step)))
        for i in range(k):
            a0, a1 = -half_l + 2 * half_l * i / k, -half_l + 2 * half_l * (i + 1) / k
            for j in range(m):
                b0, b1 = -half_w + 2 * half_w * j / m, -half_w + 2 * half_w * (j + 1) / m
                self.quads.append(([c + u * a0 + v * b0, c + u * a1 + v * b0, c + u * a1 + v * b1, c + u * a0 + v * b1], col))

    def stroke(self, pts, width, col):
        for a, b in zip(pts[:-1], pts[1:]):
            a, b = np.asarray(a, float), np.asarray(b, float)
            l = np.hypot(*(b - a))
            if l > 0.02:
                self.quad((a + b) / 2, (b - a) / l, l / 2, width / 2, col)

    def text(self, word, c, u, high, wide, thick, col):
        """Lettere dipinte a terra, lette da chi arriva nella direzione u."""
        F = {"S": [[(1, .9), (.8, 1), (.2, 1), (0, .85), (0, .65), (.2, .52), (.8, .48), (1, .35), (1, .15), (.8, 0), (.2, 0), (0, .1)]],
             "T": [[(0, 1), (1, 1)], [(.5, 1), (.5, 0)]], "O": [[(.2, 0), (0, .2), (0, .8), (.2, 1), (.8, 1), (1, .8), (1, .2), (.8, 0), (.2, 0)]],
             "P": [[(0, 0), (0, 1), (.8, 1), (1, .85), (1, .6), (.8, .48), (0, .48)]], "B": [[(0, 0), (0, 1), (.75, 1), (.95, .85), (.95, .65), (.75, .52), (0, .52)], [(.75, .52), (1, .38), (1, .15), (.8, 0), (0, 0)]],
             "U": [[(0, 1), (0, .2), (.2, 0), (.8, 0), (1, .2), (1, 1)]], "3": [[(0, .95), (.2, 1), (.8, 1), (1, .85), (1, .65), (.8, .52), (.35, .52)], [(.8, .52), (1, .38), (1, .15), (.8, 0), (.2, 0), (0, .06)]]}
        F["0"] = F["O"]
        c, u = np.asarray(c, float), np.asarray(u, float)
        r = np.array([u[1], -u[0]])  # destra di chi guida
        n, gap = len(word), wide * 0.45
        total = n * wide + (n - 1) * gap
        for i, ch in enumerate(word):
            x0 = -total / 2 + i * (wide + gap)
            for s in F[ch]:
                self.stroke([c + r * (x0 + a * wide) + u * (b - 0.5) * high for a, b in s], thick, col)

    def span(self, p, u, near=None, reach=14):
        """Estremi della carreggiata lungo la perpendicolare in p: (sinistra, destra) come distanze da p."""
        v, t = np.array([-u[1], u[0]]), np.arange(0, reach, 0.08)
        out = []
        for sg in (1, -1):
            inside = shapely.contains_xy(self.carriage, p[0] + v[0] * sg * t, p[1] + v[1] * sg * t)
            if not inside[:4].any():
                return (near or 5) / 2, (near or 5) / 2
            k = int(np.argmax(inside))
            gone = np.flatnonzero(~inside[k:])
            out.append(t[k + gone[0]] if len(gone) else reach)
        return tuple(out)

    @staticmethod
    def frame(line, s):
        a, b = np.array(line.interpolate(max(0, s - 0.8)).coords[0]), np.array(line.interpolate(min(line.length, s + 0.8)).coords[0])
        return np.array(line.interpolate(s).coords[0]), (b - a) / max(np.hypot(*(b - a)), 1e-6)

    # ---- segnaletica ----
    def markings(self):
        self._zebra()
        self._yield()
        self._centre()
        self._cycle()
        self._buses()
        self._stalls()
        self._wear()
        self._speed()
        if not self.quads:
            return np.zeros((0, 4, 2)), np.zeros(0, np.uint8)
        keep = [(q, c) for q, c in self.quads if BOX.contains(shapely.Point(np.mean(q, 0)))]
        # niente vernice sotto le case o fuori dalle superfici carrabili
        ok = shapely.union_all([self.carriage, self.parking, self.stone]).buffer(0.4)
        shapely.prepare(ok)
        good = shapely.contains(ok, shapely.points([np.mean(q, 0) for q, _ in keep]))
        keep = [k for k, g in zip(keep, good) if g]
        return np.array([q for q, _ in keep]).reshape(-1, 4, 2), np.array([c for _, c in keep], np.uint8)

    def _zebra(self):
        tree = shapely.STRtree([r["line"] for r in self.car])
        done, doubles = [], 0
        if not self.car:
            return
        for p, g in self.crossings:
            q = shapely.Point(p)
            r = self.car[tree.nearest(q)]
            if r["line"].distance(q) > 1.5 or r["kind"] == "service" or r["surface"] in STONE:
                continue
            c, u = self.frame(r["line"], r["line"].project(q))
            left, right = self.span(np.array(p), u, r["w"], 12)
            v = np.array([-u[1], u[0]])
            n = max(3, int((left + right - 0.3) // 1.0))
            mid = np.array(p) + v * (left - right) / 2
            # OSM segna a volte due volte lo stesso passaggio: conta l'ingombro delle strisce, non la distanza fra i punti
            area = shapely.Polygon([mid + v * a * n / 2 + u * b * 2.2 for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
            if any(area.intersects(z) for z in done):
                doubles += 1
                continue
            done.append(area)
            for i in range(n):
                self.quad(mid + v * (i - (n - 1) / 2), u, 2.0, 0.25, YELLOW)
            self.zebra.append((np.array(p), u, left, right))
            # segnale 4.11 sulle strade principali, uno per senso di marcia
            if RANK[r["kind"]] >= 3 or num(r["tags"].get("maxspeed"), 50) >= 50:
                for s in (1, -1):
                    if s < 0 and r["oneway"] == "yes":
                        continue
                    d = right if s > 0 else left
                    self.sign("pedoni", np.array(p) - v * s * (d + 0.45) - u * s * 2.6, u * s)
        print("strisce pedonali", len(self.zebra), "doppie tolte", doubles)

    def sign(self, kind, at, u, text=""):
        """Segnale verticale: `u` e' il senso di marcia di chi lo legge."""
        q = shapely.Point(at)
        if BOX.contains(q) and not self.wall_near.contains(q) and not self.roadway.contains(q):
            self.signs.append((kind, np.asarray(at, float), np.asarray(u, float), text))

    def _approach(self, p, g):
        """Strada e senso di marcia di chi incontra uno stop o una precedenza."""
        for r in self.car:
            idx = [i for i, q in enumerate(r["p"]) if key(q) == key(p)]
            if not idx:
                continue
            s, L = r["line"].project(shapely.Point(p)), r["line"].length
            d = g.get("direction")
            back = d == "backward" if d in ("forward", "backward") else (s < L / 2 and r["oneway"] != "yes")
            # distanza dall'incrocio davanti a chi arriva
            ends = [r["line"].project(shapely.Point(q)) for q in r["p"] if len(self.degree[key(q)]) >= 3]
            ahead = [abs(e - s) for e in ends if (e <= s + 0.1 if back else e >= s - 0.1)]
            return r, s, back, min(ahead, default=99)
        return None

    def _yield(self):
        self.stops = []
        for p, g in self.pts:
            kind = g.get("highway")
            if kind not in ("give_way", "stop", "traffic_signals") or not BOX.contains(shapely.Point(p)):
                continue
            a = self._approach(p, g)
            if not a:
                continue
            r, s, back, ahead = a
            if kind == "traffic_signals" and (ahead < 1.0 or g.get("direction") not in ("forward", "backward")) and r["oneway"] != "yes":
                continue  # semaforo sull'incrocio stesso: non si sa quale ramo ferma
            sgn = -1 if back else 1
            # mai dentro la carreggiata che si incrocia, ne' sulle strisce
            if ahead < 40:
                j = s + sgn * ahead
                cross = max([o["w"] / 2 for o in self.degree[key(r["line"].interpolate(np.clip(j, 0, r["line"].length)).coords[0])] if o is not r and o["name"] != r["name"]] or [2.5])
                s = j - sgn * max(ahead, cross + 0.9)
            for z, _, _, _ in self.zebra:
                q = shapely.Point(z)
                if r["line"].distance(q) < 1 and -2.9 < (r["line"].project(q) - s) * sgn < 3.5:
                    s = r["line"].project(q) - sgn * 3.2
            if not 0 <= s <= r["line"].length:
                continue
            c, u = self.frame(r["line"], s)
            u = u * sgn
            # dove due carreggiate confluiscono conta solo quella di chi arriva
            left, right = (min(x, r["w"] / 2 + 0.6) for x in self.span(c, u, r["w"], 10))
            v = np.array([-u[1], u[0]])
            two = r["oneway"] not in ("yes", "-1")
            lo, hi = -right + 0.2, (-0.15 if two else left - 0.2)
            if two and "lanes:forward" in r["tags"]:
                lw = r["w"] / max(1, num(r["tags"].get("lanes"), 2))
                hi = -right + lw * num(r["tags"].get("lanes:backward" if back else "lanes:forward"), 1) - 0.15
            if hi - lo < 1.2:
                continue
            mid, half = c + v * (lo + hi) / 2, (hi - lo) / 2
            self.stops.append((c, u))
            if kind == "give_way":
                n = max(2, int((hi - lo) // 0.9))
                for i in range(n):
                    a = mid + v * (i - (n - 1) / 2) * (hi - lo) / n
                    self.quads.append(([a + v * 0.28, a - v * 0.28, a - u * 0.7, a - u * 0.7], WHITE))
                self.sign("precedenza", c - v * (right + 0.45) - u * 0.4, u)
            else:
                self.quad(mid, u, 0.25, half, WHITE)
                if kind == "stop":
                    self.text("STOP", mid - u * 2.6, u, 1.7, min(0.42, half * 0.3), 0.13, WHITE)
                    self.sign("stop", c - v * (right + 0.45) - u * 0.4, u)
                else:
                    self.sign("semaforo", c - v * (right + 0.5) - u * 0.3, u)

    def _centre(self):
        """Linee direttive tratteggiate, di sicurezza continue vicino a incroci e strisce, divisioni di corsia."""
        zones = shapely.STRtree([shapely.Point(z[0]) for z in self.zebra] or [shapely.Point(0, 0)])
        halts = shapely.STRtree([shapely.Point(c) for c, _ in self.stops] or [shapely.Point(0, 0)])
        for r in self.car:
            t, w, L = r["tags"], r["w"], r["line"].length
            if t.get("lane_markings") == "no" or r["surface"] in STONE or RANK[r["kind"]] < 2:
                continue
            two = r["oneway"] not in ("yes", "-1")
            n = int(num(t.get("lanes"), 2 if two and w >= 5.5 else 1))
            if n < 2 or w < 2.6 * n or (RANK[r["kind"]] == 2 and "lane_markings" not in t and num(t.get("maxspeed"), 50) < 50):
                continue
            nb = 0 if not two else int(num(t.get("lanes:backward"), n - num(t.get("lanes:forward"), n - n // 2)))
            lw = w / n
            joints = []  # tratti dentro gli incroci con strade di pari o maggior rango
            for q in r["p"]:
                o = self.degree[key(q)]
                if len(o) >= 3:
                    big = [k["w"] / 2 for k in o if k is not r and (RANK[k["kind"]] >= RANK[r["kind"]] and k["name"] != r["name"])]
                    if big:
                        joints.append((r["line"].project(shapely.Point(q)), max(big) + 1.2))
            for k in range(1, n):
                off = w / 2 - k * lw
                safe = two and k == nb
                s = 1.5
                while s < L - 1.5:
                    p, u = self.frame(r["line"], s)
                    v = np.array([-u[1], u[0]])
                    q = shapely.Point(p)
                    if any(abs(s - j) < d for j, d in joints) or zones.geometries[zones.nearest(q)].distance(q) < 2.4:
                        s += 0.75
                        continue
                    solid = safe and RANK[r["kind"]] >= 3 and (any(abs(s - j) < d + 14 for j, d in joints) or zones.geometries[zones.nearest(q)].distance(q) < 11 or halts.geometries[halts.nearest(q)].distance(q) < 12)
                    solid = solid or (not safe and any(abs(s - j) < d + 16 for j, d in joints))
                    if solid:
                        self.quad(p + v * off, u, 0.52, 0.075, WHITE, 2)
                        s += 1.0
                    else:
                        self.quad(p + v * off, u, 1.5, 0.06, WHITE)
                        s += 6
            # frecce di corsia, solo dove OSM le descrive
            for tag, back in (("turn:lanes:forward", False), ("turn:lanes:backward", True), ("turn:lanes", False)):
                if tag not in t or L < 12:
                    continue
                lanes = t[tag].split("|")
                for s in (L - 9, L - 26):
                    s = L - s if back else s
                    if not 2 < s < L - 2:
                        continue
                    p, u = self.frame(r["line"], s)
                    u = -u if back else u
                    v = np.array([-u[1], u[0]])
                    left = -w / 2 + (n if not two else nb if back else n - nb) * lw  # bordo sinistro delle corsie di chi arriva
                    for i, m in enumerate(lanes):
                        c = p + v * (left - (i + 0.5) * lw)
                        self._arrow(c, u, m.split(";"))

    def _arrow(self, c, u, moves):
        v = np.array([-u[1], u[0]])
        self.quad(c - u * 0.9, u, 1.1, 0.075, WHITE)
        head = lambda a, d: self.quads.append(([a + np.array([-d[1], d[0]]) * 0.32, a - np.array([-d[1], d[0]]) * 0.32, a + d * 0.95, a + d * 0.95], WHITE))
        for m in moves:
            if m in ("through", "none", ""):
                self.quad(c + u * 0.6, u, 0.5, 0.075, WHITE)
                head(c + u * 1.1, u)
            else:
                s = 1 if "left" in m else -1
                self.stroke([c + u * 0.1, c + u * 0.65 + v * s * 0.18, c + u * 0.8 + v * s * 0.45], 0.15, WHITE)
                head(c + u * 0.8 + v * s * 0.42, v * s)

    def _cycle(self):
        """Corsie ciclabili: linea gialla tratteggiata (consultiva) o continua (esclusiva)."""
        for r in self.car:
            t = r["tags"]
            for side, sgn in (("left", 1), ("right", -1)):
                k = t.get(f"cycleway:{side}") or t.get("cycleway:both") or (t.get("cycleway") if side == "right" or r["oneway"] != "yes" else None)
                if k != "lane" or r["w"] < 5:
                    continue
                solid = "exclusive" in (t.get(f"cycleway:{side}:lane", ""), t.get("cycleway:both:lane", ""))
                s, n = 2.0, 0
                while s < r["line"].length - 2:
                    p, u = self.frame(r["line"], s)
                    v = np.array([-u[1], u[0]])
                    self.quad(p + v * sgn * (r["w"] / 2 - 1.35), u, 0.52 if solid else 0.5, 0.06, YELLOW, 2)
                    if n % 24 == 6:
                        self._bike(p + v * sgn * (r["w"] / 2 - 0.68), u if sgn < 0 or r["oneway"] == "yes" else -u)
                    s += 1.0 if solid else 2.0
                    n += 1

    def _bike(self, c, u):
        r = np.array([u[1], -u[0]])
        at = lambda x, y: c + r * x + u * y
        ring = lambda x, y: [at(x + 0.2 * np.cos(a), y + 0.34 * np.sin(a)) for a in np.linspace(0, 2 * np.pi, 9)]
        for pts in (ring(-0.3, 0), ring(0.3, 0), [at(-0.3, 0), at(-0.1, 0.5), at(0.18, 0.5), at(0.3, 0)], [at(-0.1, 0.5), at(0.02, 0), at(0.18, 0.5)], [at(0.18, 0.5), at(0.14, 0.72), at(0.27, 0.74)]):
            self.stroke(pts, 0.06, YELLOW)

    def _buses(self):
        """Fermate: zigzag giallo lungo il cordolo e scritta BUS."""
        cars = [r for r in self.car if RANK[r["kind"]] >= 2 and r["surface"] not in STONE]
        tree = shapely.STRtree([r["line"] for r in cars])
        self.bays = []
        if not cars:
            return
        for p, g in self.pts:
            if g.get("highway") != "bus_stop" or g.get("public_transport") == "stop_position" or not BOX.contains(shapely.Point(p)):
                continue
            q = shapely.Point(p)
            r = cars[tree.nearest(q)]
            if r["line"].distance(q) > r["w"] / 2 + 6 or r["line"].length < 16:
                continue
            s = np.clip(r["line"].project(q), 7, r["line"].length - 7)
            c, u = self.frame(r["line"], s)
            v = np.array([-u[1], u[0]])
            if (np.array(p) - c) @ v > 0:
                u, v = -u, -v  # la fermata sta a destra di chi guida
            if any(np.hypot(*(c - z[0])) < 9.5 for z in self.zebra) or any(np.hypot(*(c - b)) < 14 for b, _ in self.bays):
                continue
            _, right = self.span(c, u, r["w"])
            zig = [c - v * (right - (0.35 if i % 2 else 2.35)) + u * (i * 2.0 - 6) for i in range(7)]
            self.stroke(zig, 0.12, YELLOW)
            self.text("BUS", c - v * (right - 1.35) - u * 8.2, u, 1.5, 0.36, 0.12, YELLOW)
            self.bays.append((c, u))

    def _stalls(self):
        """Stalli: in linea lungo la strada, a pettine nei piazzali. Bianchi, come nelle zone a pagamento."""
        rng = np.random.default_rng(5)
        roads = shapely.STRtree([r["line"] for r in self.car])
        solid = self.bld.buffer(0.3)
        shapely.prepare(solid)
        for p, g in self.ways:
            if g.get("amenity") != "parking" or g.get("parking", "surface") not in ("surface", "street_side", "lane") or num(g.get("layer"), 0) != 0:
                continue
            poly = osm.polygon(p)
            if poly is None or poly.area < 9 or not BOX.contains(poly):
                continue
            for part in parts(poly, 9):
                mr = np.asarray(part.minimum_rotated_rectangle.exterior.coords)
                e = [mr[1] - mr[0], mr[2] - mr[1]]
                a, b = (e[0], e[1]) if np.hypot(*e[0]) >= np.hypot(*e[1]) else (e[1], e[0])
                L, D = np.hypot(*a), np.hypot(*b)
                u, v, o = a / L, b / D, (mr[0] + mr[2]) / 2
                if D < 1.6:
                    continue
                if D < 3.4:
                    rows, size = [(0.0, 5.4, D)], "linea"
                elif D < 8.5:
                    rows, size = [(0.0, 2.5, min(D, 5.2))], "pettine"
                else:
                    # file da 5 m con corsie da 6 m, addossate ai bordi
                    size, rows, y = "pettine", [], -D / 2 + 2.5
                    while y < D / 2 - 2.4:
                        rows.append((y, 2.5, 5.0))
                        y += 11 if len(rows) % 2 else 5
                inner = part.buffer(0.25).difference(solid)
                for y, pitch, depth in rows:
                    n = int((L - 0.2) // pitch)
                    for i in range(n + 1):
                        c = o + u * (i - n / 2) * pitch + v * y
                        edge = shapely.LineString([c - v * depth / 2, c + v * depth / 2])
                        if inner.contains(edge):
                            self.quad(c, v, depth / 2, 0.05, WHITE)
                        if i == n:
                            continue
                        m = c + u * pitch / 2
                        box = shapely.Polygon([m - u * pitch / 2 - v * depth / 2, m + u * pitch / 2 - v * depth / 2, m + u * pitch / 2 + v * depth / 2, m - u * pitch / 2 + v * depth / 2])
                        if not inner.contains(box.buffer(-0.3)):
                            continue
                        if size == "linea":  # solo il lato verso la strada
                            near = roads.geometries[roads.nearest(shapely.Point(m))]
                            t = np.array(near.interpolate(near.project(shapely.Point(m))).coords[0]) - m
                            sg = 1 if t @ v > 0 else -1
                            self.quad(m + v * sg * depth / 2, u, pitch / 2, 0.05, WHITE)
                            head = u if sg < 0 else -u  # si parcheggia nel senso di marcia, a destra
                            head = head if rng.random() < 0.94 else -head
                        else:
                            head = v if rng.random() < 0.5 else -v
                        self.stalls.append((m, head, g.get("access", "yes")))

    def _wear(self):
        """Tombini, caditoie lungo il cordolo e rappezzi: sparsi in modo riproducibile."""
        rng = np.random.default_rng(12)
        for r in self.car:
            if r["surface"] in STONE or RANK[r["kind"]] < 1:
                continue
            L, s = r["line"].length, rng.uniform(5, 20)
            while s < L - 4:
                c, u = self.frame(r["line"], s)
                v = np.array([-u[1], u[0]])
                x = rng.random()
                if x < 0.42:
                    self.quads.append((self._square(c + v * rng.choice([-1, 1]) * r["w"] * 0.24, u, 0.34, 0.34), MANHOLE))
                elif x < 0.62 and r["w"] > 4:
                    a, b = rng.uniform(1.2, 4.5), rng.uniform(0.35, 0.95)
                    self.quad(c + v * rng.uniform(-0.3, 0.3) * r["w"], u, a, b, PATCH)
                elif x < 0.7 and r["w"] > 4:  # scavo trasversale
                    left, right = self.span(c, u, r["w"], 8)
                    self.quad(c + v * (left - right) / 2, v, (left + right) / 2 - 0.05, 0.4, PATCH)
                left, right = self.span(c + u * 2, u, r["w"], 8)
                for d in (left - 0.24, -(right - 0.24)):
                    if rng.random() < 0.5:
                        self.quads.append((self._square(c + u * 2 + v * d, u, 0.27, 0.17), DRAIN))
                s += rng.uniform(13, 34)

    @staticmethod
    def _square(c, u, a, b):
        v = np.array([-u[1], u[0]])
        return [c - u * a - v * b, c + u * a - v * b, c + u * a + v * b, c - u * a + v * b]

    def _speed(self):
        """Limiti dove cambiano, divieti d'accesso in fondo ai sensi unici."""
        ends = defaultdict(list)
        for r in self.car:
            if r["kind"] in ("service",) or r["line"].length < 8:
                continue
            for back in (False, True):
                ends[key(r["p"][-1 if back else 0])].append((r, back))
        for k, rs in ends.items():
            lim = {id(r): num(r["tags"].get("maxspeed"), 0) for r, _ in rs}
            for r, back in rs:
                enter = 7.0 if r["line"].length > 16 else r["line"].length / 2
                c, u = self.frame(r["line"], r["line"].length - enter if back else enter)
                u = -u if back else u  # u entra nella strada
                v = np.array([-u[1], u[0]])
                left, right = self.span(c, u, r["w"], 9)
                wrong = (r["oneway"] == "yes" and back) or (r["oneway"] == "-1" and not back)
                if wrong:
                    if len(self.degree[k]) >= 3:
                        self.sign("divieto", c - v * (right + 0.4), u)
                        if r["w"] > 5:
                            self.sign("divieto", c + v * (left + 0.4), u)
                    continue
                m = lim[id(r)]
                if m and len(rs) > 1 and any(x and x != m for i, x in lim.items() if i != id(r)):
                    self.sign("zona30" if m == 30 else "incontro" if m == 20 else f"limite{int(m)}", c - v * (right + 0.4), u)
                    if m == 30 and r["surface"] not in STONE:
                        self.text("30", c + u * 3 - (v * r["w"] / 4 if r["oneway"] != "yes" else 0), u, 1.6, 0.45, 0.13, WHITE)
                elif r["oneway"] == "yes" and len(self.degree[k]) >= 3 and r["line"].length > 25:
                    self.sign("sensounico", c - v * (right + 0.4), u)
