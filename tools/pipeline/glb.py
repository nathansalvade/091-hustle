"""Scrittore glTF binario minimale con attributi quantizzati (KHR_mesh_quantization)."""
import json
import struct

import numpy as np


def write(path, meshes):
    """meshes: {nome: {pos (n,3) float, idx, normal, color (n,4) u8, uv (n,2) float}}"""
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
        if not len(m["idx"]):
            continue
        p = m["pos"]
        lo, hi = p.min(0), p.max(0)
        c, s = (lo + hi) / 2, float(max((hi - lo).max() / 2, 0.01))
        q = np.zeros((len(p), 4), np.int16)
        q[:, :3] = np.round((p - c) / s * 32767)
        n = np.zeros((len(p), 4), np.int8)
        n[:, :3] = np.round(m["normal"] * 127)
        at = {"POSITION": add_pos(add, q), "NORMAL": add(n, 5120, "VEC3", True)}
        if "color" in m:
            at["COLOR_0"] = add(linear(m["color"]), 5121, "VEC4", True)
        if "uv" in m:
            at["TEXCOORD_0"] = add(m["uv"].astype(np.float32), 5126, "VEC2")
        big = len(p) > 65535
        idx = m["idx"].astype(np.uint32 if big else np.uint16).reshape(-1)
        ia = add(idx, 5125 if big else 5123, "SCALAR", target=34963)
        gms.append({"name": name, "primitives": [{"attributes": at, "indices": ia}]})
        nodes.append({"name": name, "mesh": len(gms) - 1, "translation": c.tolist(), "scale": [s] * 3})
    while len(blob) % 4:
        blob.append(0)
    g = {"asset": {"version": "2.0", "generator": "locarno3d", "copyright": "(c) swisstopo"}, "scene": 0,
         "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
         "scenes": [{"nodes": list(range(len(nodes)))}], "nodes": nodes, "meshes": gms, "accessors": acc,
         "bufferViews": views, "buffers": [{"byteLength": len(blob)}]}
    if not nodes:
        for k in ("nodes", "meshes", "accessors", "bufferViews", "buffers"):
            del g[k]
        g["scenes"] = [{}]
    j = json.dumps(g, separators=(",", ":")).encode()
    j += b" " * (-len(j) % 4)
    with open(path, "wb") as f:
        body = struct.pack("<II", len(j), 0x4E4F534A) + j
        if nodes:
            body += struct.pack("<II", len(blob), 0x004E4942) + bytes(blob)
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body)


def linear(c):
    """glTF vuole i colori dei vertici in spazio lineare; i nostri sono sRGB. L'alfa non cambia."""
    c = np.asarray(c, dtype=np.float64) / 255
    rgb = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return np.round(np.concatenate([rgb[:, :3], c[:, 3:]], 1) * 255).astype(np.uint8)


def add_pos(add, q):
    return add(q, 5122, "VEC3", True, bounds=True)
