"""Espansione da Minusio a Sonogno: tutti i passi, nell'ordine giusto. Uso: python tools/pipeline/regione/build.py [passo da cui ripartire]

Va dopo `tools/pipeline/build.py`: ai bordi della citta' usa le sue quote. Ogni blocco da 1 km passa dagli stessi moduli della citta'.
"""
import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from piano import blocks

HERE = Path(__file__).parent
WORKERS = 3  # un blocco occupa fino a 3 GB di memoria
# (nome, comandi, True se si ripete per ogni blocco)
STEPS = [
    ("scarica", ["regione/scarica.py"], False),
    ("tlm", ["regione/tlm.py"], False),
    ("prepara", ["regione/prepara.py"], False),
    ("blocchi", ["regione/chiome.py", "regione/suolo.py", "buildings.py", "trees.py", "props.py"], True),
    ("foto", ["regione/paesaggio.py foto"], False),
    ("monti", ["regione/paesaggio.py monti"], False),
    ("opere", ["regione/opere.py"], False),
    ("vicino", ["regione/paesaggio.py vicino"], False),
    ("impacchetta", ["regione/impacchetta.py"], False),
]


def run(commands, env=None):
    for c in commands:
        script, *args = c.split()
        subprocess.run([sys.executable, str(HERE.parent / script), *args], check=True, env=env)


def block(commands, e, n):
    run(commands, {**os.environ, "BLOCCO": f"{e},{n}"})


def main():
    names = [s[0] for s in STEPS]
    for name, commands, each in STEPS[names.index(sys.argv[1]) if len(sys.argv) > 1 else 0:]:
        t = time.time()
        print(f"== {name}", flush=True)
        if each:
            with ThreadPoolExecutor(WORKERS) as ex:
                list(ex.map(lambda b: block(commands, *b), blocks()))
        else:
            run(commands)
        print(f"   {time.time() - t:.0f} s", flush=True)


if __name__ == "__main__":
    main()
