"""Scarica i dati dell'espansione: OSM a riquadri, swissALTI3D, swissSURFACE3D Raster, SWISSIMAGE, swissBUILDINGS3D, swissTLM3D.

Uso: python tools/pipeline/regione/scarica.py [osm|vettori|raster]   (senza argomenti: tutto)
Come per la citta', un file che manca ferma lo script: nessun dato viene sostituito.
"""
import json
import pickle
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from pathlib import Path

import pyproj

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import RAW  # noqa: E402
from download import STAC, asset, fetch  # noqa: E402

REG = json.loads((Path(__file__).resolve().parents[1] / "regione.json").read_text())
OSM = RAW / "osm"


def osm_box(b):
    f = OSM / ("_".join(f"{x:.4f}" for x in b) + ".xml")
    if f.exists():
        return
    try:
        fetch("https://api.openstreetmap.org/api/0.6/map?bbox=" + ",".join(f"{x:.4f}" for x in b), f)
    except urllib.error.HTTPError as e:
        if e.code != 400:
            raise
        x, y = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2  # troppi nodi: si divide in quattro
        for q in ((b[0], b[1], x, y), (x, b[1], b[2], y), (b[0], y, x, b[3]), (x, y, b[2], b[3])):
            osm_box(q)


def osm_read(f):
    nodes, ways, rels = {}, {}, {}
    for el in ET.parse(f).getroot():
        g = {k.get("k"): k.get("v") for k in el.findall("tag")}
        if el.tag == "node":
            nodes[int(el.get("id"))] = (float(el.get("lon")), float(el.get("lat")), g)
        elif el.tag == "way":
            ways[int(el.get("id"))] = ([int(k.get("ref")) for k in el.findall("nd")], g)
        elif el.tag == "relation" and g.get("type") == "multipolygon":
            rels[int(el.get("id"))] = ([(m.get("type"), int(m.get("ref")), m.get("role")) for m in el.findall("member")], g)
    return nodes, ways, rels


def osm():
    OSM.mkdir(parents=True, exist_ok=True)
    l0, b0, l1, b1 = REG["osmBbox"]
    boxes = [(l0 + i * 0.03, b0 + j * 0.025, l0 + (i + 1) * 0.03, b0 + (j + 1) * 0.025)
             for i in range(round((l1 - l0) / 0.03)) for j in range(round((b1 - b0) / 0.025))]
    with ThreadPoolExecutor(3) as ex:
        list(ex.map(osm_box, boxes))
    nodes, ways, rels = {}, {}, {}
    with ProcessPoolExecutor(4) as ex:
        for n, w, r in ex.map(osm_read, sorted(OSM.glob("*.xml"))):
            nodes.update(n)
            ways.update(w)
            rels.update(r)
    t = pyproj.Transformer.from_crs(4326, 2056, always_xy=True)
    k = list(nodes)
    xs, ys = t.transform([nodes[i][0] for i in k], [nodes[i][1] for i in k])
    nodes = {i: (x, y, nodes[i][2]) for i, x, y in zip(k, xs, ys)}
    pickle.dump((nodes, ways, rels), open(RAW / "osm.pkl", "wb"))
    print("OSM: nodi", len(nodes), "linee", len(ways))


def items(collection):
    """Per ogni foglio o chilometro, l'indirizzo dell'edizione piu' recente."""
    t = pyproj.Transformer.from_crs(2056, 4326, always_xy=True)
    e0, n0, e1, n1 = REG["stacBbox"]
    (a, b), (c, d) = t.transform(e0, n0), t.transform(e1, n1)
    url, out = f"{STAC}{collection}/items?bbox={a},{b},{c},{d}&limit=100", {}
    while url:
        with urllib.request.urlopen(url, timeout=90) as r:
            page = json.load(r)
        for i in page["features"]:
            _, year, sheet = i["id"].rsplit("_", 2)
            if year.isdigit() and int(year) > out.get(sheet, (0,))[0]:
                out[sheet] = (int(year), [x["href"] for x in i["assets"].values()])
        url = next((x["href"] for x in page["links"] if x["rel"] == "next"), None)
    return out


def grab(jobs):
    """jobs: (indirizzo, cartella). Otto scaricamenti insieme."""
    def one(j):
        j[1].mkdir(parents=True, exist_ok=True)
        return fetch(j[0], j[1] / j[0].rsplit("/", 1)[1])
    with ThreadPoolExecutor(8) as ex:
        n = sum(1 for _ in ex.map(one, jobs))
    print("file", n, flush=True)


def vectors():
    s = [next(h for h in hs if h.endswith(".citygml.zip")) for y, hs in items("swissbuildings3d_3_0").values() if y >= 2024 and any(h.endswith(".citygml.zip") for h in hs)]
    grab([(h, RAW / "edifici") for h in s])
    print(fetch(asset("swisstlm3d", "swisstlm3d_2026-02", ".gdb.zip"), RAW / "swisstlm3d_2026-02_2056_5728.gdb.zip"))


def raster():
    from piano import blocks, coarse
    pad = {(e // 1000 + i, n // 1000 + j) for e, n in blocks() for i in (-1, 0, 1) for j in (-1, 0, 1)}
    near, wide = {f"{e}-{n}" for e, n in pad}, {f"{e // 1000}-{n // 1000}" for e, n in coarse()}
    core = {f"{e // 1000}-{n // 1000}" for e, n in blocks()}
    jobs = []
    for coll, suffix, want in (("swissalti3d", "_0.5_2056_5728.tif", near), ("swissalti3d", "_2_2056_5728.tif", wide), ("swisssurface3d-raster", "_0.5_2056_5728.tif", wide | near),
                               ("swissimage-dop10", "_2_2056.tif", wide), ("swissimage-dop10", "_0.1_2056.tif", core)):
        have = items(coll)
        missing = want - set(have)
        if missing:
            print(coll, "chilometri senza dati (lago o fuori Svizzera):", len(missing), sorted(missing)[:6])
        folder = RAW / {"_0.5_2056_5728.tif": "dtm" if coll == "swissalti3d" else "dsm", "_2_2056_5728.tif": "dtm2", "_2_2056.tif": "orto2", "_0.1_2056.tif": "orto"}[suffix]
        jobs += [(next(h for h in have[k][1] if h.endswith(suffix)), folder) for k in sorted(want & set(have))]
    grab(jobs)


if __name__ == "__main__":
    what = sys.argv[1:] or ["osm", "vettori", "raster"]
    for k in what:
        {"osm": osm, "vettori": vectors, "raster": raster}[k]()
