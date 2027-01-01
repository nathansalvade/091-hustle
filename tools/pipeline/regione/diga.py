"""Le due opere piu' riconoscibili della valle, modellate sulle misure in `regione.json`: diga di Contra e Ponte dei Salti."""
import numpy as np

from maglie import STONE, TRIM, side
from piano import REG

CONCRETE = np.array([178.0, 174, 165])


def polar(c, deg, r):
    t = np.radians(np.asarray(deg, float))
    return np.stack([c[0] + np.cos(t) * r, c[1] + np.sin(t) * r], -1)


def diga(o):
    d = REG["diga"]
    c, r0, r1, top, su = d["centro"], d["interno"], d["esterno"], d["cresta"], o.su
    a0, a1 = d["angoli"]
    # si percorre da ovest a est (angolo decrescente): la valle resta a destra
    deg = np.arange(a1, a0 - 0.1, -1.0)
    ground = lambda r: su.z(*polar(c, deg, r).T)
    foot = np.nanmin([ground(r) for r in np.arange(190, 205, 2.0)], 0)
    spill = np.zeros(len(deg), bool)
    for s0, s1 in d["scaricatori"]:
        spill |= (deg >= s0) & (deg <= s1)
    chute = {}
    for s0, s1 in d["scaricatori"]:
        n = 6
        inner = 1 if s0 > 90 else -1  # verso il centro della diga gli scivoli sono piu' lunghi
        for k in range(n):
            b0, b1 = s0 + (s1 - s0) * k / n, s0 + (s1 - s0) * (k + 1) / n
            t = (k + 0.5) / n
            L = 13 + 13 * ((1 - t) if inner > 0 else t)
            r = np.arange(r0, r0 - L - 0.5, -1.0)
            z = np.array([np.nanmedian(su.z(*polar(c, np.linspace(b0 + 0.5, b1 - 0.5, 7), q).T)) for q in r])
            z[0] = min(z[0], top - 2.2)
            chute[b0, b1] = (r, np.minimum.accumulate(np.convolve(np.pad(z, 1, mode="edge"), [.25, .5, .25], "valid")))

    # il corpo della diga lo disegna la maglia: il rilievo sotto si abbassa al fondovalle
    def body(E, N, z):
        x, y = E - c[0], N - c[1]
        r, t = np.hypot(x, y), np.degrees(np.arctan2(y, x))
        on = (t > a0 + 1.5) & (t < a1 - 1.5)
        low = np.interp(t, deg[::-1], foot[::-1]) - 2
        out = np.where(on & (r > r0 - 6) & (r < r1 - 1), np.minimum(z, low), z)
        out = np.where(on & (r >= r1 - 1) & (r < r1 + 14), np.minimum(out, 412), out)
        for (b0, b1), (rr, zz) in chute.items():
            m = (t >= b0) & (t <= b1) & (r <= r0) & (r > rr[-1])
            out = np.where(m, np.minimum(z, np.interp(-r, -rr, zz)) - 1.2, out)
        return out
    p = polar(c, deg, r1 + 16)
    q = polar(c, deg, r0 - 30)
    b = np.vstack([p, q])
    su.patch((*b.min(0), *b.max(0)), body)
    foot = np.nanmin([ground(r) for r in (196, 200, 203)], 0)

    mid = polar(c, 90, r0)
    muri, strade = o.at(mid, "muri"), o.at(mid, "strade")
    tone = lambda i, k: np.append(CONCRETE * (0.93 + 0.05 * np.sin(i * 1.7) + 0.035 * np.sin(k * 2.3 + i * 0.4)), TRIM)
    H = np.array([0, 6, 14, 24, 36, 50, 66, 84, 104, 126, 150, 176, 204, 222.0])
    ring = lambda r, z: np.column_stack([polar(c, deg, r), np.broadcast_to(z, deg.shape)])
    # paramento di valle e di monte, a corsi: ogni corso ha un tono appena diverso, come i getti veri
    for k in range(len(H) - 1):
        zt, zb = top - H[k], np.maximum(top - H[k + 1], foot - 3)
        rt, rb = r0 - 4.5 * (H[k] / 200) ** 1.5, r0 - 4.5 * ((top - zb) / 200) ** 1.5
        live = np.minimum(zt, zb) < zt - 0.05
        hi, lo = ring(1, zt), np.column_stack([polar(c, deg, 1.0), zb])
        hi[:, :2], lo[:, :2] = polar(c, deg, rt), np.stack([c[0] + np.cos(np.radians(deg)) * rb, c[1] + np.sin(np.radians(deg)) * rb], -1)
        for i in range(len(deg) - 1):
            if live[i] or live[i + 1]:
                muri.loft(lo[i:i + 2], hi[i:i + 2], tone(i // 4, k), v=(50 - H[k + 1], 50 - H[k]))
        if H[k] < 60:
            a, b_ = ring(r1 + 12 * min(1, H[k + 1] / 56), top - H[k + 1]), ring(r1 + 12 * min(1, H[k] / 56), zt)
            muri.loft(a[::-1], b_[::-1], (*(CONCRETE * 0.86), TRIM), v=(50 - H[k + 1], 50 - H[k]))
    # coronamento: carreggiata, parapetti
    strade.loft(ring(r1 - 0.35, top)[::-1], ring(r0 + 0.35, top)[::-1], (150, 148, 142, 0), v=(0, 7))
    for r, s in ((r0 + 0.2, -1), (r1 - 0.2, 1)):
        for off, order in ((-0.2, 1), (0.2, -1)):
            lo, hi = ring(r + off, top - 0.4), ring(r + off, top + 1.0)
            muri.loft(lo[::order], hi[::order], (*CONCRETE, TRIM), v=(3, 4.4))
        muri.loft(ring(r - 0.2, top + 1.0), ring(r + 0.2, top + 1.0), (*(CONCRETE * 1.05), TRIM), v=(3, 3.4))
    # scaricatori: scivoli fra setti
    walls = set()
    for (b0, b1), (rr, zz) in chute.items():
        t = np.linspace(b1, b0, 4)
        for i in range(len(rr) - 1):
            a = np.column_stack([polar(c, t, rr[i + 1]), np.full(4, zz[i + 1])])
            b_ = np.column_stack([polar(c, t, rr[i]), np.full(4, zz[i])])
            muri.loft(a, b_, (*(CONCRETE * (0.98 - 0.03 * (i % 3))), TRIM), v=(10 + i, 11 + i))
        lip = np.column_stack([polar(c, t, rr[-1]), np.full(4, zz[-1])])
        muri.loft(lip - [0, 0, 7], lip, (*(CONCRETE * 0.85), TRIM), v=(3, 10))
        for b in (b0, b1):
            if b in walls:
                continue
            walls.add(b)
            q = np.column_stack([polar(c, np.full(len(rr), b), rr), zz])
            for off, order in ((-0.45, 1), (0.45, -1)):
                s_ = side(q, zz - 4, off), side(q, np.maximum(zz + 2.8, np.minimum(top, zz + 6 - np.arange(len(zz)))), off)
                muri.loft(s_[0][::order], s_[1][::order], (*(CONCRETE * 0.96), TRIM), v=(3, 10))
            up = np.maximum(zz + 2.8, np.minimum(top, zz + 6 - np.arange(len(zz))))
            muri.loft(side(q, up, -0.45), side(q, up, 0.45), (*(CONCRETE * 1.04), TRIM), v=(3, 4))
            e = q[-1]
            u = (q[-1] - q[-2])[:2]
            muri.box(e[:2], u, (0.2, 0.45), e[2] - 7, up[-1], (*(CONCRETE * 0.95), TRIM))
    # piccola piattaforma sporgente a meta' del coronamento
    p = polar(c, d["piattaforma"], r0 - 1.1)
    muri.box(p, polar(c, d["piattaforma"] + 90, 1) - np.array(c), (1.6, 1.4), top + 0.6, top + 0.9, (70, 96, 140, TRIM))
    o.keep = getattr(o, "keep", [])
    print("diga: altezza dal fondovalle %.0f m" % (top - np.nanmin(foot)))


def salti(o):
    s = REG["salti"]
    a, b = np.array(s["a"]), np.array(s["b"])
    L = np.hypot(*(b - a))
    t = np.arange(0, L + 0.01, 0.5)
    p = a + (b - a) * (t / L)[:, None]
    q = np.array(s["quote"])
    # curva morbida fra le quote misurate
    z = np.interp(t, q[:, 0], q[:, 1])
    z = np.convolve(np.pad(z, 3, mode="edge"), np.ones(7) / 7, "valid")
    g0, g1 = o.su.z(*p[:1].T)[0], o.su.z(*p[-1:].T)[0]
    z = z + np.clip(1 - t / 5, 0, 1) * (g0 - z[0]) + np.clip(1 - (L - t) / 5, 0, 1) * (g1 - z[-1])
    hw = s["larghezza"] / 2
    from scipy.spatial import cKDTree
    tree = cKDTree(p)

    def under(E, N, h):
        d, i = tree.query(np.column_stack([E.ravel(), N.ravel()]))
        d, i = d.reshape(E.shape), i.reshape(E.shape)
        arch = np.zeros(E.shape, bool)
        for c, r, _ in s["archi"]:
            arch |= np.abs(t[i] - c) < r - 0.8
        return np.where((d < hw + 1.2) & (i > 1) & (i < len(p) - 2), np.minimum(h, z[i] - np.where(arch, 2.5, 0.45)), h)
    o.su.patch((*p.min(0) - 3, *p.max(0) + 3), under)
    ground = np.nanmin([o.su.z(*side(p, z, k)[:, :2].T) for k in (-hw, 0, hw)], 0)
    bottom = np.minimum(ground - 1.0, z - 0.6)
    for c, r, rise in s["archi"]:
        u = (t - c) / r
        m = np.abs(u) < 1
        crown = np.interp(c, t, z) - 0.62
        bottom = np.where(m, np.minimum(crown - rise * (1 - np.sqrt(np.maximum(1 - u * u, 0))), z - 0.5), bottom)
    mid = p[len(p) // 2]
    muri, strade = o.at(mid, "muri"), o.at(mid, "strade")
    stone = (172, 166, 152, STONE)
    strade.loft(side(p, z, -hw), side(p, z, hw), (176, 170, 156, 0), v=(0, 2 * hw))
    top = z + 0.28
    muri.loft(side(p, bottom, hw + 0.22)[::-1], side(p, top, hw + 0.22)[::-1], stone, v=((43 + bottom - z)[::-1], (43 + top - z)[::-1]))
    muri.loft(side(p, bottom, -hw - 0.22), side(p, top, -hw - 0.22), stone, v=(43 + bottom - z, 43 + top - z))
    muri.loft(side(p, bottom, hw + 0.22), side(p, bottom, -hw - 0.22), stone, v=(3, 5))
    for k in (1, -1):
        f = (lambda x: x) if k > 0 else (lambda x: x[::-1])
        muri.loft(f(side(p, z, k * hw)), f(side(p, top, k * hw)), stone, v=(3, 3.3))
        muri.loft(f(side(p, top, k * hw)), f(side(p, top, k * (hw + 0.22))), (196, 190, 176, TRIM), v=(3, 3.2))
    o.decks.append({"p": np.column_stack([p, z]), "w": 2 * hw, "k": "salti"})
