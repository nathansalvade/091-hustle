"""Arredo urbano, muri, fermate e posti auto da OpenStreetMap; gli oggetti si posano sul terreno."""
import json
import pickle
from collections import defaultdict

import numpy as np
import shapely
from scipy import ndimage as ndi

import osm
from common import AREA, CACHE, OE, OH, ON, OUT, game_ground
from ground import BOX, CARS, burn, road_list
from streets import RANK, STONE as COBBLES, Streets, key

NODES = [("amenity", "bench", "bench"), ("highway", "street_lamp", "lamp"), ("amenity", "waste_basket", "bin"),
         ("amenity", "fountain", "fountain"), ("amenity", "drinking_water", "tap"), ("barrier", "bollard", "bollard"),
         ("highway", "bus_stop", "stop"), ("highway", "traffic_signals", "signal"), ("man_made", "flagpole", "flag"),
         ("amenity", "post_box", "post"), ("emergency", "fire_hydrant", "hydrant"), ("amenity", "bicycle_parking", "rack"), ("amenity", "bicycle_rental", "bikes"),
         ("amenity", "vending_machine", "meter"), ("amenity", "charging_station", "charger"), ("amenity", "recycling", "recycling"), ("advertising", "billboard", "billboard"),
         ("amenity", "motorcycle_parking", "rack")]
HEIGHT = {"wall": 1.1, "retaining_wall": 0.9, "city_wall": 2.0, "fence": 1.2, "hedge": 1.3, "guard_rail": 0.7}


