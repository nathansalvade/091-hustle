"""Alberi: posizione da swissTLM3D e swissSURFACE3D, altezza e chioma dal LiDAR, specie da OSM quando c'e'."""
import pickle
from collections import Counter

import numpy as np
import shapely
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

import osm
from common import AREA, BLOCK, CACHE, OE, OH, ON, OUT, Grid, game_ground

BROAD, CONIFER, CYPRESS, PALM, SHRUB, PLANE, EVERGREEN, BLOOM = range(8)
EVER = ("Magnolia", "Cinnamomum", "Quercus ilex", "Laurus", "Olea", "Camellia", "Ilex", "Ligustrum")


def mountain(pts, h, kind, z, dice):
    """Sopra i 400 m niente specie da lungolago. Faggi, castagni e betulle in basso, poi sempre piu' abeti e larici: a macchie, con proporzioni verosimili."""
    up = z > 400
    kind[up & np.isin(kind, (PALM, EVERGREEN, PLANE))] = BROAD
    patch = 0.5 + 0.25 * (np.sin(pts[:, 0] / 61 + 1.7 * np.sin(pts[:, 1] / 83)) + np.sin(pts[:, 1] / 47 + 1.3 * np.sin(pts[:, 0] / 71)))
    share = np.interp(z, (400, 700, 950, 1300, 1700), (0.02, 0.10, 0.32, 0.62, 0.9)) * (0.35 + 1.3 * patch)
    kind[up & (h > 6) & np.isin(kind, (BROAD, CYPRESS))] = BROAD
    kind[up & (h > 6) & (kind == BROAD) & (dice < share)] = CONIFER


