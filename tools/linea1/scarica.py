"""Tracciato vero della linea 1 (Gordola - Locarno - Losone) dalle relazioni OpenStreetMap, nelle coordinate del gioco.

    python tools/linea1/scarica.py            scrive tools/linea1/tracciato.json

I dati sono (c) OpenStreetMap contributors, ODbL 1.0. Poi `node tools/linea1/posa.mjs` lo adatta alla sagoma dell'autobus.
"""
import json
import math
import pathlib
import urllib.request

HERE = pathlib.Path(__file__).parent
ROADS = json.loads((HERE.parents[1] / "public/data/map.json").read_text())["roads"]
VERSI = {"losone": 3136622, "gordola": 17909194}


def local(lat, lon):
    """WGS84 -> LV95 (formule approssimate di swisstopo, circa 1 m) -> metri dall'origine del gioco."""
    p, l = (lat * 3600 - 169028.66) / 1e4, (lon * 3600 - 26782.5) / 1e4
    e = 2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l**3
    n = 1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p**3
    return e - 2705000, 1114000 - n


NODES = {tuple(q) for r in ROADS for q in r["p"]}


def snap(p):
    """Lo stesso nodo nella mappa del gioco, che viene da una proiezione esatta."""
    q = min(NODES, key=lambda n: math.dist(n, p))
    return q if math.dist(q, p) < 1.2 else (round(p[0], 2), round(p[1], 2))


def width(a, b):
    """Larghezza, senso unico e nome della via della mappa che passa per il tratto (la mappa del gioco ha meno nodi)."""
    best, found, m, l = 1.5, None, ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), math.dist(a, b) or 1
    for r in ROADS:
        if r["u"] or r["k"] in ("footway", "path", "steps", "cycleway", "pedestrian"):
            continue
        for c, d in zip(r["p"], r["p"][1:]):
            k = math.dist(c, d)
            if k < 0.1 or abs((b[0] - a[0]) * (d[0] - c[0]) + (b[1] - a[1]) * (d[1] - c[1])) / k / l < 0.9:
                continue
            t = max(0, min(1, ((m[0] - c[0]) * (d[0] - c[0]) + (m[1] - c[1]) * (d[1] - c[1])) / k / k))
            q = math.dist(m, (c[0] + t * (d[0] - c[0]), c[1] + t * (d[1] - c[1])))
            if q < best:
                best, found = q, (r["w"], r["o"] in ("yes", "-1"), r["n"])
    return found


out = {}
for name, rel in VERSI.items():
    q = urllib.request.Request(f"https://api.openstreetmap.org/api/0.6/relation/{rel}/full.json", headers={"User-Agent": "strumento-mappa"})
    els = json.load(urllib.request.urlopen(q, timeout=60))["elements"]
    node = {e["id"]: e for e in els if e["type"] == "node"}
    way = {e["id"]: e for e in els if e["type"] == "way"}
    r = next(e for e in els if e["type"] == "relation" and e["id"] == rel)
    line, stops = [], []
    lines = [way[m["ref"]]["nodes"] for m in r["members"] if m["type"] == "way" and m["role"] == "" and m["ref"] in way]
    for i, w in enumerate(lines):
        after = lines[i + 1] if i + 1 < len(lines) else []
        if line and w[0] != line[-1] and w[-1] == line[-1] or not line and w[0] in after:
            w = w[::-1]
        line += w[1:] if line and w[0] == line[-1] else w
    for m in r["members"]:
        if m["type"] == "node" and m["ref"] in node and m["role"].startswith("platform"):
            n = node[m["ref"]]
            stops.append((n.get("tags", {}).get("name", "?"), *local(n["lat"], n["lon"])))
    p = [snap(local(node[i]["lat"], node[i]["lon"])) for i in line]
    # resta il tratto dentro la zona del gioco, con un punto oltre il bordo per parte
    inside = [i for i, (x, z) in enumerate(p) if abs(x) < 749 and abs(z) < 499]
    p = p[max(0, inside[0] - 1): inside[-1] + 2]
    p = [q for i, q in enumerate(p) if not i or math.dist(q, p[i - 1]) > 0.3]
    seg = [width(a, b) for a, b in zip(p, p[1:])]
    out[name] = {
        "punti": [[round(x, 2), round(z, 2)] for x, z in p],
        "strade": [[s[0], s[1], s[2]] if s else [6.2, False, ""] for s in seg],
        "fermate": [[n, round(x, 1), round(z, 1)] for n, x, z in stops if abs(x) < 745 and abs(z) < 495],
    }
    print(name, len(p), "punti,", sum(1 for s in seg if not s), "tratti non trovati nella mappa,", [s[0] for s in out[name]["fermate"]])
    print("  ", [(p[i], p[i + 1]) for i, s in enumerate(seg) if not s])
(HERE / "tracciato.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
