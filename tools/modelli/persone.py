"""Genera protagonista e passanti: python tools/modelli/persone.py [nome ...]"""
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from comune import FONTI, USCITA, bell, smooth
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


def calza(q, P):
    """Calzini sottili: sotto i pantaloni non devono spuntare."""
    o = q.copy()
    for s in (-1, 1):
        i = (q[:, 0] * s > 0) & (q[:, 1] > 0.09)
        c, k = q[i][:, [0, 2]].mean(0), 1 - 0.22 * smooth(0.09, 0.14, q[i, 1])
        o[i, 0], o[i, 2] = c[0] + (q[i, 0] - c[0]) * k, c[1] + (q[i, 2] - c[1]) * k
    return o


def vita(q, P):
    """Gonna stretta in vita, dove ci passa sopra la maglia."""
    top = q[:, 1].max()
    k = 1 - 0.16 * smooth(top - 0.20, top - 0.06, q[:, 1])
    c = q[q[:, 1] > top - 0.1].mean(0)
    return np.stack([c[0] + (q[:, 0] - c[0]) * k, q[:, 1], c[2] + (q[:, 2] - c[2]) * k], 1)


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


# ---- passanti: vestiti in tinte chiare dove il gioco applica i colori (zona 1 e 2) ----
BIANCO, C, H = 0xE8E6E1, "{}/clothes/", "hair/hair/"
tee = lambda z=1, **k: dict(modo="tinta", colore=BIANCO, zona=z, **({"trama": "maglia", "disegno": 0.0} | k))
panno = lambda z=2, **k: dict(modo="tinta", colore=BIANCO, zona=z, **({"trama": "cotone", "disegno": 0.8} | k))
jeans = lambda **k: dict(modo="naturale", **({"colore": 0xE6EEF4, "saturazione": 0.6, "gamma": 0.86} | k))
tinto = lambda c, **k: dict(modo="tinta", colore=c, **({"disegno": 0.9} | k))
sopra = lambda y: (lambda t, a: t["y"] > y)
sotto = lambda y: (lambda t, a: t["y"] <= y)


def testa(pelle, tono=0xF4DECF, occhi="brown", capelli=None, colore=0x2A1D15, punte=None, ciuffi=None, sopracc="001", ciglia="01", satura=0.92, scosta=0):
    q = dict(pelle=dict(da=pelle, colore=tono, saturazione=satura), occhi=dict(da="sys/eyes/low-poly", tex=f"sys/eyes/materials/{occhi}_eye.png", saturazione=0.75),
             sopracciglia=dict(da=f"sys/eyebrows/eyebrow{sopracc}", colore=colore), ciglia=dict(da=f"sys/eyelashes/eyelashes{ciglia}", colore=0x1C1411))
    if capelli:
        q["capelli"] = dict(da=capelli, colore=colore, punte=punte or colore) | (dict(ciuffi=ciuffi) if ciuffi else {}) | dict(scosta=scosta)
    return q


def pelle(n):
    return f"sys/skins/{n}/" + next(p.name for p in sorted((FONTI / "packs/sys/skins" / n).glob("*.png")))


def persona(nome, corpo, statura, viso, abiti, tratti=None):
    PERSONE[nome] = dict(corpo=dict(maschio=0.0, eta=26, muscoli=0.5, peso=0.5, statura=0.5, proporzioni=0.8) | corpo, tratti=tratti or {}, statura_m=statura, abiti=abiti) | viso


