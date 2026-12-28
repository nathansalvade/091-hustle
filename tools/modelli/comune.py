"""Attrezzi condivisi dai generatori di persone, veicoli e animali."""
import json
import os
import struct
from pathlib import Path

import numpy as np

RADICE = Path(__file__).resolve().parents[2]
FONTI = Path(os.environ.get("LOCARNO_FONTI", RADICE / "data" / "modelli"))
USCITA = RADICE / "public" / "data" / "vivi"


def smooth(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bell(x, s):
    return np.exp(-np.square(x) / (2 * s * s))


def vertex_normals(p, f, weld=True):
    """Normali per vertice, pesate con l'area; i vertici coincidenti condividono la normale."""
    n = np.zeros_like(p)
    q = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
    for k in range(3):
        np.add.at(n, f[:, k], q)
    if weld:
        _, inv = np.unique(np.round(p * 1e5).astype(np.int64), axis=0, return_inverse=True)
        s = np.zeros((inv.max() + 1, 3))
        np.add.at(s, inv.reshape(-1), n)
        n = s[inv.reshape(-1)]
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def ambient(p, n, solid_p, solid_f, reach=0.22, rays=28, floor=False):
    """Occlusione ambientale per vertice, da 0 (chiuso) a 1 (aperto)."""
    import bpy  # noqa: F401  (rende disponibile mathutils)
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromPolygons([Vector(x) for x in solid_p.tolist()], solid_f.tolist())
    i = np.arange(rays) + 0.5
    z, a = np.sqrt(i / rays), i * 2.399963
    r = np.sqrt(1 - z * z)
    local = np.stack([r * np.cos(a), r * np.sin(a), z], 1)
    out = np.ones(len(p))
    for k in range(len(p)):
        t = np.cross(n[k], [0, 1, 0] if abs(n[k][1]) < 0.9 else [1, 0, 0])
        t /= np.linalg.norm(t)
        d = local @ np.stack([t, np.cross(n[k], t), n[k]])
        o = p[k] + n[k] * 0.003
        hit = 0.0
        for q in d.tolist():
            if floor and q[1] < -1e-3 and -o[1] / q[1] < reach:
                hit += 1 - max(0, -o[1] / q[1]) / reach * 0.6
                continue
            h = tree.ray_cast(o.tolist(), q, reach)[3]
            if h is not None:
                hit += 1 - h / reach * 0.6
        out[k] = 1 - hit / rays
    return out


def decimate(p, f, ratio, attrs, corner=None, planar=0.0):
    """Riduce i triangoli con Blender. attrs: valori per vertice (n, k); corner: uv per vertice."""
    import bpy
    # triangoli nulli o ripetuti bloccano il riduttore
    q = p[f]
    f = f[np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1) > 1e-10]
    f = f[np.unique(np.sort(f, 1), axis=0, return_index=True)[1]]
    if not np.isfinite(p).all() or not np.isfinite(attrs).all():
        raise ValueError("valori non finiti nella maglia")
    me = bpy.data.meshes.new("m")
    me.from_pydata(p.tolist(), [], f.tolist())
    for j in range(attrs.shape[1]):
        me.attributes.new(f"a{j}", "FLOAT", "POINT").data.foreach_set("value", attrs[:, j].astype(np.float32))
    ob = bpy.data.objects.new("o", me)
    bpy.context.collection.objects.link(ob)
    m = ob.modifiers.new("d", "DECIMATE")
    m.ratio = ratio
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    ev.calc_loop_triangles()
    q = np.empty(len(ev.vertices) * 3, np.float32)
    ev.vertices.foreach_get("co", q)
    t = np.empty(len(ev.loop_triangles) * 3, np.int32)
    ev.loop_triangles.foreach_get("vertices", t)
    out = np.empty((len(ev.vertices), attrs.shape[1]), np.float32)
    for j in range(attrs.shape[1]):
        b = np.empty(len(ev.vertices), np.float32)
        ev.attributes[f"a{j}"].data.foreach_get("value", b)
        out[:, j] = b
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    return q.reshape(-1, 3).astype(float), t.reshape(-1, 3), out


