"""Costruisce una persona: anatomia, abiti, capelli, atlante di texture, pesi delle ossa e livelli di dettaglio.

Parte dalla maglia base e dagli abiti di MakeHuman rilasciati in CC0 (vedi README.md) e li rimodella: proporzioni,
lineamenti, taglio degli abiti, colori. Il risultato usa le 17 ossa di `src/game/figure.ts`.
"""
import gzip
import json
import math
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image

from comune import FONTI, ambient, decimate, pack, smooth, vertex_normals

MH = FONTI / "mpfb" / "data"
BONES = ["hips", "spine", "chest", "neck", "head", "arm0", "fore0", "hand0", "thigh0", "shin0", "foot0", "arm1", "fore1", "hand1", "thigh1", "shin1", "foot1"]
# ossa di MakeHuman -> ossa del gioco (0 = sinistra, 1 = destra)
SIDE = {"clavicle": "chest", "upperarm": "arm", "lowerarm": "fore", "hand": "hand", "thigh": "thigh", "calf": "shin", "foot": "foot", "ball": "foot"}
TRUNK = {"pelvis": "hips", "spine_01": "spine", "spine_02": "chest", "spine_03": "chest", "neck_01": "neck", "head": "head", "Root": "hips"}


def bone_of(n):
    if n in TRUNK:
        return BONES.index(TRUNK[n])
    k, s = n.rsplit("_", 1)
    base = SIDE.get(k, "hand")
    return BONES.index(base if base == "chest" else base + ("0" if s == "l" else "1"))


def read_obj(path):
    v, vt, f, ft, g, groups = [], [], [], [], None, {}
    for line in open(path, errors="replace"):
        p = line.split()
        if not p:
            continue
        if p[0] == "v":
            v.append([float(x) for x in p[1:4]])
        elif p[0] == "vt":
            vt.append([float(x) for x in p[1:3]])
        elif p[0] == "g":
            g = p[1] if len(p) > 1 else None
        elif p[0] == "f":
            q = [x.split("/") for x in p[1:]]
            i = [int(x[0]) - 1 for x in q]
            t = [int(x[1]) - 1 if len(x) > 1 and x[1] else 0 for x in q]
            for a in range(1, len(i) - 1):
                f.append([i[0], i[a], i[a + 1]])
                ft.append([t[0], t[a], t[a + 1]])
            groups.setdefault(g, set()).update(i)
    return np.array(v), np.array(vt or [[0, 0]]), np.array(f), np.array(ft), groups


@lru_cache
def base():
    v, vt, f, ft, groups = read_obj(MH / "3dobjs" / "base.obj")
    w = np.zeros((len(v), len(BONES)))
    fine = {}
    for name, pairs in json.loads((MH / "rigs/standard/weights.game_engine.json").read_text())["weights"].items():
        if pairs:
            a = np.array(pairs)
            w[a[:, 0].astype(int), bone_of(name)] += a[:, 1]
            fine[name] = a
    w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
    rig = json.loads((MH / "rigs/standard/rig.game_engine.json").read_text())
    return v, vt, f, ft, groups, w, fine, rig


@lru_cache
def target(path):
    d = {}
    for line in gzip.open(MH / "targets" / f"{path}.target.gz", "rt"):
        p = line.split()
        if len(p) == 4 and p[0].isdigit():
            d[int(p[0])] = [float(x) for x in p[1:]]
    return np.array(list(d), int), np.array(list(d.values())).reshape(-1, 3)


