"""Divide i dati vettoriali dell'espansione: edifici per chilometro, poi OSM, swissTLM3D ed edifici per ogni blocco da 1 km.

I file scritti in data/raw/blocchi/<km> sono quelli che i moduli della citta' leggono dalla propria cache.
"""
import json
import pickle
import sys
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import shapely

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import RAW  # noqa: E402
from parse_buildings import records  # noqa: E402
from piano import blocks, fine, osm_raw  # noqa: E402

KMDIR = RAW / "edifici_km"
PAD = 150


def sheet(f):
    out = defaultdict(list)
    for rec in records(f):
        t = rec["roof"] + rec["wall"] + rec["ground"]
        if t:
            p = np.concatenate(t)
            c = (p.min(0) + p.max(0)) / 2
            rec["c"] = (float(c[0]), float(c[1]))
            out[int(c[0] // 1000), int(c[1] // 1000)].append(rec)
    return dict(out)


def buildings():
    if KMDIR.exists():
        return
    km = defaultdict(dict)
    with ProcessPoolExecutor(4) as ex:
        for part in ex.map(sheet, sorted((RAW / "edifici").glob("*.zip"), key=lambda f: -f.stat().st_size)):
            for k, v in part.items():
                km[k].update({r["id"]: r for r in v})  # un edificio a cavallo di due fogli compare in entrambi
    KMDIR.mkdir()
    for (e, n), v in km.items():
        pickle.dump(sorted(v.values(), key=lambda r: r["id"]), open(KMDIR / f"{e}-{n}.pkl", "wb"))
    print("edifici", sum(len(v) for v in km.values()), "chilometri", len(km), flush=True)


def osm_shapes():
    """Punti e linee come li legge la citta', con gli anelli esterni dei multipoligoni."""
    nodes, ways, rels = osm_raw()
    pts = [((x, y), g) for x, y, g in nodes.values() if g]
    byid = {i: [nodes[k][:2] for k in refs if k in nodes] for i, (refs, g) in ways.items()}
    out = [(byid[i], g) for i, (_, g) in ways.items() if g and len(byid[i]) > 1]
    for members, g in rels.values():
        lines = [shapely.LineString(byid[r]) for t, r, role in members if t == "way" and role == "outer" and len(byid.get(r, ())) > 1]
        for poly in shapely.polygonize(lines).geoms if lines else []:
            out.append((list(poly.exterior.coords), g))
    return pts, out


def main():
    (RAW / "tasselli.json").write_text(json.dumps(fine()))
    buildings()
    pts, ways = osm_shapes()
    P = np.array([p for p, _ in pts])
    WB = np.array([(*np.min(p, 0), *np.max(p, 0)) for p, _ in ways])
    lines = [shapely.LineString(p) for p, _ in ways]
    tlm = pickle.load(open(RAW / "tlm.pkl", "rb"))
    trees = {k: shapely.STRtree([g for g, _ in v]) for k, v in tlm.items()}
    for e, n in blocks():
        d = RAW / "blocchi" / f"{e // 1000}-{n // 1000}"
        if (d / "buildings.pkl").exists():
            continue
        d.mkdir(parents=True, exist_ok=True)
        b = (e - PAD, n - PAD, e + 1000 + PAD, n + 1000 + PAD)
        box = shapely.box(*b)
        near = np.flatnonzero((P[:, 0] > b[0]) & (P[:, 0] < b[2]) & (P[:, 1] > b[1]) & (P[:, 1] < b[3]))
        cross = [i for i in np.flatnonzero((WB[:, 0] < b[2]) & (WB[:, 2] > b[0]) & (WB[:, 1] < b[3]) & (WB[:, 3] > b[1])) if lines[i].intersects(box)]
        pickle.dump(([pts[i] for i in near], [ways[i] for i in cross]), open(d / "osm.pkl", "wb"))
        pickle.dump({k: [tlm[k][i] for i in sorted(trees[k].query(box, predicate="intersects"))] for k in tlm}, open(d / "tlm.pkl", "wb"))
        rec = []
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                f = KMDIR / f"{e // 1000 + i}-{n // 1000 + j}.pkl"
                if f.exists():
                    rec += [r for r in pickle.load(open(f, "rb")) if e - 120 < r["c"][0] < e + 1120 and n - 120 < r["c"][1] < n + 1120]
        pickle.dump(sorted(rec, key=lambda r: r["id"]), open(d / "buildings.pkl", "wb"))
        print(d.name, "punti", len(near), "linee", len(cross), "edifici", len(rec), flush=True)


if __name__ == "__main__":
    main()
