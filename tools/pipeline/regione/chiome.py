"""Altezza della vegetazione di un blocco: swissSURFACE3D Raster meno swissALTI3D, senza edifici. Uso: BLOCCO=e,n python ..."""
import pickle
import sys
from pathlib import Path

import numpy as np
import shapely
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy import ndimage as ndi

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import AREA, CACHE, dtm, mosaic  # noqa: E402
from parse_buildings import raster  # noqa: E402

if __name__ == "__main__":
    recs = pickle.load(open(CACHE / "buildings.pkl", "rb"))
    raster(recs)
    b = (AREA["eMin"], AREA["nMin"], AREA["eMax"], AREA["nMax"])
    g = dtm()
    pad = int((AREA["eMin"] - g.e0) / g.res)
    top = mosaic("swisssurface3d-raster_*", b)[0].astype(np.float32)
    chm = np.where(top > 100, top - g.a[pad:-pad, pad:-pad], 0)
    # i due voli sono di stagioni diverse: sul lago artificiale la differenza e' acqua, non bosco
    water = [shapely.force_2d(q).buffer(3) for q, a in pickle.load(open(CACHE.parents[1] / "tlm.pkl", "rb"))["TLM_BODENBEDECKUNG"] if a["OBJEKTART"] == 10]
    water = [q for q in water if q.intersects(shapely.box(*b))]
    if water:
        chm[rasterize([(q, 1) for q in water], chm.shape, transform=from_origin(b[0], b[3], 0.5, 0.5), dtype="uint8") > 0] = 0
    foot = np.load(CACHE / "roofz.npy") > 0
    house = ndi.binary_dilation(foot[::2, ::2] | foot[1::2, 1::2], iterations=3)
    np.savez_compressed(CACHE / "veg.npz", chm=np.where(house | (chm < 0.6) | (chm > 48), 0, chm).astype(np.float32))
    print("copertura vegetazione >3 m:", round(float((chm > 3).mean()), 3))
