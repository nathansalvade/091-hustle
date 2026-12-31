"""Lettura dell'estratto OpenStreetMap in coordinate LV95."""
import pickle
import xml.etree.ElementTree as ET
from functools import lru_cache

import pyproj
import shapely

from common import BLOCK, CACHE, RAW


@lru_cache(1)
def load():
    if BLOCK:
        return pickle.load(open(CACHE / "osm.pkl", "rb"))
    t = pyproj.Transformer.from_crs(4326, 2056, always_xy=True)
    root = ET.parse(RAW / "osm.xml").getroot()
    nodes, pts = {}, []
    raw = list(root.iter("node"))
    xs, ys = t.transform([float(n.get("lon")) for n in raw], [float(n.get("lat")) for n in raw])
    for n, x, y in zip(raw, xs, ys):
        nodes[n.get("id")] = (x, y)
        g = {k.get("k"): k.get("v") for k in n.findall("tag")}
        if g:
            pts.append(((x, y), g))
    ways, byid = [], {}
    for w in root.iter("way"):
        g = {k.get("k"): k.get("v") for k in w.findall("tag")}
        p = [nodes[k.get("ref")] for k in w.findall("nd") if k.get("ref") in nodes]
        if len(p) > 1:
            byid[w.get("id")] = p
            if g:
                ways.append((p, g))
    # multipoligoni: si usano solo gli anelli esterni chiusi
    for r in root.iter("relation"):
        g = {k.get("k"): k.get("v") for k in r.findall("tag")}
        if g.get("type") != "multipolygon":
            continue
        lines = [shapely.LineString(byid[m.get("ref")]) for m in r.findall("member")
                 if m.get("role") == "outer" and m.get("ref") in byid]
        for poly in shapely.polygonize(lines).geoms if lines else []:
            ways.append((list(poly.exterior.coords), g))
    return pts, ways


def polygon(p):
    return shapely.make_valid(shapely.Polygon(p)) if len(p) > 3 and p[0] == p[-1] else None
