"""Quanto o rendimento "vale": o preço de quem ocupa a mesma colocação na posição.

Só entram o nível e a posição (idade, contrato e liga ficam fora): o atleta que supera 95% da
posição em nível recebe o valor de mercado que supera 95% dos valores da posição. Referência =
atletas do board com valor no Transfermarkt; não muda a ordem do board.

Até 23 anos grava também ``vp``, o valor do potencial: a mesma conta com o nível projetado para os
26 anos pela evolução média de cada idade (não enxerga talento fora da curva).

    python scripts/performance_value.py   # regrava ``vr`` e ``vp`` no board.json, sem refazer o board
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

YEAR = 2026
POTENTIAL_AGE = 23  # igual a POTENTIAL_AGE em BigBoardClient.tsx
PEAK_AGE = 26
# Evolução média do nível até o ano seguinte: AGE_DRIFT de lib/boardPriority.ts (mudar os dois juntos).
DRIFT_AGES, DRIFT = [18, 20, 22, 24, 26], [0.063, 0.048, 0.032, 0.016, 0.003]
BOARD = Path(__file__).resolve().parents[1] / "public/big-board/board.json"


def add_performance_value(players: list[dict]) -> None:
    """Grava ``vr`` e, até 23 anos, ``vp`` (€, 2 algarismos significativos) em cada atleta."""
    for role in {p["ro"] for p in players}:
        group = [p for p in players if p["ro"] == role]
        priced = [p for p in group if p.get("v") and not p.get("ve")]
        levels = np.sort([p["s"] for p in priced])
        prices = np.log(np.sort([p["v"] for p in priced]))

        def price(level: float) -> int:
            place = (np.searchsorted(levels, level, "left") + np.searchsorted(levels, level, "right")) / 2
            value = math.exp(np.quantile(prices, min(1, max(0, (place - 0.5) / (len(levels) - 1)))))
            return int(round(value, 1 - int(math.floor(math.log10(value)))))

        for p in group:
            p["vr"] = price(p["s"])
            p.pop("vp", None)
            if p.get("b") and YEAR - p["b"] <= POTENTIAL_AGE:
                growth = sum(np.interp(age, DRIFT_AGES, DRIFT) for age in range(YEAR - p["b"], PEAK_AGE))
                p["vp"] = price(p["s"] + growth)


if __name__ == "__main__":
    board = json.loads(BOARD.read_text(encoding="utf-8"))
    add_performance_value(board["players"])
    BOARD.write_text(json.dumps(board, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(board["players"]), "atletas com o valor do rendimento")