def macro(m):
    """Pesi delle forme base: sesso, eta', muscoli, peso, statura, proporzioni, origine."""
    male, age = m["maschio"], m["eta"]
    ages = {"child": max(0, 1 - max(0, age - 10) / 13), "young": 0.0, "old": max(0, min(1, (age - 28) / 52))}
    ages["young"] = 1 - ages["child"] - ages["old"]
    def split(x, lo, mid, hi):  # 0.5 = media
        return {lo: max(0, 1 - 2 * x), mid: 1 - abs(2 * x - 1), hi: max(0, 2 * x - 1)}
    mus, wei = split(m.get("muscoli", 0.5), "minmuscle", "averagemuscle", "maxmuscle"), split(m.get("peso", 0.5), "minweight", "averageweight", "maxweight")
    hei, pro = m.get("statura", 0.5), m.get("proporzioni", 0.7)
    out = {}
    for g, gw in (("male", male), ("female", 1 - male)):
        for a, aw in ages.items():
            for r, rw in m.get("origine", {"caucasian": 1}).items():
                out[f"macrodetails/{r}-{g}-{a}"] = gw * aw * rw
            for mu, mw in mus.items():
                for we, ww in wei.items():
                    k = gw * aw * mw * ww
                    out[f"macrodetails/universal-{g}-{a}-{mu}-{we}"] = k
                    out[f"macrodetails/height/{g}-{a}-{mu}-{we}-{'max' if hei > 0.5 else 'min'}height"] = k * abs(hei * 2 - 1)
                    out[f"macrodetails/proportions/{g}-{a}-{mu}-{we}-{'ideal' if pro > 0.5 else 'uncommon'}proportions"] = k * abs(pro * 2 - 1)
                    if g == "female" and a != "child":
                        out[f"breast/female-{a}-{mu}-{we}-{'max' if m.get('seno', .5) > .5 else 'min'}cup-averagefirmness"] = k * abs(m.get("seno", 0.5) * 2 - 1)
    return out


def body(spec):
    v = base()[0].copy()
    todo = macro(spec["corpo"])
    for k, w in spec.get("tratti", {}).items():
        # una coppia l-/r- si scrive una volta sola con *-
        for n in ([k.replace("*", s) for s in "lr"] if "*" in k else [k]):
            todo[n] = todo.get(n, 0) + w
    for k, w in todo.items():
        if abs(w) > 1e-4 and (MH / "targets" / f"{k}.target.gz").exists():
            i, d = target(k)
            v[i] += d * w
        elif abs(w) > 1e-4 and not k.startswith(("breast", "macro")):
            raise SystemExit(f"forma inesistente: {k}")
    return v


def rot(a, b):
    """Rotazione minima che porta la direzione a su b."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    c, x = a @ b, np.cross(a, b)
    k = np.array([[0, -x[2], x[1]], [x[2], 0, -x[0]], [-x[1], x[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def axis(u, a):
    u = np.asarray(u, float) / np.linalg.norm(u)
    k = np.array([[0, -u[2], u[1]], [u[2], 0, -u[0]], [-u[1], u[0], 0]])
    return np.eye(3) + math.sin(a) * k + (1 - math.cos(a)) * k @ k


class Rest:
    """Porta la posa a braccia aperte di MakeHuman in quella di riposo del gioco: braccia lungo i fianchi, dita morbide."""

    def __init__(self, v, spec):
        _, _, _, _, groups, self.w, self.fine, rig = base()
        def head(n):
            h = rig[n]["head"]
            return v[sorted(groups[h["cube_name"]])].mean(0) if h["strategy"] == "CUBE" else v[h["vertex_indices"]].mean(0)
        J = {n: head(n) for n in rig if n != "Root"}
        M = {n: np.eye(4) for n in J}
        kids = lambda n: [k for k in J if rig[k]["parent"] == n]
        def turn(n, R):
            T = np.eye(4)
            T[:3, :3] = R
            p = (M[n] @ np.append(J[n], 1))[:3]
            T[:3, 3] = p - R @ p
            stack = [n]
            while stack:
                k = stack.pop()
                M[k] = T @ M[k]
                stack += kids(k)
        at = lambda n: (M[n] @ np.append(J[n], 1))[:3]
        flare = spec.get("braccia", 0.13)
        curl = spec.get("pugno", 1.0)
        for s, k in (("l", 1), ("r", -1)):
            turn(f"clavicle_{s}", axis([0, 0, 1], -k * 0.10))
            turn(f"upperarm_{s}", rot(at(f"lowerarm_{s}") - at(f"upperarm_{s}"), np.array([k * flare, -1, -0.02])))
            turn(f"lowerarm_{s}", rot(at(f"hand_{s}") - at(f"lowerarm_{s}"), np.array([k * 0.05, -1, 0.06])))
            turn(f"hand_{s}", rot(at(f"middle_01_{s}") - at(f"hand_{s}"), np.array([k * 0.02, -1, 0.05])))
            turn(f"hand_{s}", axis([0, 1, 0], -k * 0.25))
            for i, f in enumerate(["index", "middle", "ring", "pinky"]):
                for j, bend in ((1, 0.16 + i * 0.07), (2, 0.34 + i * 0.05), (3, 0.24)):
                    turn(f"{f}_0{j}_{s}", axis([0, 0, 1], -k * bend * curl))
                # le dita aperte a ventaglio della maglia base si avvicinano
                turn(f"{f}_01_{s}", axis([1, 0, 0], [0.10, 0.02, -0.07, -0.17][i]))
            turn(f"thumb_01_{s}", axis([1, 0, 0], 0.32) @ axis([0, 0, 1], -k * 0.10))
            # gambe dritte sotto il bacino, piedi appena aperti
            hip = at(f"thigh_{s}")
            turn(f"thigh_{s}", rot(at(f"calf_{s}") - hip, np.array([k * 0.02, -1, 0.0])))
            turn(f"calf_{s}", rot(at(f"foot_{s}") - at(f"calf_{s}"), np.array([k * 0.012, -1, -0.03])))
            toe = at(f"ball_{s}") - at(f"foot_{s}")
            turn(f"foot_{s}", axis([0, 1, 0], k * 0.07 - math.atan2(toe[0], toe[2])))
        self.M, self.at = M, at

    def __call__(self, v):
        """v: vertici della maglia base completa, gia' deformati."""
        out, tot = np.zeros_like(v), np.zeros(len(v))
        for n, a in self.fine.items():
            i, w = a[:, 0].astype(int), a[:, 1]
            if n == "Root":
                n = "pelvis"
            out[i] += w[:, None] * (v[i] @ self.M[n][:3, :3].T + self.M[n][:3, 3])
            tot[i] += w
        out[tot == 0] = v[tot == 0]
        return out / np.where(tot == 0, 1, tot)[:, None]


