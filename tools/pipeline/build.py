"""Pipeline della citta': download, estrazione, conversione. Uso: python tools/pipeline/build.py

Minusio, Tenero, Gordola e la Verzasca, con le montagne sullo sfondo, vengono dopo: `regione/build.py`.
"""
import json
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).parent
STEPS = ["download", "extract_vectors", "extract_vegetation", "parse_buildings", "ground", "buildings",
         "trees", "props"]


def main():
    from common import CFG, OUT, tiles
    OUT.mkdir(parents=True, exist_ok=True)
    first = STEPS.index(sys.argv[1]) if len(sys.argv) > 1 else 0
    for s in STEPS[first:]:
        t = time.time()
        print(f"== {s}", flush=True)
        subprocess.run([sys.executable, str(HERE / f"{s}.py")], check=True)
        print(f"   {time.time() - t:.0f} s", flush=True)
    meta = {"origin": CFG["origin"], "tileSize": CFG["tileSize"], "area": CFG["area"], "tiles": [[a, b] for a, b, _, _ in tiles()],
            "sources": CFG["sources"]}
    (OUT / "world.json").write_text(json.dumps(meta))


if __name__ == "__main__":
    main()