def crea():
    M, F = dict(maschio=1.0), dict(maschio=0.0)
    scarpe = lambda n, c, **k: dict(da=S + f"shoes{n}", forma=calza, tinte=[tinto(c, **k)])
    persona("studente", M | dict(eta=21, muscoli=0.45, peso=0.38), 1.78, testa(pelle("young_caucasian_male"), occhi="bluegreen", capelli="sys/hair/short04", colore=0x4A3423, punte=0x7A5A3C, ciuffi=(1100, 0.03, 0.008, 5, 0.0034)),
            [dict(da=S + "male_casualsuit02", forma=largo(0.22), tinte=[tee() | dict(dove=su), jeans(gamma=1.25) | dict(dove=giu)]), scarpe("06", 0xE4E1DA)], {"nose/nose-scale-horiz-decr": 0.3})
    persona("impiegato", M | dict(eta=44, peso=0.55), 1.77, testa(pelle("middleage_caucasian_male"), occhi="grey", capelli="sys/hair/short01", colore=0x3E3833, punte=0x8A847C, ciuffi=(900, 0.02, 0.003, 7, 0.0032)),
            [dict(da=S + "male_elegantsuit01", tinte=[dict(dove=lambda t, a: a.mean() < 0.33, modo="tinta", colore=0xD8D8DA, zona=1, disegno=0.8, trama="cotone"), dict(modo="naturale")]), scarpe("03", 0x1C1714)], {"chin/chin-width-incr": 0.3, "stomach/stomach-tone-decr": 0.3})
    persona("pensionato", M | dict(eta=74, muscoli=0.35, peso=0.62, statura=0.4), 1.69, testa(pelle("old_caucasian_male"), occhi="blue", capelli="sys/hair/short01", scosta=-0.012, colore=0xB9B6B0, punte=0xE6E3DD, sopracc="003"),
            [dict(da=C.format("shirts") + "toigo_fisherman_sweater", scosta=0.013, tinte=[tee(disegno=0.9)]), dict(da=C.format("pants") + "toigo_wool_pants", forma=largo(0.16), tinte=[panno()]), dict(da=S + "fedora01", tinte=[tinto(0x4A4640, trama="cotone")]), scarpe("01", 0x4A2E1C)])
    persona("operaio", M | dict(eta=38, muscoli=0.75, peso=0.6), 1.80, testa(pelle("middleage_african_male"), tono=0xF2E6DE, capelli="sys/hair/short01", colore=0x15110F, punte=0x2A2421, satura=0.85),
            [dict(da=S + "male_worksuit01", tinte=[dict(modo="naturale", saturazione=0.62, gamma=1.35)]), scarpe("02", 0x6B5236)], {"head/head-square": 0.4})
    persona("ragazzo", M | dict(eta=19, muscoli=0.55, peso=0.35, statura=0.7), 1.84, testa(pelle("young_african_male"), tono=0xF2E6DE, satura=0.85, colore=0x14100E),
            [dict(da=S + "male_casualsuit02", forma=largo(0.34), rilievo=1.4, tinte=[tee() | dict(dove=su), jeans(gamma=0.7, saturazione=0.35) | dict(dove=giu)]), dict(da=C.format("hats01") + "toigo_maga_hat", tinte=[dict(modo="tinta", colore=0xE8E6E1, zona=2, disegno=0.0)]), scarpe("05", 0xECEAE4)])
    persona("signore", M | dict(eta=52, muscoli=0.4, peso=0.82), 1.75, testa(pelle("middleage_caucasian_male"), occhi="brown", colore=0x4A3B30, sopracc="005"),
            [dict(da=C.format("shirts") + "namuhekam_male_polo_shirt", scosta=0.013, tinte=[tee(disegno=0.6)]), dict(da=C.format("pants") + "cortu_cargo_pants", forma=largo(0.10), tinte=[panno()]), scarpe("01", 0x5A3A22)], {"stomach/stomach-pregnant-incr": 0.28, "chin/chin-jaw-drop-incr": 0.2})
    persona("turista", M | dict(eta=33, muscoli=0.5, peso=0.45, origine={"asian": 1}), 1.74, testa(pelle("young_asian_male"), capelli="sys/hair/short02", colore=0x17120F, punte=0x3A302A, ciuffi=(1200, 0.024, 0.006, 4, 0.0034)),
            [dict(da=S + "male_casualsuit03", forma=largo(0.14), tinte=[dict(dove=su, modo="tinta", colore=BIANCO, zona=1, disegno=0.75), jeans(saturazione=0.45, gamma=1.1) | dict(dove=giu)]), dict(da=C.format("glasses01") + "spamrakuen_tbm_glasses_frames_01", densita=2.0, tinte=[tinto(0x1A1A1C, disegno=0)]), scarpe("06", 0x5C5F66)])
    persona("bambino", M | dict(eta=9.5, muscoli=0.5, peso=0.45), 1.38, testa(pelle("young_caucasian_male2"), occhi="brownlight", capelli="sys/hair/short02", colore=0x5A3D26, punte=0x94704A, ciuffi=(1000, 0.026, 0.006, 6, 0.0034)),
            [dict(da=S + "male_casualsuit04", forma=largo(0.22, 0.70), tinte=[dict(dove=sopra(0.72), **tee()), jeans() | dict(dove=sotto(0.72))]), scarpe("06", 0xD8553A)])
    persona("ragazza", F | dict(eta=22, muscoli=0.5, peso=0.42, seno=0.5), 1.68, testa(pelle("young_caucasian_female"), occhi="green", capelli="sys/hair/ponytail01", colore=0x5B3A22, punte=0xA8794B, sopracc="009", ciglia="03"),
            [dict(da=S + "female_casualsuit01", forma=largo(0.10), tinte=[tee() | dict(dove=su), jeans(gamma=0.95) | dict(dove=giu)]), scarpe("05", 0xEFECE6)])
    persona("donna", F | dict(eta=41, muscoli=0.5, peso=0.5, seno=0.55), 1.70, testa(pelle("middleage_caucasian_female"), occhi="brownlight", capelli="sys/hair/bob01", colore=0x5A2F1C, punte=0x9A5A36, sopracc="010", ciglia="02"),
            [dict(da=S + "female_elegantsuit01", tinte=[dict(dove=su, modo="tinta", colore=BIANCO, zona=1, disegno=0.6), panno() | dict(dove=giu)]), dict(da=C.format("shoes01") + "toigo_ballet_flats", tinte=[tinto(0x1D1B1C)])])
    persona("nonna", F | dict(eta=76, muscoli=0.35, peso=0.62, statura=0.35, seno=0.6), 1.58, testa(pelle("old_caucasian_female"), occhi="blue", capelli="sys/hair/bob02", colore=0xB4B0AA, punte=0xEAE7E2, sopracc="004"),
            [dict(da=C.format("skirts01") + "toigo_long_full_skirt", aperto=True, forma=vita, tinte=[panno(disegno=0.25)]), dict(da=C.format("shirts") + "toigo_fisherman_sweater", scosta=0.020, tinte=[tee(disegno=0.9)]), scarpe("03", 0x2B2422)])
    persona("sportiva", F | dict(eta=28, muscoli=0.65, peso=0.4), 1.72, testa(pelle("young_african_female"), tono=0xF4E8DF, satura=0.88, capelli="sys/hair/braid01", colore=0x15100E, punte=0x332721, sopracc="008", ciglia="03"),
            [dict(da=C.format("shirts") + "joepal_crude_t-shirt_female", scosta=0.012, tinte=[tee()]), dict(da=S + "female_sportsuit01", scosta=0.002, tinte=[tee() | dict(dove=sopra(1.12)), panno(disegno=0.4) | dict(dove=sotto(1.12))]), scarpe("06", 0xE7E4DD)])
    persona("manager", F | dict(eta=34, muscoli=0.5, peso=0.42, origine={"asian": 1}), 1.69, testa(pelle("young_asian_female"), capelli=H + "toigo_blunt_bob", colore=0x15110F, punte=0x3E342E, sopracc="011", ciglia="03"),
            [dict(da=C.format("suits01") + "toigo_female_double-breasted_suit", tinte=[dict(dove=lambda t, a: a.mean() < 0.42, modo="tinta", colore=0xD8D8DA, zona=1, disegno=0.8), dict(modo="naturale")]), dict(da=C.format("shoes01") + "toigo_ankle_boots_female", tinte=[tinto(0x231C19)])])
    persona("estiva", F | dict(eta=25, muscoli=0.5, peso=0.44, seno=0.5), 1.71, testa("skins/skins/toigo_light_skin_female_bronze/" + next(p.name for p in sorted((FONTI / "packs/skins/skins/toigo_light_skin_female_bronze").glob("*.png"))), tono=0xF2DCCB, occhi="brown", capelli="sys/hair/long01", colore=0x2B1B12, punte=0x6A4529, sopracc="009", ciglia="03"),
            [dict(da=C.format("dress01") + "toigo_shift_dress", aperto=True, tinte=[tee(disegno=0.4)]), scarpe("05", 0xEFECE6)])
    persona("bambina", F | dict(eta=8.5, muscoli=0.5, peso=0.45), 1.30, testa(pelle("young_caucasian_female2"), occhi="blue", capelli="sys/hair/ponytail01", colore=0x8A6238, punte=0xD8B27A, sopracc="009"),
            [dict(da=C.format("dress01") + "toigo_camisole_dress_with_full_skirt", aperto=True, tinte=[tee(disegno=0.35)]), dict(da=C.format("shoes01") + "toigo_mj_cloth_shoes", tinte=[tinto(0x8E2430)])])
    persona("signora", F | dict(eta=55, muscoli=0.4, peso=0.78, seno=0.7), 1.64, testa(pelle("middleage_african_female"), tono=0xF4E8DF, satura=0.88, capelli="sys/hair/short03", colore=0x1B1512, punte=0x4A3A32, sopracc="010"),
            [dict(da=C.format("pants") + "toigo_wool_pants", forma=largo(0.14), tinte=[panno()]), dict(da=C.format("shirts") + "joepal_crude_t-shirt_female", scosta=0.013, tinte=[tee()]), dict(da=C.format("glasses01") + "spamrakuen_tbm_glasses_frames_01", densita=2.0, tinte=[tinto(0x3A1518, disegno=0)]), scarpe("04", 0x2B2422)])


def uno(n):
    crea()
    try:
        build(n, PERSONE[n], USCITA, side=2048 if n == "eroe" else 1024, lods=(1.0,) if n == "eroe" else (1.0, 0.18), quality=88 if n == "eroe" else 84)
    except (Exception, SystemExit) as e:  # un errore non ferma gli altri
        import traceback
        print("ERRORE", n, e, traceback.format_exc()[-500:])


if __name__ == "__main__":
    crea()
    todo = sys.argv[1:] or list(PERSONE)
    USCITA.mkdir(parents=True, exist_ok=True)
    if len(todo) == 1:
        uno(todo[0])
    else:
        with ProcessPoolExecutor(4) as pool:
            list(pool.map(uno, todo))
