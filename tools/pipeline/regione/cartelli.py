"""Cartelli di inizio localita'. Dove OSM li segna sta la posizione vera; altrove si mettono dove la strada entra
nell'abitato, ricavato dalle sagome degli edifici: la posizione e' quindi verosimile, non rilevata."""
import glob
import xml.etree.ElementTree as ET

import numpy as np
import pyproj
import shapely
from common import OE, ON, RAW

T2056 = pyproj.Transformer.from_crs(4326, 2056, always_xy=True)
MAIN = {"primary", "secondary"}
KINDS = MAIN | {"tertiary", "unclassified", "residential"}


def known():
    """Cartelli segnati in OSM, in coordinate del gioco."""
    out = {}
    for f in glob.glob(str(RAW / "osm" / "*.xml")):
        for n in ET.parse(f).getroot().iter("node"):
            if any(t.get("k") == "traffic_sign" and "city_limit" in t.get("v") for t in n.iter("tag")):
                e, y = T2056.transform(float(n.get("lon")), float(n.get("lat")))
                out[n.get("id")] = (e - OE, ON - y)
    return list(out.values())


def signs(roads, foot, places, city):
    """Elenco di [x, z, verso, nome, 1 se strada principale]."""
    homes = [shapely.Polygon(np.reshape(r, (-1, 2)) / 2).buffer(0) for l in foot.values() for r in l if len(r) >= 6]
    built = shapely.union_all([h.buffer(38, quad_segs=2) for h in homes]).buffer(-12)
    tree = shapely.STRtree(homes)
    lines = [(k, w, shapely.LineString(np.reshape(p, (-1, 2)) / 2)) for k, w, _, t, b, p in roads if k in KINDS and not t and not b]
    ways = shapely.STRtree([q[2] for q in lines])
    towns = [(n, np.array([x, z])) for n, x, z, r in places if r >= 2]
    spots = np.array([p for _, p in towns])
    marks, out = known(), []

    def add(name, k, w, line, s, into):
        a, b = (np.array(line.interpolate(min(max(s + d, 0), line.length)).coords[0]) for d in (-3, 3))
        u = (b - a) / max(np.hypot(*(b - a)), 1e-6) * into
        right = np.array([-u[1], u[0]])
        for side in (0.8, 1.3, 2.0):
            q = (a + b) / 2 + right * (w / 2 + side)
            at = shapely.Point(q)
            if city.buffer(15).contains(at) or any(homes[i].distance(at) < 1 for i in tree.query(at.buffer(1))):
                continue
            if any(lines[i][2].distance(at) < lines[i][1] / 2 + 0.5 for i in ways.query(at.buffer(6))) or any(o[3] == name and np.hypot(o[0] - q[0], o[1] - q[1]) < 90 for o in out):
                continue
            out.append([round(float(q[0]), 2), round(float(q[1]), 2), round(float(np.arctan2(-u[0], -u[1])), 3), name, int(k in MAIN)])
            return

    done = set()
    for m in marks:
        d = np.hypot(*(spots - m).T)
        i = int(d.argmin())
        j = ways.nearest(shapely.Point(m))
        k, w, line = lines[j]
        if d[i] > 900 or line.distance(shapely.Point(m)) > 12:
            continue
        s = line.project(shapely.Point(m))
        t = [np.hypot(*(np.array(line.interpolate(min(max(s + e, 0), line.length)).coords[0]) - spots[i])) for e in (-8, 8)]
        add(towns[i][0], k, w, line, s, 1 if t[1] < t[0] else -1)
        done.add(towns[i][0])
    cells = shapely.get_parts(shapely.voronoi_polygons(shapely.MultiPoint(spots), extend_to=shapely.box(-4000, -24000, 9000, 3000)))
    for name, p in towns:
        if name in done or name == "Locarno":
            continue
        cell = next(c for c in cells if c.contains(shapely.Point(p)))
        part = [g for g in shapely.get_parts(built.intersection(cell).intersection(shapely.Point(p).buffer(1400))) if g.distance(shapely.Point(p)) < 60]
        if not part:
            continue
        area = shapely.Polygon(max(part, key=lambda g: g.area).exterior)
        edge = area.exterior
        mine = [q for q in lines if q[2].intersects(edge)]
        # nei paesi serviti da una strada di transito i cartelli stanno su quella, non sulle stradine dei monti
        through = [q for q in mine if q[0] in MAIN | {"tertiary"}]
        for k, w, line in through or [q for q in mine if q[0] == "unclassified"] or mine:
            for c in shapely.get_parts(line.intersection(edge)):
                s = line.project(shapely.Point(c.coords[0]))
                inside = [area.contains(line.interpolate(min(max(s + e, 0), line.length))) for e in (-12, 12)]
                if inside[0] != inside[1]:
                    add(name, k, w, line, s, 1 if inside[1] else -1)
    # uno per direzione: fra due vicini resta quello sulla strada piu' importante, poi il piu' lontano dal centro
    home, kept = dict(towns), []
    for o in sorted(out, key=lambda o: (-o[4], -np.hypot(*(home[o[3]] - o[:2])))):
        a = np.arctan2(*(home[o[3]] - o[:2]))
        if o[3] in done or all(abs(np.angle(np.exp(1j * (a - np.arctan2(*(home[q[3]] - q[:2])))))) > 1 for q in kept if q[3] == o[3]):
            kept.append(o)
    return kept
