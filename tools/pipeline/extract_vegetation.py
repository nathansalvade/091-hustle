"""swissSURFACE3D -> altezza della chioma (0,5 m) e punti di vegetazione sull'area."""
import io
import zipfile
from concurrent.futures import ProcessPoolExecutor

import laspy
import numpy as np

from common import AREA, CACHE, RAW, dtm

RES = 0.5
W = int((AREA["eMax"] - AREA["eMin"]) / RES)
H = int((AREA["nMax"] - AREA["nMin"]) / RES)


def one(path):
    z = zipfile.ZipFile(path)
    las = laspy.read(io.BytesIO(z.read(z.namelist()[0])))
    c = np.asarray(las.classification)
    x, y, h = np.asarray(las.x), np.asarray(las.y), np.asarray(las.z)
    inside = (x > AREA["eMin"]) & (x < AREA["eMax"]) & (y > AREA["nMin"]) & (y < AREA["nMax"])
    out = {}
    for name, cls in (("veg", 3), ("build", 6), ("bridge", 17)):
        m = inside & (c == cls)
        chm = np.full((H, W), -9999, np.float32)
        col = ((x[m] - AREA["eMin"]) / RES).astype(int)
        row = ((AREA["nMax"] - y[m]) / RES).astype(int)
        np.maximum.at(chm, (row, col), h[m].astype(np.float32))
        out[name] = chm
    return out


def main():
    files = sorted(RAW.glob("swisssurface3d*.las.zip"))
    with ProcessPoolExecutor(4) as ex:
        parts = list(ex.map(one, files))
    grids = {k: np.max([p[k] for p in parts], 0) for k in parts[0]}
    e = AREA["eMin"] + (np.arange(W) + 0.5) * RES
    n = AREA["nMax"] - (np.arange(H) + 0.5) * RES
    E, N = np.meshgrid(e, n)
    ground = dtm()(E, N)
    np.savez_compressed(CACHE / "veg.npz", chm=np.where(grids["veg"] > 0, grids["veg"] - ground, 0),
                        build=grids["build"], bridge=grids["bridge"])
    print("copertura vegetazione >3 m:", float((grids["veg"] - ground > 3).mean()))


if __name__ == "__main__":
    main()