def fit(folder, v):
    """Abito, capelli o occhi adattati al corpo: ogni vertice e' legato a tre vertici della maglia base."""
    folder = Path(folder)
    spec = next(folder.glob("*.mhclo"))
    lic = [x for x in spec.read_text(errors="replace").splitlines() if "licen" in x.lower() or "CC0" in x]
    if not any("CC0" in x or "CC-0" in x for x in lic):
        raise SystemExit(f"{folder.name}: licenza diversa da CC0")
    refs, scale, mode, hide, obj = [], {}, None, [], None
    for line in spec.read_text(errors="replace").splitlines():
        p = line.split()
        if not p or p[0].startswith("#"):
            continue
        if p[0] in ("x_scale", "y_scale", "z_scale"):
            scale["xyz".index(p[0][0])] = (int(p[1]), int(p[2]), float(p[3]))
        elif p[0] == "obj_file":
            obj = p[1]
        elif p[0] == "verts":
            mode = "v"
        elif p[0] == "delete_verts":
            mode = "d"
        elif mode == "v" and p[0].isdigit():
            refs.append([int(p[0])] * 3 + [1, 0, 0, 0, 0, 0] if len(p) == 1 else [int(x) for x in p[:3]] + [float(x) for x in p[3:9]])
        elif mode == "d" and p[0].isdigit():
            i = 0
            while i < len(p):
                if i + 2 < len(p) and p[i + 1] == "-":
                    hide += range(int(p[i]), int(p[i + 2]) + 1)
                    i += 3
                else:
                    hide.append(int(p[i]))
                    i += 1
    r = np.array(refs)
    i, w, d = r[:, :3].astype(int), r[:, 3:6], r[:, 6:9]
    s = np.array([abs(v[scale[a][0], a] - v[scale[a][1], a]) / scale[a][2] if a in scale else 1.0 for a in range(3)])
    _, vt, f, ft, _ = read_obj(folder / obj)
    return dict(ref=i, w=w, d=d * s, uv=vt, f=f, ft=ft, hide=hide, folder=folder)


def place(c, v):
    return (v[c["ref"]] * c["w"][:, :, None]).sum(1) + c["d"]


# ---- texture ----
def load(path, mode="RGB"):
    return Image.open(path).convert(mode)


def hexa(c):
    return np.array([(c >> 16) & 255, (c >> 8) & 255, c & 255]) / 255


