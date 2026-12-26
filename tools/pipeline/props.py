"""Arredo urbano, muri, fermate e posti auto da OpenStreetMap; gli oggetti si posano sul terreno."""
import json

import numpy as np
import shapely
from scipy import ndimage as ndi

import osm
from common import AREA, CACHE, OE, OH, ON, OUT, Grid, dtm
from ground import BOX, CARS, burn, road_list

NODES = [("amenity", "bench", "bench"), ("highway", "street_lamp", "lamp"), ("amenity", "waste_basket", "bin"),
         ("amenity", "fountain", "fountain"), ("amenity", "drinking_water", "tap"), ("barrier", "bollard", "bollard"),
         ("highway", "bus_stop", "stop"), ("highway", "traffic_signals", "signal"), ("man_made", "flagpole", "flag"),
         ("amenity", "post_box", "post"), ("emergency", "fire_hydrant", "hydrant")]
HEIGHT = {"wall": 1.1, "retaining_wall": 0.9, "city_wall": 2.0, "fence": 1.2, "hedge": 1.3, "guard_rail": 0.7}


def main():
    d = dtm()
    ground = Grid(np.load(CACHE / "ground.npy"), d.e0, d.n1, d.res)
    foot = np.load(CACHE / "roofz.npy") > 0
    s = np.load(CACHE / "surf.npz")
    pts, ways = osm.load()
    roads = [r for r in road_list() if r["kind"] in CARS and not r["under"]]
    tree = shapely.STRtree([r["line"] for r in roads])
    dist, ix = ndi.distance_transform_edt(foot | s["lake"], return_indices=True)
    droad, ixr = ndi.distance_transform_edt(foot | s["lake"] | s["carriage"], return_indices=True)
    out = {}
    cell = lambda p: (min(max(int((AREA["nMax"] - p[1]) * 4), 0), foot.shape[0] - 1), min(max(int((p[0] - AREA["eMin"]) * 4), 0), foot.shape[1] - 1))
    for p, g in pts:
        if not BOX.contains(shapely.Point(p)):
            continue
        kind = next((o for k, v, o in NODES if g.get(k) == v), None)
        if not kind or (kind == "stop" and g.get("public_transport") == "stop_position"):
            continue
        r, c = cell(p)
        q = p
        dd, ii = (dist, ix) if kind == "bollard" else (droad, ixr)
        if dd[r, c] > 12:
            continue  # piu' di 3 m dentro un ostacolo: posizione non utilizzabile
        if dd[r, c] > 0:
            q = (AREA["eMin"] + (ii[1][r, c] + 0.5) / 4, AREA["nMax"] - (ii[0][r, c] + 0.5) / 4)
        near = roads[tree.nearest(shapely.Point(p))]["line"]
        a = near.interpolate(near.project(shapely.Point(p))).coords[0]
        yaw = np.arctan2(a[0] - p[0], -(a[1] - p[1]))
        if g.get("direction", "").isdigit():
            yaw = np.pi - np.radians(float(g["direction"]))
        out.setdefault(kind, []).append([round(q[0] - OE, 2), round(ground(*q) - OH, 2), round(ON - q[1], 2), round(float(yaw), 2)])
    walls = []
    for p, g in ways:
        h = HEIGHT.get(g.get("barrier"))
        line = shapely.LineString(p)
        if not h or not line.intersects(BOX) or g.get("natural") == "water":
            continue
        try:
            h = min(3.0, float(g["height"]))
        except (KeyError, ValueError):
            pass
        q = shapely.segmentize(line.intersection(BOX), 2.0)
        for l in getattr(q, "geoms", [q]):
            c = np.asarray(l.coords)
            z = ground(c[:, 0], c[:, 1]) - OH
            walls.append({"k": g["barrier"], "h": h, "p": np.round(np.column_stack([c[:, 0] - OE, z, ON - c[:, 1]]), 2).tolist()})
    cars = []
    busy = ndi.distance_transform_edt(~(foot | s["lake"])) * 0.25
    for p, g in ways:
        poly = osm.polygon(p) if g.get("amenity") == "parking" else None
        if poly is None or g.get("parking") in ("underground", "multi-storey") or poly.area < 60 or not BOX.contains(poly):
            continue
        q = poly.representative_point()
        r, c = cell((q.x, q.y))
        if busy[r, c] < 2.5:
            continue
        mr = np.asarray(poly.minimum_rotated_rectangle.exterior.coords)
        e = max((mr[1] - mr[0], mr[2] - mr[1]), key=lambda v: np.hypot(*v))
        cars.append([round(q.x - OE, 2), round(ground(q.x, q.y) - OH, 2), round(ON - q.y, 2), round(float(np.arctan2(e[0], -e[1])), 2)])
    rails = [np.round(np.column_stack([np.array(p)[:, 0] - OE, ON - np.array(p)[:, 1]]), 2).tolist() for p, g in ways
             if g.get("railway") == "rail" and g.get("tunnel") != "yes" and shapely.LineString(p).intersects(BOX)]
    labels = [[g["name"], round(p[0] - OE, 1), round(ON - p[1], 1)] for p, g in pts if g.get("name") and BOX.contains(shapely.Point(p))
              and (g.get("tourism") in ("museum", "attraction") or g.get("amenity") in ("townhall", "theatre") or g.get("railway") == "station")]
    for p, g in ways:
        if g.get("name") and BOX.contains(shapely.Point(np.mean(p, 0))) and (g.get("amenity") == "place_of_worship" or g.get("historic") == "castle" or g["name"] in ("Castello Visconteo", "Giardini Pioda")):
            c = np.mean(p, 0)
            labels.append([g["name"], round(c[0] - OE, 1), round(ON - c[1], 1)])
    json.dump({"props": out, "walls": walls, "cars": cars, "rails": rails, "labels": labels}, open(OUT / "props.json", "w"),
              separators=(",", ":"), ensure_ascii=False)
    print({k: len(v) for k, v in out.items()}, "muri", len(walls), "posti auto", len(cars), "binari", len(rails), [l[0] for l in labels])


if __name__ == "__main__":
    main()
