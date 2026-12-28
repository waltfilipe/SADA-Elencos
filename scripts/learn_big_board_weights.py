"""Aprende os pesos do índice do Big Board com o valor de mercado de 2026.

    python scripts/learn_big_board_weights.py

Por função: ln(valor TM) descontado de idade, liga e valor dos companheiros de clube contra o z
de cada medida. Ridge em direção a MANUAL_WEIGHTS, com pesos >= 0 e só nas medidas da função.
Imprime a correlação fora da amostra (8 dobras por clube) dos pesos manuais, aprendidos e da
média, e a média pronta para colar em ``WEIGHTS`` (big_board_index.py). Valor estimado não entra.
Só 2026: nas temporadas passadas o valor gravado é o atual, não o da época.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from scipy.optimize import nnls

from big_board_index import MANUAL_WEIGHTS, build_index
from build_big_board import ROOT, YEAR, load_rows

RIDGE = 1000
FOLDS = 8
KEEP_MANUAL = {"meias"}  # aprender não melhorou


def target(d: pd.DataFrame) -> pd.DataFrame:
    v = d[(d.season == YEAR) & d.value.notna() & d.birth.notna()].copy()
    v["ln"] = np.log(v.value.astype(float))
    club = v.groupby(["league", "club"]).ln
    n = club.transform("size")
    v["mates"] = np.where(n > 1, (club.transform("sum") - v.ln) / (n - 1).clip(lower=1), v.groupby("league").ln.transform("mean"))
    for _, g in v.groupby("role"):
        age = YEAR - g.birth - 26
        X = np.c_[age, age**2, pd.get_dummies(g.league).astype(float), g.mates]
        v.loc[g.index, "y"] = g.ln - X @ np.linalg.lstsq(X, g.ln, rcond=None)[0]
    return v


def fit(Z: np.ndarray, y: np.ndarray, manual: np.ndarray) -> np.ndarray:
    Z, y = Z - Z.mean(0), y - y.mean()
    base = Z @ manual
    scale = max((base @ y) / (base @ base), 0)
    pen = np.sqrt(RIDGE)
    w, _ = nnls(np.vstack([Z, pen * np.eye(len(manual))]), np.r_[y, pen * scale * manual], maxiter=20000)
    return w / w.sum()


def score(Z: np.ndarray, known: np.ndarray, w: np.ndarray) -> np.ndarray:
    return (Z * w).sum(1) / (known * w).sum(1)


def main() -> None:
    repos = {"br": ROOT.parent / "sada-test", "latam": ROOT.parent / "sada-latinoamerica"}
    d = load_rows({site: repo / "data" for site, repo in repos.items()})
    d = d[d.season == YEAR].reset_index(drop=True)
    v = target(d.join(build_index(d, repos)))
    rng = np.random.default_rng(7)
    for role, weights in MANUAL_WEIGHTS.items():
        g = v[v.role == role]
        names, manual = list(weights), np.array(list(weights.values()), float) / 100
        raw = g[[f"z_{m}" for m in names]].astype(float).to_numpy()
        Z, known, y = np.nan_to_num(raw), ~np.isnan(raw), g.y.to_numpy()
        fold = (g.league + g.club.astype(str)).map(lambda c, cache={}: cache.setdefault(c, rng.integers(FOLDS))).to_numpy()
        learned, both = np.zeros(len(g)), np.zeros(len(g))
        for k in range(FOLDS):
            test = fold == k
            w = fit(Z[~test], y[~test], manual)
            learned[test] = score(Z[test], known[test], w)
            both[test] = score(Z[test], known[test], (w + manual) / 2)
        r = [np.corrcoef(x, y)[0, 1] for x in (score(Z, known, manual), learned, both)]
        print(f"{role} (n={len(g)}): manual {r[0]:.3f} · aprendido {r[1]:.3f} · média {r[2]:.3f}")
        final = manual if role in KEEP_MANUAL else (fit(Z, y, manual) + manual) / 2
        print("   ", {m: round(float(100 * w), 1) for m, w in zip(names, final)})


if __name__ == "__main__":
    main()
