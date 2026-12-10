#!/usr/bin/env python3
"""Calibra o Valor SADA v5 (lib/valores.server.ts).

Uso:
  npm run dev                                   # em outro terminal
  python3 scripts/calibrate_valor_v5.py         # lê http://localhost:3000/api/valores/features
  python3 scripts/calibrate_valor_v5.py arquivo.json | URL

As variáveis são calculadas pelo próprio site (valorFeatures) — assim o
treino e a página usam exatamente a mesma conta. O script ajusta uma
regressão ridge sobre ln(valor TM) dos atletas com >=400 min, mede o erro em
validação cruzada agrupada por atleta e grava data/cross-season/valor-model.json.

Só biblioteca padrão — sem numpy/sklearn.
"""
from __future__ import annotations

import json
import math
import random
import statistics
import sys
import urllib.request
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "cross-season" / "valor-model.json"
DEFAULT_SOURCE = "http://localhost:3000/api/valores/features"
MIN_MINUTES = 400
ALPHA = 2.0
MIN_SUPPORT = 5  # variável binária precisa de >=5 atletas no treino
MIN_PROFILE = 15  # perfil precisa de >=15 atletas para ganhar coeficiente próprio
FOLDS = 5
REPEATS = 3


def load(source: str) -> list[dict]:
    if source.startswith("http"):
        with urllib.request.urlopen(source, timeout=600) as resp:  # noqa: S310 (localhost)
            payload = json.load(resp)
    else:
        payload = json.loads(Path(source).read_text("utf-8"))
    return payload["rows"]


def select_features(rows: list[dict]) -> list[str]:
    support = Counter()
    for row in rows:
        for name, value in row["features"].items():
            if value:
                support[name] += 1
    profiles: dict[str, list[tuple[int, str]]] = defaultdict(list)
    for name, count in support.items():
        if name.startswith("perfil:"):
            profiles[name.split(":")[1]].append((count, name))
    dropped = set()
    for items in profiles.values():
        items.sort(reverse=True)
        dropped.add(items[0][1])  # perfil mais comum = base da família
        dropped.update(name for count, name in items if count < MIN_PROFILE)
    names = []
    for name, count in support.items():
        if name in dropped:
            continue
        binary = all(row["features"].get(name, 0) in (0, 1) for row in rows)
        if binary and count < MIN_SUPPORT:
            continue
        names.append(name)
    return sorted(names)


def solve(a: list[list[float]], b: list[float]) -> list[float]:
    """Eliminação de Gauss com pivotamento parcial."""
    n = len(b)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for col in range(n):
        piv = max(range(col, n), key=lambda r: abs(m[r][col]))
        m[col], m[piv] = m[piv], m[col]
        div = m[col][col]
        for j in range(col, n + 1):
            m[col][j] /= div
        for r in range(n):
            if r != col and m[r][col]:
                factor = m[r][col]
                for j in range(col, n + 1):
                    m[r][j] -= factor * m[col][j]
    return [m[i][n] for i in range(n)]


def ridge(x: list[list[float]], y: list[float], alpha: float) -> tuple[float, list[float]]:
    n, p = len(x), len(x[0])
    mx = [sum(row[j] for row in x) / n for j in range(p)]
    my = sum(y) / n
    xtx = [[0.0] * p for _ in range(p)]
    xty = [0.0] * p
    for row, target in zip(x, y):
        c = [row[j] - mx[j] for j in range(p)]
        t = target - my
        for i in range(p):
            ci = c[i]
            if not ci:
                continue
            xty[i] += ci * t
            xi = xtx[i]
            for j in range(i, p):
                xi[j] += ci * c[j]
    for i in range(p):
        for j in range(i):
            xtx[i][j] = xtx[j][i]
        xtx[i][i] += alpha
    beta = solve(xtx, xty)
    intercept = my - sum(b * m for b, m in zip(beta, mx))
    return intercept, beta


def predict(intercept: float, beta: list[float], row: list[float]) -> float:
    return intercept + sum(b * v for b, v in zip(beta, row))


def main() -> None:
    source = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_SOURCE
    rows = [
        r
        for r in load(source)
        if r.get("marketValueEur") and r["marketValueEur"] > 0 and r["minutes"] >= MIN_MINUTES and r.get("family")
    ]
    names = select_features(rows)
    x = [[r["features"].get(name, 0.0) for name in names] for r in rows]
    y = [math.log(r["marketValueEur"]) for r in rows]
    groups = [r.get("tmId") or r["playerId"] for r in rows]
    print(f"{len(rows)} atletas · {len(names)} variáveis")

    # Validação cruzada agrupada por atleta (o mesmo id TM nunca fica nos dois lados).
    unique = sorted(set(groups))
    preds = [0.0] * len(rows)
    for rep in range(REPEATS):
        rng = random.Random(rep)
        order = unique[:]
        rng.shuffle(order)
        fold_of = {g: i % FOLDS for i, g in enumerate(order)}
        for fold in range(FOLDS):
            tr = [i for i, g in enumerate(groups) if fold_of[g] != fold]
            te = [i for i, g in enumerate(groups) if fold_of[g] == fold]
            b0, b = ridge([x[i] for i in tr], [y[i] for i in tr], ALPHA)
            for i in te:
                preds[i] += predict(b0, b, x[i]) / REPEATS
    res = [t - p for t, p in zip(y, preds)]
    ae = [abs(e) for e in res]
    my = sum(y) / len(y)
    r2 = 1 - sum(e * e for e in res) / sum((t - my) ** 2 for t in y)
    q = statistics.quantiles(res, n=10)
    metrics = {
        "r2_cv": round(r2, 3),
        "median_error_pct_cv": round((math.exp(statistics.median(ae)) - 1) * 100, 1),
        "within_2x_pct_cv": round(sum(e < math.log(2) for e in ae) / len(ae) * 100, 1),
        "within_1_5x_pct_cv": round(sum(e < math.log(1.5) for e in ae) / len(ae) * 100, 1),
    }
    print("validação cruzada:", metrics)

    intercept, beta = ridge(x, y, ALPHA)
    mean = {name: sum(row[j] for row in x) / len(x) for j, name in enumerate(names)}
    model = {
        "version": "v5",
        "trained_at": date.today().isoformat(),
        "n": len(rows),
        "alpha": ALPHA,
        "intercept": round(intercept, 5),
        "coef": {name: round(b, 5) for name, b in zip(names, beta)},
        "mean": {name: round(v, 5) for name, v in mean.items()},
        "interval": {"lo": round(q[0], 4), "hi": round(q[-1], 4)},
        "metrics": metrics,
    }
    OUT.write_text(json.dumps(model, ensure_ascii=False, indent=2) + "\n", "utf-8")
    print(f"gravado {OUT.relative_to(ROOT)}")
    for name, b in sorted(zip(names, beta), key=lambda kv: -abs(kv[1]))[:15]:
        print(f"  {name:38s} {b:+.3f}")


if __name__ == "__main__":
    main()
