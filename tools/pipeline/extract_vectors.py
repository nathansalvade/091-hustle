"""Ritaglia swissTLM3D (nazionale) sull'area e lo salva in cache."""
import pickle
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import pyogrio
import shapely

from common import AREA, CACHE, RAW

LAYERS = [
    "TLM_STRASSE", "TLM_STEHENDES_GEWAESSER", "TLM_FLIESSGEWAESSER", "TLM_EINZELBAUM", "TLM_BODENBEDECKUNG",
    "TLM_EISENBAHN", "TLM_UEBRIGE_BAHN", "TLM_MAUER", "TLM_VERKEHRSBAUTE_LIN", "TLM_VERKEHRSBAUTE_PLY", "TLM_VERKEHRSAREAL",
    "TLM_VERBAUUNG", "TLM_FREIZEITAREAL", "TLM_NUTZUNGSAREAL", "TLM_EINZELOBJEKT",
]


def read(layer):
    src = "/vsizip/" + str(next(RAW.glob("swisstlm3d*.gdb.zip")))
    b = (AREA["eMin"] - 50, AREA["nMin"] - 50, AREA["eMax"] + 50, AREA["nMax"] + 50)
    meta, _, geom, fields = pyogrio.raw.read(src, layer=layer, bbox=b)
    names = list(meta["fields"])
    rows = [{n: fields[i][k] for i, n in enumerate(names)} for k in range(len(geom))]
    return layer, list(zip(shapely.from_wkb(geom), rows))


def main():
    with ThreadPoolExecutor(4) as ex:
        out = dict(ex.map(read, LAYERS))
    pickle.dump(out, open(CACHE / "tlm.pkl", "wb"))
    for k, v in out.items():
        print(k, len(v), dict(Counter(str(r.get("OBJEKTART")) for _, r in v).most_common(14)))


if __name__ == "__main__":
    main()
