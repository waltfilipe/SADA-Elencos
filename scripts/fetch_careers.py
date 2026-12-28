"""Carreira dos atletas do Big Board (Transfermarkt, jogo a jogo), para o bônus de hierarquia.

    python scripts/fetch_careers.py [--scout ../sada-test] [--latam ../sada-latinoamerica] [--refresh]

Grava data/big-board/careers.json: {tm: {competição: {ano: [jogos, minutos]}}}. Busca só quem
falta (``--refresh`` refaz todos) e salva a cada 200 atletas: pode parar e continuar.
"""
from __future__ import annotations

import argparse
import json
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from build_big_board import CAREERS, ROOT, YEAR, load_rows

API = "https://tmapi-alpha.transfermarkt.technology/player/{}/performance-game"


def summarize(games: list[tuple[str, str, int]]) -> dict:
    """[(data, competição, minutos)] → {competição: {ano: [jogos, minutos]}}."""
    out: dict = {}
    for day, comp, minutes in games:
        cell = out.setdefault(comp, {}).setdefault(day[:4], [0, 0])
        cell[0] += 1
        cell[1] += minutes
    return out


def fetch(tm: str) -> tuple[str, dict | None]:
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(API.format(tm), headers={"User-Agent": "curl/8"}), timeout=25) as res:
                rows = json.load(res)["data"]["performance"]
            games = []
            for row in rows:
                info = row["gameInformation"]
                minutes = (row["statistics"].get("playingTimeStatistics") or {}).get("playedMinutes") or 0
                if minutes and info["date"]["dateTimeUTC"]:
                    games.append((info["date"]["dateTimeUTC"], info["competitionId"], minutes))
            time.sleep(0.3)
            return tm, summarize(games)
        except Exception as error:  # rede: tenta de novo, depois pula
            time.sleep(2 * (attempt + 1))
            last = error
    print(f"  {tm}: {last}")
    return tm, None


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--scout", type=Path, default=ROOT.parent / "sada-test")
    ap.add_argument("--latam", type=Path, default=ROOT.parent / "sada-latinoamerica")
    ap.add_argument("--refresh", action="store_true")
    args = ap.parse_args()
    d = load_rows({"br": args.scout / "data", "latam": args.latam / "data"})
    done = json.loads(CAREERS.read_text(encoding="utf-8")) if CAREERS.exists() else {}
    todo = [tm for tm in d[(d.season == YEAR) & d.tm.notna()].tm.unique() if args.refresh or tm not in done]
    print(len(todo), "atletas a buscar")

    def save() -> None:
        CAREERS.parent.mkdir(parents=True, exist_ok=True)
        CAREERS.write_text(json.dumps(dict(sorted(done.items())), separators=(",", ":")), encoding="utf-8")

    with ThreadPoolExecutor(3) as pool:
        for i, (tm, career) in enumerate(pool.map(fetch, todo), 1):
            if career is not None:
                done[tm] = career
            if i % 200 == 0:
                save()
                print(i, "de", len(todo), flush=True)
    save()


if __name__ == "__main__":
    main()
