"""Montagne sullo sfondo: swissALTIRegio (via COG, solo la finestra utile) e SWISSIMAGE via WMS."""
import io
import json
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.windows import from_bounds

from common import CACHE, CFG

H = CFG["horizon"]


def main():
    regio(H, 1200, CACHE / "horizon.npy")
    regio(CFG["surroundings"], 400, CACHE / "surroundings.npy")
    wms_mosaic(H, 4, 1024, CACHE / "horizon.jpg")
    wms_mosaic(CFG["surroundings"], 4, 1024, CACHE / "surroundings.jpg")


def regio(b, n, dest):
    if dest.exists():
        return
    item = CFG["sources"]["swissaltiregio"]["item"]
    u = f"https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo.swissaltiregio/items/{item}"
    href = next(iter(json.load(urllib.request.urlopen(u, timeout=60))["assets"].values()))["href"]
    with rasterio.open(href) as d:
        w = from_bounds(b["eMin"], b["nMin"], b["eMax"], b["nMax"], d.transform)
        a = d.read(1, window=w, out_shape=(n, n), resampling=Resampling.average)
    np.save(dest, a.astype(np.float32))


def wms_tile(args):
    e0, n0, e1, n1, px = args
    u = ("https://wms.geo.admin.ch/?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=ch.swisstopo.swissimage"
         f"&STYLES=&CRS=EPSG:2056&BBOX={e0},{n0},{e1},{n1}&WIDTH={px}&HEIGHT={px}&FORMAT=image/jpeg")
    for attempt in range(4):
        try:
            req = urllib.request.Request(u, headers={"User-Agent": "locarno3d-pipeline"})
            with urllib.request.urlopen(req, timeout=90) as r:
                return Image.open(io.BytesIO(r.read())).convert("RGB")
        except OSError as e:
            err = e
            time.sleep(2 * attempt + 1)
    raise SystemExit(f"WMS non raggiungibile ({err}). Scarica a mano: {u}")


def wms_mosaic(b, k, px, dest):
    if dest.exists():
        return
    w, h = (b["eMax"] - b["eMin"]) / k, (b["nMax"] - b["nMin"]) / k
    jobs = [(b["eMin"] + i * w, b["nMin"] + j * h, b["eMin"] + (i + 1) * w, b["nMin"] + (j + 1) * h, px)
            for j in range(k) for i in range(k)]
    out = Image.new("RGB", (k * px, k * px))
    with ThreadPoolExecutor(4) as ex:
        for n, im in enumerate(ex.map(wms_tile, jobs)):
            out.paste(im, ((n % k) * px, (k - 1 - n // k) * px))
    out.save(dest, quality=92)


if __name__ == "__main__":
    main()
