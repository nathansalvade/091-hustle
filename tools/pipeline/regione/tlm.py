"""Ritaglia swissTLM3D sull'espansione: strade con quote, acque, ferrovia, boschi, opere."""
import pickle
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import pyogrio
import shapely

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from common import RAW  # noqa: E402

BOX = (2697000, 1109000, 2716000, 1139000)
LAYERS = ["TLM_STRASSE", "TLM_STEHENDES_GEWAESSER", "TLM_FLIESSGEWAESSER", "TLM_EINZELBAUM", "TLM_BODENBEDECKUNG", "TLM_EISENBAHN", "TLM_MAUER",
          "TLM_STAUBAUTE", "TLM_VERKEHRSBAUTE_LIN", "TLM_VERKEHRSBAUTE_PLY", "TLM_VERKEHRSAREAL", "TLM_VERBAUUNG", "TLM_FREIZEITAREAL", "TLM_NUTZUNGSAREAL", "TLM_EINZELOBJEKT",
          "TLM_UEBRIGE_BAHN"]


def read(layer):
    src = "/vsizip/" + str(next(RAW.glob("swisstlm3d*.gdb.zip")))
    try:
        meta, _, geom, fields = pyogrio.raw.read(src, layer=layer, bbox=BOX)
    except pyogrio.errors.DataLayerError as e:
        raise SystemExit(f"{layer}: {e}") from e
    names = list(meta["fields"])
    return layer, list(zip(shapely.from_wkb(geom), [{n: fields[i][k] for i, n in enumerate(names)} for k in range(len(geom))]))


if __name__ == "__main__":
    with ProcessPoolExecutor(4) as ex:
        out = dict(ex.map(read, LAYERS))
    pickle.dump(out, open(RAW / "tlm.pkl", "wb"))
    for k, v in out.items():
        print(k, len(v), dict(Counter(str(r.get("OBJEKTART")) for _, r in v).most_common(24)))
