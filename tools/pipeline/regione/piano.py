"""Piano dell'espansione: quali tasselli da 250 m sono dettagliati, quali da 1, 4 e 16 km fanno da paesaggio.

I tasselli dettagliati seguono le strade carrabili dentro la zona di `regione.json`; gli indici sono quelli di tutto il gioco
(origine 2705000 / 1114000), cosi' la citta' gia' esistente e l'espansione combaciano senza conversioni.
"""
import json
import pickle
import sys
from functools import lru_cache
from pathlib import Path

import shapely

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import OE, ON, RAW, TILE  # noqa: E402

REG = json.loads((Path(__file__).resolve().parents[1] / "regione.json").read_text())
CITY = json.loads((Path(__file__).resolve().parents[1] / "config.json").read_text())["area"]
CARS = {"trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link", "residential",
        "unclassified", "living_street", "service", "motorway", "motorway_link"}
ZONE = shapely.Polygon(REG["zona"])
KM = 1000


def in_city(e, n):
    return CITY["eMin"] <= e < CITY["eMax"] and CITY["nMin"] <= n < CITY["nMax"]


@lru_cache(1)
def osm_raw():
    return pickle.load(open(RAW / "osm.pkl", "rb"))


@lru_cache(1)
def fine():
    """Angoli sud-ovest (e, n) dei tasselli dettagliati, citta' esclusa."""
    nodes, ways, _ = osm_raw()
    near = []
    for refs, g in ways.values():
        # le gallerie di montagna hanno bisogno del monte che le copre; l'Autostrasse sotto Locarno no: passa sotto la citta' e resta chiusa
        if g.get("highway") not in CARS or (g.get("tunnel") == "yes" and g["highway"] in ("trunk", "trunk_link", "service")):
            continue
        p = [nodes[i][:2] for i in refs if i in nodes]
        line = shapely.LineString(p).intersection(ZONE) if len(p) > 1 else None
        if line is not None and not line.is_empty:
            near.append(line.buffer(REG["bordo"]))
    b = shapely.union_all(near)
    shapely.prepare(b)
    e0, n0, e1, n1 = (int(v // TILE) * TILE for v in b.bounds)
    return [(e, n) for e in range(e0, e1 + 1, TILE) for n in range(n0, n1 + 1, TILE)
            if not in_city(e, n) and b.intersects(shapely.box(e, n, e + TILE, n + TILE))]


@lru_cache(1)
def blocks():
    """Blocchi da 1 km con almeno un tassello dettagliato."""
    return sorted({(e // KM * KM, n // KM * KM) for e, n in fine()})


@lru_cache(1)
def coarse(reach=2100):
    """Tasselli da 1 km del paesaggio vicino: tutto cio' che sta entro `reach` metri da un tassello dettagliato o dalla citta'."""
    box = shapely.union_all([shapely.box(e, n, e + TILE, n + TILE) for e, n in fine()] + [shapely.box(CITY["eMin"], CITY["nMin"], CITY["eMax"], CITY["nMax"])]).buffer(reach, quad_segs=4)
    shapely.prepare(box)
    e0, n0, e1, n1 = (int(v // KM) * KM for v in box.bounds)
    return [(e, n) for e in range(e0, e1 + 1, KM) for n in range(n0, n1 + 1, KM) if box.intersects(shapely.box(e, n, e + KM, n + KM))]


if __name__ == "__main__":
    print("tasselli", len(fine()), "blocchi", len(blocks()), "paesaggio 1 km", len(coarse()), (OE, ON))