def main():
    ground = game_ground()
    chm = np.clip(np.load(CACHE / "veg.npz")["chm"], 0, 45)
    s = np.load(CACHE / "surf.npz")
    foot = np.load(CACHE / "roofz.npy") > 0
    grid = Grid(ndi.maximum_filter(chm, 3), AREA["eMin"], AREA["nMax"], 0.5)
    sm = ndi.gaussian_filter(chm, 1.2)
    top5 = ndi.maximum_filter(chm, 5)

    def h_at(e, n):
        c = np.clip(((e - AREA["eMin"]) * 2).astype(int), 0, chm.shape[1] - 1)
        r = np.clip(((AREA["nMax"] - n) * 2).astype(int), 0, chm.shape[0] - 1)
        return top5[r, c]

    inside = lambda p: (p[:, 0] > AREA["eMin"]) & (p[:, 0] < AREA["eMax"]) & (p[:, 1] > AREA["nMin"]) & (p[:, 1] < AREA["nMax"])
    tlm = np.array([(g.x, g.y) for g, _ in pickle.load(open(CACHE / "tlm.pkl", "rb"))["TLM_EINZELBAUM"]]).reshape(-1, 2)
    tlm = tlm[inside(tlm)]
    tlm = tlm[h_at(*tlm.T) > 2.5]
    peak = (sm == ndi.maximum_filter(sm, 9)) & (sm > 2.5)
    r, c = np.nonzero(peak)
    lid = np.column_stack([AREA["eMin"] + (c + .5) / 2, AREA["nMax"] - (r + .5) / 2])
    # una cima LiDAR vale solo se swissTLM3D non ha gia' quell'albero
    hl = h_at(*lid.T)
    lid = lid[cKDTree(tlm).query(lid)[0] > np.clip(hl * 0.35, 2.5, 6)]
    ot = [(p, g) for p, g in osm.load()[0] if g.get("natural") == "tree"]
    op = np.array([p for p, _ in ot]).reshape(-1, 2)
    ok = inside(op)
    ot, op = [t for t, k in zip(ot, ok) if k], op[ok]
    base = np.concatenate([tlm, lid])
    extra = op[cKDTree(base).query(op)[0] > 3.0]
    pts = np.concatenate([base, extra])
    n_src = (len(tlm), len(lid), len(extra))
    h = h_at(*pts.T)
    known = np.arange(len(pts)) >= len(base)
    h = np.where(known & (h < 2.5), 6.0, h)
    near, which = cKDTree(op).query(pts)
    # raggio della chioma: dove l'altezza media scende sotto meta'
    rad = np.full(len(pts), np.nan)
    ang = np.linspace(0, 2 * np.pi, 12, endpoint=False)
    alive = np.ones(len(pts), bool)
    for k in np.arange(1.0, 8.1, 0.5):
        v = np.mean([grid(pts[:, 0] + np.cos(a) * k, pts[:, 1] + np.sin(a) * k) for a in ang], 0)
        alive &= v > h * 0.45
        rad[alive] = k
    nn = cKDTree(pts).query(pts, k=2)[0][:, 1]
    # sagoma stretta solo se la chioma misurata lo e' davvero e l'albero non e' soffocato dai vicini
    ratio, alone = np.nan_to_num(h / rad), nn > 3
    kind = np.full(len(pts), BROAD)
    kind[(ratio > 6.5) & (h > 8) & alone] = CYPRESS
    kind[(ratio > 4) & (ratio <= 6) & (h > 13) & alone] = CONIFER
    kind[h < 3.6] = SHRUB
    for i in np.flatnonzero(near < 4):
        t = ot[which[i]][1]
        if t.get("leaf_type") == "palm" or t.get("genus") in ("Jubaea", "Trachycarpus", "Phoenix"):
            kind[i] = PALM
        elif t.get("leaf_type") == "needleleaved":
            kind[i] = CONIFER
        elif t.get("leaf_type") == "broadleaved":
            kind[i] = BROAD
    rad = np.where(np.isfinite(rad), rad, h * 0.3)
    # Dove la specie non e' nota se ne sceglie una plausibile per il Lago Maggiore: palme e sempreverdi vicino all'acqua,
    # platani per le grandi chiome lungo le strade, cespugli fioriti nei giardini. Il sorteggio dipende dalla posizione.
    named = near < 4
    dice = np.modf(np.abs(np.sin(pts[:, 0] * 12.9898 + pts[:, 1] * 78.233) * 43758.5453))[0]
    cell = lambda a: a[np.clip(((AREA["nMax"] - pts[:, 1]) * 4).astype(int), 0, a.shape[0] - 1), np.clip(((pts[:, 0] - AREA["eMin"]) * 4).astype(int), 0, a.shape[1] - 1)]
    shore, street = cell(ndi.distance_transform_edt(~s["lake"]) / 4), cell(ndi.distance_transform_edt(~s["carriage"]) / 4)
    free = (kind == BROAD) & ~named
    slim = free & (h > 3.6) & (h < 9.5) & (rad < 2.6) & alone
    kind[slim & (dice < np.where(shore < 170, 0.42, 0.07))] = PALM
    kind[(kind == BROAD) & (h > 8.5) & (rad > 2.6) & (street < 9) & (dice < 0.6)] = PLANE
    kind[(kind == BROAD) & ~named & (dice > np.where(shore < 260, 0.70, 0.84))] = EVERGREEN
    kind[(kind == SHRUB) & (dice < 0.22)] = BLOOM
    for i in np.flatnonzero(named):
        t = ot[which[i]][1]
        name = " ".join(t.get(k, "") for k in ("genus", "species", "taxon"))
        if "Platanus" in name:
            kind[i] = PLANE
        elif any(e in name for e in EVER):
            kind[i] = EVERGREEN
    if BLOCK:
        mountain(pts, h, kind, ground(*pts.T), dice)
    lo = np.array([0.24, 0.17, 0.11, 0.2, 0.35, 0.26, 0.24, 0.35])[kind]
    rad = np.clip(np.minimum(rad, np.maximum(nn * 0.95, 1.0)), h * lo, h * 0.55)
    rad = np.where(kind == PALM, np.clip(rad, 1.3, 2.0), rad)
    # il tronco non puo' stare in una casa, in strada o nel lago: si sposta al suolo libero piu' vicino
    bad = ndi.binary_dilation(foot, iterations=3) | s["carriage"] | s["lake"] | s["rail"]
    dist, ix = ndi.distance_transform_edt(bad, return_indices=True)
    c = np.clip(((pts[:, 0] - AREA["eMin"]) * 4).astype(int), 0, bad.shape[1] - 1)
    r = np.clip(((AREA["nMax"] - pts[:, 1]) * 4).astype(int), 0, bad.shape[0] - 1)
    move = dist[r, c] * 0.25
    pts[:, 0] = np.where(move > 0, AREA["eMin"] + (ix[1][r, c] + .5) / 4, pts[:, 0])
    pts[:, 1] = np.where(move > 0, AREA["nMax"] - (ix[0][r, c] + .5) / 4, pts[:, 1])
    keep = move < np.maximum(3.0, rad * 0.7)
    # tronchi sovrapposti dopo lo spostamento
    for i, j in cKDTree(pts).query_pairs(1.2):
        if keep[i] and keep[j]:
            keep[max(i, j)] = False
    pts, h, rad, kind = pts[keep], h[keep], rad[keep], kind[keep]
    y = ground(*pts.T) - OH
    out = np.column_stack([pts[:, 0] - OE, y, ON - pts[:, 1], h, rad, kind]).astype("<f4")
    out.tofile(OUT / "trees.bin")
    print(f"alberi: {len(out)} (swissTLM3D {n_src[0]}, solo LiDAR {n_src[1]}, solo OSM {n_src[2]}; scartati {int((~keep).sum())})",
          Counter(kind.tolist()), "altezza mediana", np.median(h))


if __name__ == "__main__":
    main()