def noise(n, cell, seed):
    r = np.random.default_rng(seed).random((max(2, n // cell),) * 2).astype(np.float32)
    return np.asarray(Image.fromarray(r).resize((n, n), Image.BICUBIC))


def weave(shape, kind, seed=1):
    """Trama del tessuto come moltiplicatore attorno a 1."""
    h, w = shape
    y, x = np.mgrid[0:h, 0:w]
    n = max(h, w)
    grain = noise(n, 2, seed)[:h, :w] - 0.5
    blot = (noise(n, 90, seed + 1)[:h, :w] - 0.5) * 0.10
    if kind == "maglia":
        return 1 + 0.07 * np.sin(x * 1.57) * np.sin(y * 1.05) + grain * 0.10 + blot
    if kind == "denim":
        return 1 + 0.10 * np.sin((x + y) * 1.9) + grain * 0.24 + blot
    if kind == "lana":
        return 1 + grain * 0.34 + blot * 1.5
    return 1 + grain * 0.05 + blot


def lum(a):
    return a[..., 0] * 0.3 + a[..., 1] * 0.59 + a[..., 2] * 0.11


def dye(a, rule, seed=1):
    """a: ritaglio (h, w, 3) in 0-1. rule: {modo, colore, ...}"""
    mode = rule.get("modo", "naturale")
    if mode == "naturale":
        l = lum(a)[..., None]
        b = l + (a - l) * rule.get("saturazione", 1)
        b = np.clip(b, 0, 1) ** rule.get("gamma", 1) * hexa(rule.get("colore", 0xFFFFFF)) * rule.get("luce", 1)
    elif mode == "ciocche":  # capelli: il chiaroscuro delle ciocche resta, cambia la tinta
        l = lum(a)
        m = np.median(l[l > 0.02]) if (l > 0.02).any() else 0.2
        k = np.clip(l / max(m, 1e-3), 0.25, 2.6)[..., None]
        dark, light = hexa(rule["colore"]) * 0.75, hexa(rule.get("punte", rule["colore"]))
        b = (dark + (light - dark) * smooth(0.5, 2.0, k)) * k ** 0.75
    else:  # tinta: tessuto a colore pieno, con trama e pieghe
        keep = rule.get("disegno", 0)  # quanto resta del disegno di partenza
        l = lum(a)
        m = np.median(l)
        d = np.clip(l / max(m, 1e-3), 0.4, 1.7) if keep else np.ones_like(l)
        b = hexa(rule["colore"])[None, None] * (weave(l.shape, rule.get("trama", "cotone"), seed) * (1 + (d - 1) * keep))[..., None]
    return np.clip(b, 0, 1)


def islands(ft, n):
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    i = np.concatenate([ft[:, 0], ft[:, 1]])
    j = np.concatenate([ft[:, 1], ft[:, 2]])
    return connected_components(coo_matrix((np.ones(len(i)), (i, j)), shape=(n, n)), directed=False)[1]


class Part:
    """Un pezzo con la sua texture: pelle, abito, capelli, occhi."""

    def __init__(self, name, p, w, uv, f, ft, tex, rough=0.8, kind=0, normal=None, ao=None, density=1.0, rules=(), whole=False, alpha=False, relief=1.0):
        # vertici separati dove la texture si interrompe
        key = f.reshape(-1).astype(np.int64) * (len(uv) + 1) + ft.reshape(-1)
        _, first, inv = np.unique(key, return_index=True, return_inverse=True)
        vi, ti = f.reshape(-1)[first], ft.reshape(-1)[first]
        self.name, self.p, self.w, self.uv, self.f = name, p[vi], w[vi], uv[ti] * [1, 1], inv.reshape(-1, 3)
        self.uv[:, 1] = 1 - self.uv[:, 1]
        self.tex, self.normal, self.ao, self.rough, self.kind, self.rules, self.alpha, self.relief = tex, normal, ao, rough, kind, rules, alpha, relief
        lab = islands(ft, len(uv))[ti]
        # isole sovrapposte (ciocche che usano la stessa immagine) diventano una sola
        ids = np.unique(lab)
        box = {i: np.r_[self.uv[lab == i].min(0), self.uv[lab == i].max(0)] for i in ids}
        root = {i: i for i in ids}
        if whole:
            root = {i: ids[0] for i in ids}
        else:
            for a in range(len(ids)):
                for b in range(a + 1, len(ids)):
                    A, B = box[ids[a]], box[ids[b]]
                    w0, h0 = min(A[2], B[2]) - max(A[0], B[0]), min(A[3], B[3]) - max(A[1], B[1])
                    if w0 > 0 and h0 > 0 and w0 * h0 > 0.5 * min((A[2] - A[0]) * (A[3] - A[1]), (B[2] - B[0]) * (B[3] - B[1])):
                        ra, rb = root[ids[a]], root[ids[b]]
                        root = {k: (ra if r == rb else r) for k, r in root.items()}
        self.lab = np.array([root[i] for i in lab])
        self.tiles, self.zone = [], np.zeros(len(self.p))
        fl = self.lab[self.f[:, 0]]
        for i in np.unique(self.lab):
            m, g = self.lab == i, self.f[fl == i]
            if not len(g):
                continue
            lo, hi = self.uv[m].min(0), self.uv[m].max(0)
            a3 = np.linalg.norm(np.cross(self.p[g[:, 1]] - self.p[g[:, 0]], self.p[g[:, 2]] - self.p[g[:, 0]]), axis=1).sum()
            e, h = self.uv[g[:, 1]] - self.uv[g[:, 0]], self.uv[g[:, 2]] - self.uv[g[:, 0]]
            a2 = np.abs(e[:, 0] * h[:, 1] - e[:, 1] * h[:, 0]).sum()
            k = density(self.p[m].mean(0)) if callable(density) else density
            self.tiles.append(dict(mask=m, lo=lo, hi=np.maximum(hi, lo + 1e-4), scale=math.sqrt(a3 / max(a2, 1e-9)) * k, y=self.p[m][:, 1].mean(), c=self.p[m].mean(0)))


def crop(img, lo, hi, w, h, pad):
    """Ritaglio con margine, preso anche fuori dall'isola: niente cuciture nelle mipmap."""
    W, H = img.size
    sx, sy = (hi[0] - lo[0]) * W / w, (hi[1] - lo[1]) * H / h
    x0, y0 = lo[0] * W - pad * sx, lo[1] * H - pad * sy
    x1, y1 = hi[0] * W + pad * sx, hi[1] * H + pad * sy
    m = int(max(0, -x0, -y0, x1 - W, y1 - H)) + 2
    if m > 2:
        a = np.pad(np.asarray(img), ((m, m), (m, m)) + ((0, 0),) * (np.asarray(img).ndim - 2), mode="edge")
        img, x0, y0, x1, y1 = Image.fromarray(a), x0 + m, y0 + m, x1 + m, y1 + m
    return img.resize((w + pad * 2, h + pad * 2), Image.LANCZOS if sx > 1 else Image.BICUBIC, box=(max(x0, 0), max(y0, 0), min(x1, img.width), min(y1, img.height)))


def atlas(parts, side, pad=4):
    tiles = [(p, t) for p in parts for t in p.tiles]
    lo, hi = 50.0, 12000.0
    def sizes(k):
        return [(max(4, int((t["hi"][0] - t["lo"][0]) * t["scale"] * k)), max(4, int((t["hi"][1] - t["lo"][1]) * t["scale"] * k))) for _, t in tiles]
    for _ in range(26):
        mid = (lo + hi) / 2
        if pack(sizes(mid), side, pad):
            lo = mid
        else:
            hi = mid
    sz = sizes(lo)
    at = pack(sz, side, pad)
    col, nor = np.zeros((side, side, 4), np.float32), np.zeros((side, side, 3), np.float32)
    col[..., 3] = 1
    nor[:] = (0.5, 0.5, 1)
    for n, ((p, t), (w, h), (x, y)) in enumerate(zip(tiles, sz, at)):
        s = np.s_[y - pad:y + h + pad, x - pad:x + w + pad]
        rgba = np.asarray(crop(p.tex, t["lo"], t["hi"], w, h, pad), np.float32) / 255
        a, al = rgba[..., :3], rgba[..., 3] if rgba.shape[-1] == 4 else np.ones(rgba.shape[:2])
        raw = a
        for rule in p.rules:
            if rule.get("dove", lambda t, a: True)(t, raw):
                a = dye(raw, rule, n)
                p.zone[t["mask"]] = rule.get("zona", 0)
        if p.normal is not None:
            m = np.asarray(crop(p.normal, t["lo"], t["hi"], w, h, pad), np.float32) / 255
            q = (m * 2 - 1) * [p.relief, p.relief, 1]
            q /= np.linalg.norm(q, axis=2, keepdims=True)
            nor[s] = q * 0.5 + 0.5
            a = a * (1 + 0.42 * q[..., 1:2] + 0.12 * (q[..., 2:] - 0.9))  # luce dall'alto gia' nelle pieghe
        if p.ao is not None:
            a = a * np.clip(np.asarray(crop(p.ao, t["lo"], t["hi"], w, h, pad), np.float32) / 255, 0.62, 1)[..., None]
        col[s][..., :3], col[s][..., 3] = np.clip(a, 0, 1), al if p.alpha else 1
        m = t["mask"]
        p.uv[m] = ((p.uv[m] - t["lo"]) / (t["hi"] - t["lo"]) * [w, h] + [x, y]) / side
    return col, nor, lo


def bleed(col):
    """Allarga i colori dentro le zone trasparenti: i bordi delle ciocche non diventano scuri."""
    from scipy.ndimage import uniform_filter
    a = col[..., 3]
    rgb = col[..., :3] * a[..., None]
    out, w = rgb.copy(), a.copy()
    for r in (5, 13, 33):
        ww = uniform_filter(a, r)
        m = w < 0.25
        for k in range(3):
            out[..., k][m] = uniform_filter(rgb[..., k], r)[m]
        w[m] = ww[m]
    return np.concatenate([np.where(col[..., 3:] > 0.98, col[..., :3], out / np.maximum(w, 1e-3)[..., None]), col[..., 3:]], -1)


def tufts(part, count, length, lift, seed=3, width=0.004, crown=(0, 0.02, 0.03)):
    """Ciocche in rilievo sopra la calotta dei capelli: rompono la sagoma a casco. Partono dal vertice della testa."""
    r = np.random.default_rng(seed)
    p, f = part.p, part.f
    n = vertex_normals(p, f)
    top = p[np.argmax(p[:, 1])] + crown
    a = np.linalg.norm(np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]]), axis=1)
    t = r.choice(len(f), count, p=a / a.sum())
    b = r.dirichlet([1, 1, 1], count)[:, :, None]
    P, N, U, W = [(x[f[t]] * b).sum(1) for x in (p, n, part.uv, part.w)]
    N /= np.linalg.norm(N, axis=1, keepdims=True)
    c = np.array([0, top[1] - 0.09, p[:, 2].mean()])
    N = np.where(((P - c) * N).sum(1, keepdims=True) < 0, -N, N)
    D = P - top + r.normal(0, 0.022, P.shape)
    D -= N * (D * N).sum(1, keepdims=True)
    D /= np.maximum(np.linalg.norm(D, axis=1, keepdims=True), 1e-6)
    S = np.cross(D, N)
    L = length * (0.55 + 0.9 * r.random(count))[:, None]
    w0, H = width * (0.6 + 0.8 * r.random(count))[:, None], lift * (0.5 + r.random(count))[:, None]
    np_, nf, nu, nw, m = [], [], [], [], len(p)
    for u, wk, hk in ((0, 0.8, 0.0), (0.4, 1.0, 0.9), (0.75, 0.7, 1.0), (1, 0.05, 0.75)):
        q = P + D * L * u + N * (H * hk - 0.001)
        for k in (-1, 1):
            np_.append(q + S * w0 * wk * k)
            nu.append(U + [k * 0.0025, u * 0.006])
            nw.append(W)
    idx = np.arange(count)
    for j in range(3):
        A, B, C, E = (m + idx + count * (j * 2 + k) for k in range(4))
        nf += [np.stack([A, B, C], 1), np.stack([B, E, C], 1)]
    part.p, part.uv, part.w = np.concatenate([p] + np_), np.concatenate([part.uv] + nu), np.concatenate([part.w] + nw)
    part.f, part.zone = np.concatenate([f] + nf), np.concatenate([part.zone, np.zeros(count * 8)])
    # le ciocche prendono la luce come la chioma sotto di loro
    part.n = np.concatenate([n] + [N + S * 0.25 * k for _ in range(4) for k in (-1, 1)])