def main():
    ground = game_ground()
    foot = np.load(CACHE / "roofz.npy") > 0
    s = np.load(CACHE / "surf.npz")
    pts, ways = osm.load()
    roads = [r for r in road_list() if r["kind"] in CARS and not r["under"]]
    if not roads:
        json.dump({k: {} if k in ("props", "signs") else [] for k in ("props", "walls", "cars", "rails", "labels", "signs", "plates", "stalls")}, open(OUT / "props.json", "w"))
        return
    tree = shapely.STRtree([r["line"] for r in roads])
    dist, ix = ndi.distance_transform_edt(foot | s["lake"], return_indices=True)
    droad, ixr = ndi.distance_transform_edt(foot | s["lake"] | s["carriage"], return_indices=True)
    out = {}
    cell = lambda p: (min(max(int((AREA["nMax"] - p[1]) * 4), 0), foot.shape[0] - 1), min(max(int((p[0] - AREA["eMin"]) * 4), 0), foot.shape[1] - 1))
    for p, g in pts:
        if not BOX.contains(shapely.Point(p)):
            continue
        kind = next((o for k, v, o in NODES if g.get(k) == v), None)
        if not kind or (kind == "meter" and g.get("vending") != "parking_tickets") or (kind == "stop" and g.get("public_transport") == "stop_position"):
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
    extra = pickle.load(open(CACHE / "streets.pkl", "rb"))
    local = lambda p, u: [round(float(p[0]) - OE, 2), round(ground(*p) - OH, 2), round(ON - float(p[1]), 2), round(float(np.arctan2(-u[0], u[1])), 2)]
    ok = lambda p: BOX.buffer(-2).contains(shapely.Point(p)) and droad[cell(p)] < 1
    # pensiline dove OSM dice che la fermata e' coperta
    covered = [p for p, g in pts if g.get("highway") == "bus_stop" and g.get("shelter") == "yes"]
    covered += [tuple(np.mean(p, 0)) for p, g in ways if g.get("shelter_type") == "public_transport"]
    for p in covered:
        near = roads[tree.nearest(shapely.Point(p))]["line"]
        s0 = near.project(shapely.Point(p))
        a, b = (np.array(near.interpolate(max(0, s0 + k)).coords[0]) for k in (-1, 1))
        u = (b - a) / max(np.hypot(*(b - a)), 1e-6)
        v = np.array([-u[1], u[0]]) * (1 if (np.array(p) - a) @ [-u[1], u[0]] > 0 else -1)
        for back in (0.9, 1.5, 2.2, 3.0):  # arretrata dal cordolo quanto basta a stare tutta fuori dalla strada
            q = np.array(p) + v * back
            if all(ok(q + u * i + v * j) for i in (-1.9, 0, 1.9) for j in (-0.7, 0.8)):
                if all(np.hypot(q[0] - OE - o[0], ON - q[1] - o[2]) > 9 for o in out.get("shelter", [])):
                    out.setdefault("shelter", []).append(local(q, v))
                break
    # lampioni: OSM ne segna solo una parte; lungo le strade illuminate senza lampioni noti si completano ogni 27 m
    known = [(o[0] + OE, ON - o[2]) for o in out.setdefault("lamp", [])]
    st_walk = np.load(CACHE / "surf.npz")["walk"]
    for r in roads:
        if RANK[r["kind"]] < 1 or r["tags"].get("lit") == "no" or r["kind"] == "trunk" or r["name"] == "" or r["surface"] in COBBLES:
            continue
        L = r["line"].length
        n = int(L // 27)
        for i in range(n):
            c, u = Streets.frame(r["line"], (i + 0.5) * L / n)
            v = np.array([-u[1], u[0]]) * (1 if i % 2 or r["w"] < 6 else -1)
            for off in (0.45, 0.8, 1.2):
                q = c + v * (r["w"] / 2 + off)
                if ok(q) and st_walk[cell(q)] and min((np.hypot(q[0] - x, q[1] - y) for x, y in known), default=99) > 21:
                    known.append(tuple(q))
                    out["lamp"].append(local(q, v))
                    break
    signs = defaultdict(list)
    for kind, p, u, _ in extra["signs"]:
        for push in (0, 0.3, 0.6):
            q = p + np.array([u[1], -u[0]]) * push
            if ok(q) and all(np.hypot(q[0] - OE - o[0], ON - q[1] - o[2]) > 0.9 for l in signs.values() for o in l):
                signs[kind].append(local(q, u))
                break
    # i semafori stanno alla linea di arresto; quelli di OSM solo dove la linea non e' stata ricostruita
    lights = signs.pop("semaforo", [])
    out["signal"] = lights + [o for o in out.get("signal", []) if all(np.hypot(o[0] - q[0], o[2] - q[2]) > 25 for q in lights)]
    # targhe delle vie: agli angoli dove si incontrano nomi diversi
    plates, nodes = [], defaultdict(dict)
    for r in roads:
        if not r["name"]:
            continue
        for i, q in enumerate(r["p"]):
            o = r["p"][i + 1] if i + 1 < len(r["p"]) else r["p"][i - 1]
            d = np.subtract(o, q)
            nodes[key(q)].setdefault(r["name"], (d / max(np.hypot(*d), 1e-6), r["w"]))
    for q, names in nodes.items():
        if len(names) < 2 or not BOX.contains(shapely.Point(q)):
            continue
        (n1, (d1, w1)), (n2, (d2, w2)) = list(names.items())[:2]
        if abs(d1 @ d2) > 0.9:
            continue
        best = None
        for s1 in (1, -1):
            for s2 in (1, -1):
                for m in (0.7, 1.1, 1.6):
                    # angolo fra i due cordoli
                    A = np.array([[-d1[1], d1[0]], [-d2[1], d2[0]]])
                    p = np.array(q) + np.linalg.solve(A, [s1 * (w1 / 2 + m), s2 * (w2 / 2 + m)])
                    if ok(p) and st_walk[cell(p)] and np.hypot(*(p - q)) < 16:
                        best = p
                        break
                if best is not None:
                    break
            if best is not None:
                break
        if best is not None and all(np.hypot(best[0] - OE - o[0], ON - best[1] - o[2]) > 25 for o in plates):
            x, y, z, _ = local(best, d1)
            plates.append([x, y, z, n1, round(float(np.arctan2(d1[1], d1[0])), 2), n2, round(float(np.arctan2(d2[1], d2[0])), 2)])
    stalls = [local(p, u) for p, u, _ in extra["stalls"] if BOX.buffer(-3).contains(shapely.Point(p)) and dist[cell(p)] < 1]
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
    json.dump({"props": out, "walls": walls, "cars": cars, "rails": rails, "labels": labels, "signs": signs, "plates": plates, "stalls": stalls}, open(OUT / "props.json", "w"),
              separators=(",", ":"), ensure_ascii=False)
    print({k: len(v) for k, v in out.items()}, "muri", len(walls), "posti auto", len(cars), "binari", len(rails), [l[0] for l in labels],
          {k: len(v) for k, v in signs.items()}, "targhe", len(plates), "stalli", len(stalls))


if __name__ == "__main__":
    main()
