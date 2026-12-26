"""Scarica i dati grezzi in data/raw a partire dall'API STAC di data.geo.admin.ch.

Se un file manca, lo script si ferma e indica l'URL esatto da scaricare a mano:
nessun dato viene mai sostituito con contenuti inventati.
"""
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
CFG = json.loads((Path(__file__).parent / "config.json").read_text())
STAC = "https://data.geo.admin.ch/api/stac/v1/collections/ch.swisstopo."


def asset(collection, item, suffix):
    url = f"{STAC}{collection}/items/{item}"
    with urllib.request.urlopen(url, timeout=60) as r:
        assets = json.load(r)["assets"]
    for a in assets.values():
        if a["href"].endswith(suffix):
            return a["href"]
    raise RuntimeError(f"{item}: nessun file {suffix}")


def jobs():
    s = CFG["sources"]
    out = []
    for name, coll, suffix in (
        ("swissalti3d", "swissalti3d", "_0.5_2056_5728.tif"),
        ("swissimage", "swissimage-dop10", "_0.1_2056.tif"),
        ("swisssurface3d", "swisssurface3d", ".las.zip"),
    ):
        for km in s[name]["km"]:
            out.append((coll, f"{coll}_{s[name]['year']}_{km}", suffix))
    out.append(("swissbuildings3d_3_0", s["swissbuildings3d"]["item"], ".citygml.zip"))
    out.append(("swissbathy3d", s["swissbathy3d"]["item"], ".esriasciigrid.zip"))
    out.append(("swisstlm3d", s["swisstlm3d"]["item"], ".gdb.zip"))
    return out


def fetch(url, dest):
    if dest.exists():
        return f"gia' presente  {dest.name}"
    tmp = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": "locarno3d-pipeline"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
                size = int(r.headers.get("content-length") or 0)
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            if size and tmp.stat().st_size != size:
                raise OSError("file incompleto")
            tmp.rename(dest)
            return f"scaricato      {dest.name} ({dest.stat().st_size / 1e6:.1f} MB)"
        except OSError as e:
            err = e
    raise RuntimeError(f"DOWNLOAD FALLITO: scarica a mano\n  {url}\n  e salvalo come {dest}\n  ({err})")


def one(job):
    try:
        url = asset(*job)
        return True, fetch(url, RAW / url.rsplit("/", 1)[1])
    except Exception as e:  # riferito all'utente, poi exit 1
        return False, f"{job[1]}: {e}"


def osm():
    b = ",".join(map(str, CFG["osmBbox"]))
    return True, fetch(f"https://api.openstreetmap.org/api/0.6/map?bbox={b}", RAW / "osm.xml")


def main():
    RAW.mkdir(parents=True, exist_ok=True)
    ok = True
    with ThreadPoolExecutor(6) as ex:
        futures = [ex.submit(osm)] + [ex.submit(one, j) for j in jobs()]
        for f in futures:
            good, msg = f.result()
            ok &= good
            print(msg, flush=True)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
