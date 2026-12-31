"""Traz do sada-test as fotos que faltam nos dados do Brasil deste repositório.

Os dados daqui são uma cópia; fotos novas (SofaScore, em ``/photos/…`` do sada-test) não chegam
sozinhas. Só preenche linha sem foto, com o endereço completo do site. A foto vem da mesma linha
(liga + ano + player_id + nome) ou do mesmo atleta: nome + clube + nascimento (±1) no mesmo ano ou
``athlete_id`` + nome. Com nascimento diferente e 2+ fotos possíveis, fica sem foto.

    python scripts/sync_photos.py [--scout ../sada-test] [--dry-run]
"""
from __future__ import annotations

import argparse
import json
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "https://sada-test-v2.vercel.app"  # SCOUT_APP_URL (lib/paths.ts)
YEAR = "2026"


def photo_of(row: dict) -> str | None:
    return (row.get("transfermarkt") or {}).get("photo")


def season_of(path: Path) -> str:
    return path.parent.name if path.parent.parent.name == "seasons" else YEAR


def files(data: Path) -> list[Path]:
    return sorted([*data.glob("*/players.json"), *data.glob("*/seasons/*/players.json")])


def missing_here(photo: str | None) -> bool:
    return not photo or (photo.startswith("/") and not (ROOT / photo.lstrip("/")).is_file())


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--scout", type=Path, default=ROOT.parent / "sada-test")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    by_row: dict[tuple, str] = {}
    by_club: dict[tuple, list[tuple[int | None, str]]] = defaultdict(list)
    by_athlete: dict[tuple, set[str]] = defaultdict(set)
    for path in files(args.scout / "data"):
        league, season = path.relative_to(args.scout / "data").parts[0], season_of(path)
        for row in json.loads(path.read_text(encoding="utf-8"))["players"]:
            photo = photo_of(row)
            if not photo or "default.jpg" in photo:
                continue
            if photo.startswith("/"):
                photo = ORIGIN + photo
            by_row[(league, season, row["player_id"], row["name"])] = photo
            by_club[(season, row["name"], row.get("club"))].append((row.get("birth_year"), photo))
            if row.get("athlete_id"):
                by_athlete[(row["athlete_id"], row["name"])].add(photo)

    def find(league: str, season: str, row: dict) -> str | None:
        name, birth = row["name"], row.get("birth_year")
        if exact := by_row.get((league, season, row["player_id"], name)):
            return exact
        rows = by_club[(season, name, row.get("club"))]
        same_birth = [p for b, p in rows if b and b == birth]
        if same_birth:  # mesmo nome, clube e nascimento: é ele, mesmo com foto de duas fontes
            return min(same_birth, key=lambda p: p.startswith(ORIGIN))
        near = {p for b, p in rows if b and birth and abs(b - birth) <= 1}
        if len(near) == 1:
            return near.pop()
        same = by_athlete.get((row.get("athlete_id"), name), set())
        return next(iter(same)) if len(same) == 1 else None

    for path in files(ROOT / "data"):
        league, season = path.relative_to(ROOT / "data").parts[0], season_of(path)
        rows = json.loads(path.read_text(encoding="utf-8"))["players"]
        empty = [r for r in rows if missing_here(photo_of(r))]
        found = {r["player_id"]: p for r in empty if (p := find(league, season, r))}
        print(f"{league}/{season}: {len(found)} de {len(empty)} sem foto preenchidas ({len(rows)} atletas)")
        if args.dry_run or not found:
            continue
        for target in [path, *path.parent.glob("family-*.json")]:
            text = target.read_text(encoding="utf-8")
            doc = json.loads(text)
            for row in doc["players"]:
                if row["player_id"] in found and missing_here(photo_of(row)):
                    row["transfermarkt"] = {**(row.get("transfermarkt") or {}), "photo": found[row["player_id"]]}
            second = text.split("\n", 2)[1]
            indent = len(second) - len(second.lstrip(" "))
            target.write_text(json.dumps(doc, ensure_ascii=False, indent=indent) + ("\n" if text.endswith("\n") else ""), encoding="utf-8")


if __name__ == "__main__":
    main()
