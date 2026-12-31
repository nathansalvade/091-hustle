"""CityGML swissBUILDINGS3D 3.0 -> cache compatta con i triangoli di tetti, muri e basi."""
import pickle
import zipfile

import numpy as np
from lxml import etree

from common import AREA, CACHE, RAW

G = "{http://www.opengis.net/gml}"
B = "{http://www.opengis.net/citygml/building/2.0}"
A = "{http://www.opengis.net/citygml/generics/2.0}"
KIND = {f"{B}RoofSurface": "roof", f"{B}WallSurface": "wall", f"{B}GroundSurface": "ground"}


def raster(recs, r=0.25):
    """Quota massima dei tetti e indice dell'edificio, per occlusioni e posa degli oggetti."""
    w, h = int((AREA["eMax"] - AREA["eMin"]) / r), int((AREA["nMax"] - AREA["nMin"]) / r)
    zmax, ids = np.zeros((h, w), np.float32), np.full((h, w), -1, np.int16)
    for k, rec in enumerate(recs):
        for t in rec["roof"]:
            x, y = (t[:, 0] - AREA["eMin"]) / r - 0.5, (AREA["nMax"] - t[:, 1]) / r - 0.5
            c0, c1 = max(0, int(np.ceil(x.min()))), min(w - 1, int(x.max()))
            r0, r1 = max(0, int(np.ceil(y.min()))), min(h - 1, int(y.max()))
            det = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2])
            if c1 < c0 or r1 < r0 or abs(det) < 1e-9:
                continue
            Y, X = np.mgrid[r0:r1 + 1, c0:c1 + 1]
            a = ((y[1] - y[2]) * (X - x[2]) + (x[2] - x[1]) * (Y - y[2])) / det
            b = ((y[2] - y[0]) * (X - x[2]) + (x[0] - x[2]) * (Y - y[2])) / det
            z = a * t[0, 2] + b * t[1, 2] + (1 - a - b) * t[2, 2]
            m = (a >= 0) & (b >= 0) & (a + b <= 1) & (z > zmax[r0:r1 + 1, c0:c1 + 1])
            zmax[r0:r1 + 1, c0:c1 + 1][m] = z[m]
            ids[r0:r1 + 1, c0:c1 + 1][m] = k
    np.save(CACHE / "roofz.npy", zmax)
    np.save(CACHE / "roofid.npy", ids)


def records(src):
    """Edifici di un foglio CityGML, uno alla volta."""
    z = zipfile.ZipFile(src)
    for _, el in etree.iterparse(z.open(next(n for n in z.namelist() if n.endswith(".gml"))), tag=f"{B}Building"):
        rec = {"id": el.get(f"{G}id"), "attr": {}, "roof": [], "wall": [], "ground": []}
        for s in el.iter(*KIND):
            for pl in s.iter(f"{G}posList"):
                p = np.fromstring(pl.text, sep=" ").reshape(-1, 3)
                rec[KIND[s.tag]].append(p[:-1])
        for a in el.iter(f"{A}stringAttribute", f"{A}intAttribute", f"{A}doubleAttribute"):
            rec["attr"].setdefault(a.get("name"), a[0].text)
        el.clear()
        while el.getparent() is not None and el.getparent().getprevious() is not None:
            del el.getparent().getparent()[0]
        yield rec


def main():
    out = []
    pad = 120
    empty = 0
    far = []
    for rec in records(next(RAW.glob("swissbuildings3d*citygml.zip"))):
        tris = rec["roof"] + rec["wall"] + rec["ground"]
        if not tris:
            empty += 1
            continue
        pts = np.concatenate(tris)
        c = (pts.min(0) + pts.max(0)) / 2
        if AREA["eMin"] - pad < c[0] < AREA["eMax"] + pad and AREA["nMin"] - pad < c[1] < AREA["nMax"] + pad:
            out.append(rec)
        elif rec["roof"]:
            far.append((np.array(rec["roof"], np.float64), np.array(rec["wall"], np.float64).reshape(-1, 3, 3)))
    out.sort(key=lambda r: r["id"])
    pickle.dump(out, open(CACHE / "buildings.pkl", "wb"))
    pickle.dump(far, open(CACHE / "far.pkl", "wb"))
    raster(out)
    print(f"edifici nell'area: {len(out)} (scartati perche' senza geometria: {empty})")


if __name__ == "__main__":
    main()
