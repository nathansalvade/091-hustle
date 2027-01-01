"""Un file per tassello, pronto per lo streaming del gioco. Uso: python impacchetta.py [tasselli|paesaggio|indice]

Formato: «R1», lunghezza dell'intestazione, intestazione JSON, dati binari compressi (deflate), immagini WebP cosi' come sono.
L'intestazione elenca le sezioni: nome, tipo, posizione e numero di elementi. Le quote sono differenze fra nodi vicini, cosi' si comprimono meglio.
"""
import io
import json
import pickle
import struct
import sys
import zlib
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import shapely
from scipy import ndimage as ndi
from PIL import Image

sys.path[:0] = [str(Path(__file__).resolve().parent), str(Path(__file__).resolve().parents[1])]
from common import OE, OH, ON, RAW, ROOT, TILE  # noqa: E402
from glb import linear  # noqa: E402
from piano import REG, osm_raw  # noqa: E402
from terreno import BLOCKS, folder, wanted  # noqa: E402

DEST = ROOT / "public" / "data" / "regione"
ALPHA_LINEAR = ("walls", "roofs", "trims", "muri", "strade", "metallo", "tubi", "case")


class Pacco:
    def __init__(self, **meta):
        self.meta, self.sec, self.raw, self.at, self.img = meta, [], [], 0, []

    def add(self, name, a):
        a = np.ascontiguousarray(a)
        pad = -self.at % 4
        self.raw.append(b"\0" * pad + a.tobytes())
        self.sec.append([name, a.dtype.str[1:], self.at + pad, a.size])
        self.at += pad + a.nbytes

    def mesh(self, name, m, uv_scale=100.0):
        """Posizioni a 16 bit attorno al centro, normali a 8, colori lineari, coordinate di facciata in centimetri."""
        p = m["pos"]
        lo, hi = p.min(0), p.max(0)
        c, s = (lo + hi) / 2, float(max((hi - lo).max() / 2, 0.01))
        q = np.round((p - c) / s * 32767).astype("<i2")
        n = np.round(np.asarray(m["normal"]) * 127).astype("i1")
        self.meta.setdefault("m", {})[name] = [round(float(x), 4) for x in (*c, s)]
        self.add(name + ".p", np.column_stack([q, np.zeros(len(q), "<i2")]).ravel())
        self.add(name + ".n", np.column_stack([n, np.zeros(len(n), "i1")]).ravel())
        if name != "urti":
            self.add(name + ".c", linear(m["color"]).ravel())
            uv = np.asarray(m["uv"], float)
            self.add(name + ".u", np.clip(np.round(uv * uv_scale), -32767, 32767).astype("<i2").ravel())
        self.add(name + ".i", m["idx"].astype("<u2" if len(p) < 65536 else "<u4").ravel())

    def write(self, f):
        body = zlib.compress(b"".join(self.raw), 9)
        off, blobs, img = 0, [], {}
        for name, b in self.img:
            img[name] = [off, len(b)]
            off += len(b)
            blobs.append(b)
        h = json.dumps({**self.meta, "s": self.sec, "z": len(body), "img": img}, separators=(",", ":"), ensure_ascii=False).encode()
        f.write_bytes(b"R1\0\0" + struct.pack("<I", len(h)) + h + body + b"".join(blobs))


def delta(a):
    """Differenza dal nodo a ovest, e per la prima colonna da quello a nord; aritmetica a 16 bit."""
    a = a.astype(np.int64)
    d = a.copy()
    d[:, 1:] -= a[:, :-1]
    d[1:, 0] -= a[:-1, 0]
    return (d & 0xFFFF).astype("<u2")


def dense(c, step):
    """Il terreno si alza solo dove la chioma e' continua: un albero isolato, da lontano, sembrerebbe uno scoglio."""
    cover = ndi.uniform_filter((c > 2.5).astype(np.float32), round(35 / step) | 1, mode="nearest")
    return np.clip((cover - 0.35) / 0.35, 0, 1)


def tetto(c):
    """Da lontano il bosco piu' alto si schiaccia: un salto di trenta metri al suo margine sembrerebbe una parete."""
    return np.where(c > 12, 12 + (c - 12) * 0.3, c)