def build(name, spec, out, side=1024, lods=(1.0,), quality=88):
    v = body(spec)
    skel = Rest(v, spec)
    fits = []
    for c in spec["abiti"]:
        k = fit(FONTI / "packs" / c["da"], v)
        k["spec"] = c
        fits.append(k)
    for kind, key in (("capelli", "capelli"), ("ciglia", "ciglia"), ("sopracciglia", "sopracciglia"), ("occhi", "occhi")):
        if spec.get(key):
            k = fit(FONTI / "packs" / spec[key]["da"], v)
            k["spec"] = spec[key] | {"tipo": kind}
            fits.append(k)
    posed = skel(v)
    # gli abiti si deformano con la posa: posizione nella posa di partenza + trasformazione media dei vertici di riferimento
    full = lambda c: _skin(place(c, v), c, skel)
    b0 = base()
    S = spec.get("statura_m", 1.78) / ((posed[:13380, 1].max() - posed[:13380, 1].min()))
    ground = posed[:13380, 1].min()
    turn = np.array([-S, S, -S])
    fix = lambda p: (p - [0, ground, 0]) * turn
    hide = set(i for c in fits if not c["spec"].get("aperto") for i in c["hide"])
    vis = np.array([i not in hide for i in range(len(v))])
    bf = (b0[2] < 13380).all(1) & vis[b0[2]].any(1)
    P = fix(posed)
    head_y = fix(skel.at("head")[None])[0][1]
    parts = []
    skin = load(FONTI / "packs" / spec["pelle"]["da"]) if "da" in spec["pelle"] else None
    face = lambda c: spec.get("dettaglio_viso", 2.3) if c[1] > head_y - 0.02 else 1.2 if c[1] < head_y * 0.62 else 0.8
    parts.append(Part("pelle", P, b0[5], b0[1], b0[2][bf], b0[3][bf], skin, 0.52, 1, density=face, rules=[spec["pelle"] | {"modo": "naturale"}]))
    for c in fits:
        s, folder = c["spec"], c["folder"]
        q = fix(full(c))
        w = (b0[5][c["ref"]] * np.abs(c["w"])[:, :, None]).sum(1)
        w /= w.sum(1, keepdims=True)
        if s.get("forma"):
            q = s["forma"](q, P)
        if s.get("scosta"):  # gli strati esterni stanno un po' piu' in fuori
            q = q + vertex_normals(q, c["f"]) * s["scosta"]
        kind = s.get("tipo", "abito")
        png = s.get("tex") and FONTI / "packs" / s["tex"] or next(iter(sorted(folder.glob("*diffuse*.png")) or sorted(folder.glob("*.png"))), None)
        tex = load(png, "RGBA") if png else Image.new("RGBA", (64, 64), (200, 200, 200, 255))
        nm, ao = next(folder.glob("*normal*.png"), None), next(folder.glob("*_ao.png"), None)
        if kind == "abito":
            parts.append(Part(folder.name, q, w, c["uv"], c["f"], c["ft"], tex, s.get("ruvido", 0.86), 2, nm and load(nm), ao and load(ao, "L"), s.get("densita", 1.0), s.get("tinte", ()), alpha=s.get("trasparente", False), relief=s.get("rilievo", 1.0)))
        else:
            rough = {"capelli": 0.6, "occhi": 0.08}.get(kind, 0.7)
            rules = [{"modo": "ciocche"} | s] if kind != "occhi" else [{"modo": "naturale"} | {k: x for k, x in s.items() if k != "da"}]
            if kind == "occhi":  # l'atlante degli occhi e' condiviso: si usa intero
                pass
            parts.append(Part(kind, q, w, c["uv"], c["f"], c["ft"], tex, rough, {"capelli": 3, "occhi": 4}.get(kind, 5), density={"occhi": 3.0, "capelli": 1.5}.get(kind, 2.0), rules=rules, alpha=kind != "occhi", whole=kind in ("ciglia", "sopracciglia")))
    # la pelle coperta rientra di qualche millimetro: non buca la stoffa quando il corpo si piega
    from scipy.spatial import cKDTree
    cloth = np.concatenate([x.p for x in parts if x.kind == 2])
    near = cKDTree(cloth).query(parts[0].p)[0]
    parts[0].p = parts[0].p - vertex_normals(parts[0].p, parts[0].f) * (0.011 * smooth(0.035, 0.015, near) * (parts[0].p[:, 1] < head_y - 0.09))[:, None]
    for extra in spec.get("extra", ()):
        parts.append(extra(P, fix, skel))
    col, nor, texel = atlas(parts, side)
    for x in parts:
        c = spec.get("capelli", {})
        if x.name == "capelli" and c.get("ciuffi"):
            tufts(x, *c["ciuffi"])
    # maglia unica
    p = np.concatenate([x.p for x in parts])
    off = np.cumsum([0] + [len(x.p) for x in parts])
    f = np.concatenate([x.f + o for x, o in zip(parts, off)])
    uv, w = np.concatenate([x.uv for x in parts]), np.concatenate([x.w for x in parts])
    n = np.concatenate([x.n / np.linalg.norm(x.n, axis=1, keepdims=True) if hasattr(x, "n") else vertex_normals(x.p, x.f) for x in parts])
    zone = np.concatenate([x.zone for x in parts])
    solid = np.concatenate([x.f + o for x, o in zip(parts, off) if x.kind in (1, 2, 3)])
    ao = ambient(p, n, p, solid)
    kind = np.concatenate([np.full(len(x.p), x.kind) for x in parts])
    rough = np.concatenate([np.full(len(x.p), x.rough) for x in parts])
    ao[kind == 4] = 0.55 + 0.45 * ao[kind == 4]
    ao[kind == 5] = 1
    meshes = {}
    for i, r in enumerate(lods):
        if r >= 1:
            q = (p, f, uv, w, n, ao, rough, kind, zone)
        else:
            keep = (kind != 5)[f[:, 0]] | (r > 0.35)
            used, inv = np.unique(f[keep], return_inverse=True)
            a = np.concatenate([uv, w, ao[:, None], rough[:, None], kind[:, None], zone[:, None]], 1)[used]
            pp, ff, aa = decimate(p[used], inv.reshape(-1, 3), r, a)
            q = (pp, ff, aa[:, :2], aa[:, 2:19], vertex_normals(pp, ff), aa[:, 19], aa[:, 20], np.round(aa[:, 21]), np.round(aa[:, 22]))
        pp, ff, uu, ww, nn, oo, rr, kk, zz = q
        j = np.argsort(-ww, axis=1)[:, :4]
        jw = np.take_along_axis(ww, j, 1)
        jw = np.maximum(jw, 0) / np.maximum(jw, 0).sum(1, keepdims=True)
        jq = np.round(jw * 255).astype(int)
        jq[:, 0] += 255 - jq.sum(1)
        meshes[f"lod{i}"] = dict(pos=pp, idx=ff, nor=nn, uv=uu, joints=j, weights=jq, mat=np.stack([oo * 255, rr * 255, kk * 40, zz * 80], 1).clip(0, 255))
    joints = {}
    names = {"hips": "pelvis", "spine": "spine_01", "chest": "spine_03", "neck": "neck_01", "head": "head"} | {f"{k}{i}": f"{m}_{s}" for k, m in (("arm", "upperarm"), ("fore", "lowerarm"), ("hand", "hand"), ("thigh", "thigh"), ("shin", "calf"), ("foot", "foot")) for i, s in enumerate("lr")}
    for k, m in names.items():
        joints[k] = [round(float(x), 4) for x in fix(skel.at(m)[None])[0]]
    shoe = p[(kind == 2) & (p[:, 1] < 0.1)] if ((kind == 2) & (p[:, 1] < 0.1)).any() else p[p[:, 1] < 0.1]
    low = float(p[:, 1].min())
    extras = dict(joints=joints, sole=[round(low, 4), round(float(shoe[:, 2].min()), 3), round(float(shoe[:, 2].max()), 3)], top=round(float(p[:, 1].max()), 3), sex=spec["corpo"]["maschio"], age=spec["corpo"]["eta"])
    from comune import glb
    size = glb(out / f"{name}.glb", meshes, extras)
    # solo i ritagli con capelli e ciglia hanno trasparenza
    col = bleed(col)
    alpha = Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8), "RGBA")
    alpha.save(out / f"{name}.webp", quality=quality, alpha_quality=80, method=6, exact=True)
    Image.fromarray((np.clip(nor, 0, 1) * 255).astype(np.uint8)).resize((side // 2 if side <= 1024 else 1024,) * 2, Image.LANCZOS).save(out / f"{name}_n.webp", quality=90, method=6)
    print(name, {k: len(m["idx"]) for k, m in meshes.items()}, f"{size // 1024} KB, texture {(out / f'{name}.webp').stat().st_size // 1024}+{(out / f'{name}_n.webp').stat().st_size // 1024} KB, {texel:.0f} px/m")
    return extras


def _skin(q, c, skel):
    """Trasforma i vertici di un abito con le stesse ossa del corpo su cui poggia."""
    acc, tot = np.zeros((len(q), 4, 4)), np.zeros(len(q))
    lay = _bones_dense()
    w = (lay[0][c["ref"]] * np.abs(c["w"])[:, :, None]).sum(1)
    M = np.stack([skel.M[n if n != "Root" else "pelvis"] for n in lay[1]])
    w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
    T = np.einsum("nb,bij->nij", w, M)
    return np.einsum("nij,nj->ni", T[:, :3, :3], q) + T[:, :3, 3]


@lru_cache
def _bones_dense():
    fine = base()[6]
    names = list(fine)
    w = np.zeros((len(base()[0]), len(names)))
    for j, n in enumerate(names):
        a = fine[n]
        w[a[:, 0].astype(int), j] = a[:, 1]
    return w, names

