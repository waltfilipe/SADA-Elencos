"""Quanto o rendimento "vale": o preço de quem ocupa a mesma colocação na posição.

Só entram o nível e a posição (idade, contrato e liga ficam fora): o atleta que supera 95% da
posição em nível recebe o valor de mercado que supera 95% dos valores da posição. Referência =
atletas do board com valor no Transfermarkt; os valores do Big Board não mudam a ordem.

    python scripts/performance_value.py   # regrava ``vr`` no board.json, sem refazer o board
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

BOARD = Path(__file__).resolve().parents[1] / "public/big-board/board.json"


def add_performance_value(players: list[dict]) -> None:
    """Grava ``vr`` (€, 2 algarismos significativos) em cada atleta."""
    for role in {p["ro"] for p in players}:
        group = [p for p in players if p["ro"] == role]
        priced = [p for p in group if p.get("v") and not p.get("ve")]
        levels = np.sort([p["s"] for p in priced])
        prices = np.log(np.sort([p["v"] for p in priced]))
        for p in group:
            place = (np.searchsorted(levels, p["s"], "left") + np.searchsorted(levels, p["s"], "right")) / 2
            value = math.exp(np.quantile(prices, min(1, max(0, (place - 0.5) / (len(levels) - 1)))))
            p["vr"] = int(round(value, 1 - int(math.floor(math.log10(value)))))


if __name__ == "__main__":
    board = json.loads(BOARD.read_text(encoding="utf-8"))
    add_performance_value(board["players"])
    BOARD.write_text(json.dumps(board, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(board["players"]), "atletas com o valor do rendimento")