def read_glb(f):
    b = f.read_bytes()
    n = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + n])
    data = b[20 + n + 8:]
    T = {5120: "i1", 5121: "u1", 5122: "<i2", 5123: "<u2", 5125: "<u4", 5126: "<f4"}
    C = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
    out = {}

    def acc(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        t, c = np.dtype(T[a["componentType"]]), C[a["type"]]
        st = v.get("byteStride", t.itemsize * c)
        raw = np.frombuffer(data, "u1", st * a["count"], v["byteOffset"]).reshape(a["count"], st)[:, :t.itemsize * c]
        return raw.copy().view(t).reshape(a["count"], c)
    for node in j.get("nodes", []):
        p = j["meshes"][node["mesh"]]["primitives"][0]
        at = p["attributes"]
        out[node["name"]] = {"c": node["translation"], "s": node["scale"][0], "p": acc(at["POSITION"]), "n": acc(at["NORMAL"]), "col": acc(at["COLOR_0"]), "uv": acc(at["TEXCOORD_0"]), "i": acc(p["indices"]).ravel()}
    return out


def tile(t):
    ix, iz = t
    src, w = folder(ix, iz), pickle.load(open(RAW / "opere" / f"{ix}_{iz}.pkl", "rb"))
    name = f"{ix}_{iz}"
    x0, z0 = ix * TILE, -(iz + 1) * TILE  # angolo nord-ovest in coordinate del gioco
    h = w["h"] - OH
    base = float(np.floor(h.min()) - 1)
    k = Pacco(b=base)
    k.add("h", delta(np.round((h - base) * 100)))
    level = np.where(w["level"] > 0, np.round((w["level"] - OH - base) * 100), 0)
    level = np.clip(level, 0, 65535)
    if (level > 0).sum() > 12:
        k.add("acqua", delta(level))
        k.add("corrente", w["ang"].astype("u1").ravel())
    if len(w["fori"]):
        k.add("fori", w["fori"])
    # chioma: altezza media della vegetazione ogni 5 m, per il bosco visto da lontano
    bx, bn = OE + ix * TILE, ON + iz * TILE
    chm = np.load(src.parent / "veg.npz")["chm"]
    e0, n1 = bx // 1000 * 1000, bn // 1000 * 1000 + 1000
    pad = np.pad(chm, 10, mode="edge")
    cs = np.pad(np.cumsum(np.cumsum(pad.astype(np.float64), 0), 1), ((1, 0), (1, 0)))
    c, r = ((bx - e0) * 2 + np.arange(51) * 10 + 10), ((n1 - bn - TILE) * 2 + np.arange(51) * 10 + 10)
    C, R = np.meshgrid(c, r)
    a, b_ = np.clip(R - 5, 0, pad.shape[0]), np.clip(R + 5, 0, pad.shape[0])
    l, rr = np.clip(C - 5, 0, pad.shape[1]), np.clip(C + 5, 0, pad.shape[1])
    mean = (cs[b_, rr] - cs[a, rr] - cs[b_, l] + cs[a, l]) / ((b_ - a) * (rr - l))
    k.add("chioma", np.clip(np.round(tetto(mean) * dense(mean, 5) * 5), 0, 255).astype("u1").ravel())
    # edifici
    f = src / "buildings" / f"{name}.glb"
    for g, m in read_glb(f).items():
        k.meta.setdefault("m", {})[g] = [round(float(x), 4) for x in (*m["c"], m["s"])]
        k.add(g + ".p", np.column_stack([m["p"], np.zeros(len(m["p"]), "<i2")]).astype("<i2").ravel())
        k.add(g + ".n", np.column_stack([m["n"], np.zeros(len(m["n"]), "i1")]).astype("i1").ravel())
        k.add(g + ".c", m["col"].ravel())
        if g != "roofs":
            k.add(g + ".u", np.clip(np.round(m["uv"] * 100), -32767, 32767).astype("<i2").ravel())
        k.add(g + ".i", m["i"])
    win = np.fromfile(src / "buildings" / f"{name}.win", "u1")
    if len(win):
        k.add("aperture", win)
    for g, m in w["maglie"].items():
        k.mesh(g, m)
    # marciapiedi e segnaletica
    f = src / "walks" / f"{name}.bin"
    raw = np.fromfile(f, "u1")
    if len(raw) > 12:
        k.add("marciapiedi", raw)
    s = np.load(src.parent / "segni.npz")
    if len(s["q"]):
        q = s["q"] - [bx, bn + TILE]
        q[..., 1] *= -1
        m = ((q.mean(1) >= 0) & (q.mean(1) < TILE)).all(1)
        # le strisce si posano sul terreno: niente dove c'e' un foro di galleria o dove passerebbero da un piano all'altro
        t_ = np.linspace(0, 1, 9)[:, None, None]
        along = np.linalg.norm(q[:, 1] - q[:, 0], axis=1) > np.linalg.norm(q[:, 2] - q[:, 1], axis=1)
        a_, b_ = np.where(along[:, None], (q[:, 0] + q[:, 3]) / 2, (q[:, 0] + q[:, 1]) / 2), np.where(along[:, None], (q[:, 1] + q[:, 2]) / 2, (q[:, 3] + q[:, 2]) / 2)
        line = np.concatenate([a_ + (b_ - a_) * t_, q.transpose(1, 0, 2)])
        cell = np.clip(np.floor(line).astype(int) + 1, 0, TILE + 2)
        node = np.clip(np.round(line).astype(int) + 1, 0, TILE + 2)
        step = np.abs(np.diff(h[node[:9, :, 1], node[:9, :, 0]], axis=0)).max(0)
        open_ = np.zeros((TILE + 3, TILE + 3), bool)
        open_[np.asarray(w["fori"], int) // TILE + 1, np.asarray(w["fori"], int) % TILE + 1] = True
        m &= (step < 0.45) & ~open_[cell[..., 1], cell[..., 0]].any(0)
        if m.any():
            k.add("segni", np.round(q[m] * 100).astype("<i2").ravel())
            k.add("segni_tipo", s["c"][m].astype("u1"))
    # alberi: niente tronchi sotto ponti e gallerie
    tr = np.fromfile(src / "trees.bin", "<f4").reshape(-1, 6)
    tr = tr[(tr[:, 0] >= x0) & (tr[:, 0] < x0 + TILE) & (tr[:, 2] >= z0) & (tr[:, 2] < z0 + TILE)]
    if len(tr):
        tr = tr[~shapely.contains_xy(CLEAR["area"], tr[:, 0], tr[:, 2])]
    if len(tr):
        k.add("alberi", np.column_stack([(tr[:, 0] - x0) * 100, (tr[:, 2] - z0) * 100]).astype("<u2").ravel())
        k.add("alberi_forma", np.column_stack([np.clip(tr[:, 3] * 5, 1, 255), np.clip(tr[:, 4] * 20, 1, 255), tr[:, 5]]).astype("u1").ravel())
    if len(w["massi"]):
        m = w["massi"]
        k.add("massi", m.astype("<f4").ravel())
    # arredo
    p = json.loads((src / "props.json").read_text())
    here = lambda x, z: x0 <= x < x0 + TILE and z0 <= z < z0 + TILE
    keep = {"props": {q: v2 for q, v in p["props"].items() if (v2 := [o for o in v if here(o[0], o[2])])}, "signs": {q: v2 for q, v in p["signs"].items() if (v2 := [o for o in v if here(o[0], o[2])])},
            "plates": [o for o in p["plates"] if here(o[0], o[2])], "stalls": [o for o in p["stalls"] if here(o[0], o[2]) and not CLEAR["transito"].contains(shapely.Point(o[0], o[2]))], "cars": [o for o in p["cars"] if here(o[0], o[2]) and CLEAR["area"].distance(shapely.Point(o[0], o[2])) > 1.2]}
    k.meta["arredo"] = {q: v for q, v in keep.items() if v}
    for suf, key in (("", "suolo"), ("_m", "m"), ("_n", "n"), ("_w", "w")):
        k.img.append((key, (src / "suolo" / f"{name}{suf}.webp").read_bytes()))
    # il tassello visto da lontano: la stessa foto del paesaggio attorno, alla stessa misura
    f = Image.open(RAW / "paesaggio" / "foto" / f"0_{e0}_{n1 - 1000}.jpg")
    q = f.width / 1000
    b = io.BytesIO()
    f.crop(tuple(round(v * q) for v in (bx - e0, n1 - bn - TILE, bx - e0 + TILE, n1 - bn))).save(b, "webp", quality=74, method=5)
    k.img.append(("foto", b.getvalue()))
    k.write(DEST / "t" / f"{name}.pak")
    return [ix, iz, base]


CLEAR = {}


def clear_init():
    o = json.loads((RAW / "opere" / "opere.json").read_text())
    line = lambda d: shapely.LineString([(p[0], p[2]) for p in d["p"]])
    CLEAR["area"] = shapely.union_all([line(d).buffer(d["w"] / 2 + 1.6) for d in o["ponti"]] + [line(d).buffer(0.1) for d in o["gallerie"]] + [
        # davanti agli imbocchi la carreggiata resta libera
        shapely.LineString([(a[0], a[2]), (a[0] + (a[0] - b[0]) * 6, a[2] + (a[2] - b[2]) * 6)]).buffer(d["w"] + 0.8) for d in o["gallerie"] for a, b in ((d["p"][0], d["p"][1]), (d["p"][-1], d["p"][-2]))] + [
        shapely.LineString(d["p"]).buffer(max(0.8, d["w"] / 2 - 0.2), cap_style="flat") for d in o["carreggiate"]])
    # sulle strade di transito nessuna auto in sosta, neppure dove uno stallo disegnato le sfiora
    CLEAR["transito"] = shapely.union_all([shapely.LineString(d["p"]).buffer(max(0.8, d["w"] / 2 - 0.5), cap_style="flat") for d in o["carreggiate"] if d["k"] != "service"])
    shapely.prepare([CLEAR["area"], CLEAR["transito"]])


def land(f):
    lv, e, n = f.stem.split("_")
    e, n = int(e), int(n)
    d = pickle.load(open(f, "rb"))
    h = d["h"] - OH
    k = Pacco()
    if lv == "0":
        base = float(np.floor(h.min()) - 1)
        k.meta["b"], k.meta["q"] = base, 0.05
        k.add("h", delta(np.round((h - base) / 0.05)))
        c = d["chioma"][1:-1, 1:-1]
        k.add("chioma", np.clip(np.round(tetto(c) * dense(c, 5) * 5), 0, 255).astype("u1").ravel())
        t = d["alberi"]
        if len(t):
            k.add("alberi", np.column_stack([(t[:, 0] - (e - OE)) * 50, (t[:, 1] - (ON - n - 1000)) * 50]).round().clip(0, 65535).astype("<u2").ravel())
            k.add("alberi_forma", np.column_stack([np.clip(t[:, 2] * 5, 1, 255), np.clip(t[:, 3] * 20, 1, 255), t[:, 4]]).astype("u1").ravel())
        P, C, start = [], [], []
        for (i, j), (p, c) in sorted(d["case"].items(), key=lambda x: x[0][1] * 4 + x[0][0]):
            start.append([j * 4 + i, sum(len(x) for x in P) * 3, len(p) * 3])
            P.append(p)
            C.append(c)
        if P:
            p = np.concatenate(P).reshape(-1, 3)
            p = np.stack([p[:, 0] - OE, p[:, 2] - OH, ON - p[:, 1]], -1)
            lo, hi = p.min(0), p.max(0)
            c, s = (lo + hi) / 2, float((hi - lo).max() / 2)
            k.meta["m"], k.meta["case"] = {"case": [round(float(x), 4) for x in (*c, s)]}, start
            k.add("case.p", np.round((p - c) / s * 32767).astype("<i2").ravel())
            k.add("case.c", np.repeat(linear(np.concatenate(C)), 3, 0).ravel())
        q, px = 68, 768
    else:
        base = float(np.floor(h.min()) - 1)
        k.meta["b"], k.meta["q"] = base, 0.06
        k.add("h", delta(np.round((h - base) / 0.06)))
        q, px = 74, 1024
    im = Image.open(RAW / "paesaggio" / "foto" / f"{f.stem}.jpg")
    b = io.BytesIO()
    im.resize((px, px)).save(b, "webp", quality=q, method=5)
    k.img.append(("suolo", b.getvalue()))
    k.write(DEST / "p" / f"{f.stem}.pak")
    return int(lv), e - OE, n - ON


def relief(tlm, x0, y0, x1, y1, step=22):
    """Sfondo della mappa: rilievo ombreggiato dal modello a 25 m, con bosco e roccia di swissTLM3D."""
    from rasterio.features import rasterize
    from rasterio.transform import from_origin
    w, h = (x1 - x0) // step, (y1 - y0) // step
    z = np.zeros((h, w), np.float32)
    E, N = np.meshgrid(x0 + (np.arange(w) + 0.5) * step, y1 - (np.arange(h) + 0.5) * step)
    for lv, side, res in ((2, 16000, 100), (1, 4000, 25)):
        for f in (RAW / "paesaggio").glob(f"{lv}_*.pkl"):
            _, e, n = f.stem.split("_")
            e, n, a = int(e), int(n), pickle.load(open(f, "rb"))["h"][1:-1, 1:-1]
            m = (E >= e) & (E < e + side) & (N > n) & (N <= n + side)
            if m.any():
                z[m] = ndi.map_coordinates(a, [(n + side - N[m]) / res, (E[m] - e) / res], order=3, mode="nearest")
        # fra un nodo e l'altro la pendenza e' costante: si sfuma, o l'ombra farebbe i quadretti
        z = ndi.gaussian_filter(z, res / step * 0.75)
    gy, gx = np.gradient(z, step)
    light = (gx * 0.55 + -gy * -0.55 + 0.9) / np.sqrt(1 + gx * gx + gy * gy)
    burn = lambda kinds: ndi.gaussian_filter(rasterize([(g, 1) for g, a in tlm["TLM_BODENBEDECKUNG"] if a["OBJEKTART"] in kinds] or [(shapely.box(0, 0, 1, 1), 1)], (h, w), transform=from_origin(x0, y1, step, step), dtype="uint8").astype(np.float32), 0.7)[..., None]
    c = np.array([223, 227, 210], np.float32) * np.ones((h, w, 1), np.float32)
    for kinds, tone in (((12, 13, 6), (190, 208, 172)), ((1, 2, 3, 4, 7, 8), (208, 203, 193))):
        m = burn(kinds)
        c = c * (1 - m) + np.array(tone, np.float32) * m
    c = c * np.clip(0.42 + 0.62 * light, 0.45, 1.12)[..., None]
    Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)).save(DEST / "mappa.webp", quality=82, method=6)
    return [x0 - OE, ON - y1, x1 - x0, y1 - y0]