def pack(sizes, side, pad):
    """Dispone rettangoli su ripiani; None se non entrano."""
    order = np.argsort([-h for _, h in sizes], kind="stable")
    x = y = shelf = 0
    at = [None] * len(sizes)
    for i in order:
        w, h = sizes[i][0] + pad * 2, sizes[i][1] + pad * 2
        if w > side:
            return None
        if x + w > side:
            x, y, shelf = 0, y + shelf, 0
        if y + h > side:
            return None
        at[i] = (x + pad, y + pad)
        x, shelf = x + w, max(shelf, h)
    return at


def glb(path, meshes, extras=None):
    """glTF binario con attributi quantizzati. meshes: {nome: {pos, idx, nor, uv?, mat (n,4) u8?, joints?, weights?}}."""
    blob, views, acc, nodes, gms = bytearray(), [], [], [], []

    def add(a, comp, typ, norm=False, target=34962, bounds=False):
        a = np.ascontiguousarray(a)
        while len(blob) % 4:
            blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": a.nbytes, "target": target})
        if target == 34962:
            views[-1]["byteStride"] = a.strides[0]
        blob.extend(a.tobytes())
        x = {"bufferView": len(views) - 1, "componentType": comp, "count": len(a), "type": typ}
        if norm:
            x["normalized"] = True
        if bounds:
            x["min"], x["max"] = a[:, :3].min(0).tolist(), a[:, :3].max(0).tolist()
        acc.append(x)
        return len(acc) - 1

    for name, m in meshes.items():
        # posizioni a 16 bit: il nodo porta scala e origine
        p = np.asarray(m["pos"], float)
        lo, hi = p.min(0), p.max(0)
        k = max((hi - lo).max() / 65000, 1e-9)
        p = np.concatenate([np.round((p - (lo + hi) / 2) / k), np.zeros((len(p), 1))], 1).astype(np.int16)
        place = {"scale": [float(k)] * 3, "translation": ((lo + hi) / 2).tolist()}
        n = np.zeros((len(p), 4), np.int8)
        n[:, :3] = np.round(m["nor"] * 127)
        at = {"POSITION": add(p, 5122, "VEC3", bounds=True), "NORMAL": add(n, 5120, "VEC3", True)}
        if "uv" in m:
            at["TEXCOORD_0"] = add(np.round(np.clip(m["uv"], 0, 1) * 65535).astype(np.uint16), 5123, "VEC2", True)
        for key, name_ in (("mat", "_MAT"), ("col", "_COL")):
            if key in m:
                at[name_] = add(np.asarray(m[key], np.uint8), 5121, "VEC4", True)
        if "joints" in m:
            at["JOINTS_0"] = add(np.asarray(m["joints"], np.uint8), 5121, "VEC4")
            at["WEIGHTS_0"] = add(np.asarray(m["weights"], np.uint8), 5121, "VEC4", True)
        big = len(p) > 65535
        ia = add(np.asarray(m["idx"]).astype(np.uint32 if big else np.uint16).reshape(-1), 5125 if big else 5123, "SCALAR", target=34963)
        gms.append({"name": name, "primitives": [{"attributes": at, "indices": ia}]})
        nodes.append({"name": name, "mesh": len(gms) - 1, **place})
    while len(blob) % 4:
        blob.append(0)
    g = {"asset": {"version": "2.0", "generator": "locarno3d"}, "scene": 0, "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
         "scenes": [{"nodes": list(range(len(nodes))), "extras": extras or {}}], "nodes": nodes, "meshes": gms, "accessors": acc, "bufferViews": views, "buffers": [{"byteLength": len(blob)}]}
    j = json.dumps(g, separators=(",", ":")).encode()
    j += b" " * (-len(j) % 4)
    body = struct.pack("<II", len(j), 0x4E4F534A) + j + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob)
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_bytes(struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body)
    return len(body)
