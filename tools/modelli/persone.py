"""Genera protagonista e passanti: python tools/modelli/persone.py [nome ...]"""
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from comune import USCITA, bell, smooth
from umano import build

su = lambda t, a: t["y"] > 0.98
giu = lambda t, a: t["y"] <= 0.98
S = "sys/clothes/"

PERSONE = {}
def largo(k, alto=0.93):
    """Pantaloni piu' ampi: allarga ogni gamba attorno al proprio asse, sempre di piu' verso l'orlo."""
    def f(q, P):
        o = q.copy()
        m = q[:, 1] < alto
        for s in (-1, 1):
            i = m & (q[:, 0] * s > 0)
            y = q[i, 1]
            cx, cz = s * 0.105, 0.012
            g = 1 + k * smooth(alto, 0.62, y) * (1 - 0.25 * bell(y - 0.12, 0.08))
            x = np.maximum((cx + (q[i, 0] - cx) * g) * s, 0.012) * s
            o[i, 0], o[i, 2] = x, cz + (q[i, 2] - cz) * g
        return o
    return f


camicia = lambda t, a: t["y"] > 0.98 and a[..., 0].mean() > a[..., 1].mean() * 1.25
giacca = lambda t, a: t["y"] > 0.98 and a[..., 0].mean() <= a[..., 1].mean() * 1.25

PERSONE["eroe"] = dict(
    corpo=dict(maschio=1.0, eta=26, muscoli=0.68, peso=0.47, statura=0.6, proporzioni=0.85),
    tratti={"nose/nose-hump-decr": 0.35, "chin/chin-width-incr": 0.3, "chin/chin-prominent-incr": 0.25, "cheek/*-cheek-bones-incr": 0.55, "cheek/*-cheek-volume-decr": 0.4, "eyebrows/eyebrows-trans-down": 0.25},
    statura_m=1.80, pelle=dict(da="sys/skins/young_caucasian_male2/young_lightskinned_male_diffuse2.png", colore=0xF4DECF, saturazione=0.94),
    occhi=dict(da="sys/eyes/low-poly", tex="sys/eyes/materials/brownlight_eye.png", saturazione=0.7), sopracciglia=dict(da="sys/eyebrows/eyebrow001", colore=0x3A2A20), ciglia=dict(da="sys/eyelashes/eyelashes01", colore=0x1C1411),
    capelli=dict(da="sys/hair/short02", colore=0x3B2719, punte=0x6A4A31, ciuffi=(1600, 0.028, 0.006, 3, 0.0034)),
    abiti=[dict(da=S + "male_casualsuit05", rilievo=1.2, forma=largo(0.20), tinte=[
               dict(dove=giacca, modo="tinta", colore=0x1B2740, trama="cotone", disegno=0.7), dict(dove=camicia, modo="tinta", colore=0xE9E3D6, trama="maglia"),
               dict(dove=giu, modo="naturale", colore=0xE6EEF4, saturazione=0.62, gamma=0.86)]),
           dict(da=S + "shoes06", tinte=[dict(modo="tinta", colore=0xCFCBC1, disegno=1.0)])])

if __name__ == "__main__":
    todo = sys.argv[1:] or list(PERSONE)
    USCITA.mkdir(parents=True, exist_ok=True)
    def one(n):
        build(n, PERSONE[n], USCITA, side=2048 if n == "eroe" else 1024, lods=(1.0,) if n == "eroe" else (1.0, 0.18))
    for n in todo:
        one(n)