def vectors(tiles, lands):
    """Indice dei file e disegno della mappa: vie, luoghi, acque, sagome."""
    from cartelli import signs
    from streets import RANK
    nodes, ways, _ = osm_raw()
    zone = shapely.union_all([shapely.box(OE + ix * TILE, ON + iz * TILE, OE + (ix + 1) * TILE, ON + (iz + 1) * TILE) for ix, iz, _ in tiles]).buffer(700, quad_segs=2)
    shapely.prepare(zone)
    city = shapely.box(2704250, 1113500, 2705750, 1114500)
    kinds = {"motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link", "tertiary", "tertiary_link", "residential", "unclassified", "living_street", "pedestrian", "service", "track", "path", "footway", "steps"}
    W = {"motorway": 9, "trunk": 8, "primary": 7, "secondary": 6.5, "tertiary": 6, "residential": 5, "unclassified": 4.5, "living_street": 4.5, "pedestrian": 4, "service": 3.4, "track": 2.6, "path": 1.2, "footway": 1.6, "steps": 1.6}
    roads, rails = [], []
    for refs, g in ways.values():
        h = g.get("highway")
        p = [nodes[i][:2] for i in refs if i in nodes]
        if len(p) < 2:
            continue
        line = shapely.LineString(p)
        if not zone.intersects(line) or city.contains(line):
            continue
        q = np.round(np.column_stack([np.array(p)[:, 0] - OE, ON - np.array(p)[:, 1]]) * 2).astype(int) if h or g.get("railway") else None
        if g.get("railway") in ("rail", "narrow_gauge") and g.get("tunnel") != "yes":
            rails.append(q.ravel().tolist())
        if h in kinds and not (h == "service" and g.get("service") in ("driveway", "parking_aisle") and line.length < 40):
            roads.append([h.replace("_link", ""), W[h.replace("_link", "")], g.get("name", ""), int(g.get("tunnel", "no") not in ("no", "building_passage", "avalanche_protector")), int(g.get("bridge", "no") != "no"), q.ravel().tolist()])
    roads.sort(key=lambda r: RANK.get(r[0], 0))
    tlm = pickle.load(open(RAW / "tlm.pkl", "rb"))
    ring = lambda g, tol: [np.round(np.column_stack([np.array(q.exterior.simplify(tol).coords)[:, 0] - OE, ON - np.array(q.exterior.simplify(tol).coords)[:, 1]]) * 2).astype(int).ravel().tolist() for q in getattr(g, "geoms", [g]) if q.geom_type == "Polygon" and q.area > 60]
    window = shapely.box(2682000, 1100000, 2730000, 1140000)
    lakes = [r for g, a in tlm["TLM_BODENBEDECKUNG"] if a["OBJEKTART"] == 10 for r in ring(shapely.force_2d(g).intersection(window), 1.5)]
    rivers = [r for g, a in tlm["TLM_BODENBEDECKUNG"] if a["OBJEKTART"] == 5 and g.intersects(zone) for r in ring(shapely.force_2d(g).intersection(zone), 1.0)]
    basin = next(shapely.force_2d(g) for g, a in tlm["TLM_BODENBEDECKUNG"] if a["OBJEKTART"] == 10 and g.area > 1e6 and g.centroid.y > 1116000)
    # il lago artificiale e' una superficie sola, un poco piu' larga della riva: il bordo lo disegna il terreno
    dam = shapely.Point(REG["diga"]["centro"]).buffer(REG["diga"]["esterno"] + 3, quad_segs=64)
    wide = basin.buffer(14).simplify(3)
    wide = wide.difference(dam)
    from buildings import tri2d
    v, idx = tri2d(max(getattr(wide, "geoms", [wide]), key=lambda g: g.area))
    places = [[p["n"], p["e"] - OE, ON - p["y"], p["r"]] for p in REG["luoghi"]]
    foot = {}
    for f in BLOCKS.glob("*/uscita/footprints.json"):
        for q in json.loads(f.read_text()):
            c = np.mean(q, 0)
            foot.setdefault((int(c[0] // TILE), int(-c[1] // TILE)), []).append(np.round(np.array(q) * 2).astype(int).ravel().tolist())
    o = json.loads((RAW / "opere" / "opere.json").read_text())
    dump = lambda name, d: (DEST / name).write_text(json.dumps(d, separators=(",", ":"), ensure_ascii=False))
    dump("indice.json", {"tasselli": tiles, "paesaggio": lands, "gallerie": o["gallerie"], "ponti": [[d["p"][0][0], d["p"][0][2], d["p"][-1][0], d["p"][-1][2], d["w"]] for d in o["ponti"]], "luoghi": places, "cartelli": signs(roads, foot, places, shapely.box(-750, -500, 750, 500)),
                         "bacino": {"y": round(455.1 - OH, 2), "p": np.round(np.column_stack([v[:, 0] - OE, ON - v[:, 1]]), 1).ravel().tolist(), "i": idx.ravel().tolist()}})
    e, n = np.array([OE + t[0] * TILE for t in tiles]), np.array([ON + t[1] * TILE for t in tiles])
    area = [int(e.min()) - 500 - OE, ON - int(n.max()) - 750, int(np.ptp(e)) + 1250, int(np.ptp(n)) + 1250]
    dump("mappa.json", {"area": area, "sfondo": relief(tlm, 2682000, 1100000, 2730000, 1140000), "vie": roads, "ferrovia": rails, "laghi": lakes, "fiumi": rivers, "case": [[*k, v] for k, v in foot.items()]})
    print("vie", len(roads), "laghi", len(lakes), "fiumi", len(rivers), "bacino", len(idx), "triangoli")


if __name__ == "__main__":
    what = sys.argv[1:] or ["tasselli", "paesaggio", "indice"]
    (DEST / "t").mkdir(parents=True, exist_ok=True)
    (DEST / "p").mkdir(parents=True, exist_ok=True)
    state = RAW / "indice.pkl"
    done = pickle.load(open(state, "rb")) if state.exists() else {}
    if "tasselli" in what:
        for f in (DEST / "t").glob("*.pak"):
            f.unlink()
        with ProcessPoolExecutor(4, initializer=clear_init) as ex:
            done["t"] = list(ex.map(tile, wanted(), chunksize=8))
    if "paesaggio" in what:
        for f in (DEST / "p").glob("*.pak"):
            f.unlink()
        with ProcessPoolExecutor(4) as ex:
            done["p"] = sorted(ex.map(land, sorted((RAW / "paesaggio").glob("[012]_*.pkl")), chunksize=4))
    pickle.dump(done, open(state, "wb"))
    if "indice" in what:
        vectors(done["t"], done["p"])
    for d in ("t", "p"):
        s = [f.stat().st_size for f in (DEST / d).glob("*.pak")]
        print(d, len(s), "file, MB", round(sum(s) / 1e6, 1), "massimo KB", max(s) // 1000)
