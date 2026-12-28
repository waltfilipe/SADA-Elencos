"""Índice do Big Board por posição: junta Wyscout, SofaScore e mapa de ações.

Cada atleta-temporada recebe z por bloco (finalização, criação, defesa...) contra a
própria liga + temporada + posição, e o índice é a média dos blocos com os pesos de
``WEIGHTS``. Bloco sem dado na liga (ex.: SofaScore na Bolívia) sai e os outros
ocupam o peso dele.
"""
from __future__ import annotations

import json
import re
import unicodedata
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd

YEAR = 2026
CLIP = 2.5
MAP_MIN_MINUTES = 450
PENALTY_XG = 0.76
PENALTY_CONVERSION = 0.78  # planilha histórica não traz pênaltis batidos, só convertidos

# Medidas de cada bloco e peso dentro dele. Volume defensivo cru (cortes, interceptações)
# fica fora ou com peso baixo: mede quanto o time é atacado, não a qualidade do atleta.
BLOCKS: dict[str, dict[str, float]] = {
    "finalizacao": {"npxg": 0.35, "npg": 0.35, "chutes_gol": 0.2, "toques_area": 0.1},
    "criacao": {"xa": 0.3, "assist": 0.2, "ass_remate": 0.2, "passe_chave": 0.15, "passe_area": 0.15},
    "construcao": {"prog_ok": 0.3, "terco_ok": 0.25, "passe_vol": 0.2, "longo_ok": 0.15, "passe_pct": 0.1},
    "conducao": {"corrida_prog": 0.4, "map_carry_xt_p90": 0.3, "map_carry_prog_p90": 0.3},
    "drible": {"drible_ok": 0.4, "drible_pct": 0.2, "falta_sofrida": 0.15, "map_drib_ft_p90": 0.15, "aceleracao": 0.1},
    "profundidade": {"rec_prof": 0.6, "map_carry_box_p90": 0.2, "toques_area": 0.2},
    "defesa": {"ddef_pct": 0.3, "recuperacao": 0.25, "inter_posse": 0.2, "driblado": 0.15, "ddef_ok": 0.1},
    "aereo": {"aereo_ok": 0.5, "aereo_pct": 0.5},
    "seguranca": {"erro": 0.4, "falta": 0.3, "driblado": 0.3},
    "sofascore": {"ss_nota": 1.0},
}

# Pesos (%) por posição. Meia central e ponta dividem a família "extremos" na
# comparação, mas são cobrados por coisas diferentes.
WEIGHTS: dict[str, dict[str, int]] = {
    "zagueiros": {"sofascore": 25, "defesa": 22, "construcao": 22, "aereo": 15, "conducao": 8, "seguranca": 5, "finalizacao": 3},
    "laterais": {"sofascore": 25, "defesa": 17, "criacao": 15, "construcao": 15, "conducao": 10, "profundidade": 8,
                 "finalizacao": 5, "aereo": 3, "seguranca": 2},
    "meio-campistas": {"sofascore": 28, "construcao": 22, "criacao": 13, "defesa": 13, "finalizacao": 9, "conducao": 8,
                       "seguranca": 5, "aereo": 2},
    "meias": {"criacao": 29, "sofascore": 25, "finalizacao": 19, "construcao": 12, "profundidade": 6, "conducao": 4,
              "drible": 3, "defesa": 2},
    "pontas": {"finalizacao": 25, "sofascore": 25, "criacao": 21, "drible": 8, "conducao": 8, "profundidade": 7,
               "construcao": 4, "defesa": 2},
    "atacantes": {"finalizacao": 38, "sofascore": 22, "criacao": 10, "profundidade": 8, "aereo": 6, "drible": 5,
                  "conducao": 4, "construcao": 4, "defesa": 3},
}
assert all(sum(w.values()) == 100 for w in WEIGHTS.values())

CLUB_PERIOD = "Equipa dentro de um período de tempo seleccionado"
SS_COLS = ["minutes_played", "ball_recovery", "challenge_lost", "error_lead_to_a_shot", "error_lead_to_a_goal"]
BR_CSV = {"serie-a": "BRA", "serie-b": "BRB", "serie-c": "BRC", "serie-d": "BRD"}


def role_of(family: str, position: object) -> str:
    if family != "extremos":
        return family
    return "pontas" if isinstance(position, str) and position.lower().startswith("extremo") else "meias"


def _norm(value: object) -> str:
    text = unicodedata.normalize("NFD", str(value))
    text = "".join(c for c in text if not unicodedata.combining(c)).lower()
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def _sources(repo: Path, site: str, league: str, season: int) -> tuple[list[Path], Path]:
    if site == "latam":
        return sorted((repo / f"wyscout/{season}").glob(f"{league}-pt*.xlsx")), repo / f"sofascore/{league}/{season}/defensive.csv"
    csv = repo / ("BR26_defensive.csv" if (league, season) == ("serie-a", YEAR) else f"{BR_CSV[league]}{season % 100}_defensive.csv")
    if season == YEAR:
        return sorted((repo / f"wyscout/{season}").glob(f"{league}-pt*.xlsx")), csv
    return [repo / f"wyscout/historical/{league}-{season}.xlsx"], csv


def _load(job: tuple[Path, str, str, int]) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    repo, site, league, season = job
    books, csv = _sources(repo, site, league, season)
    sheets = [pd.read_excel(p) for p in books if p.exists()]
    wy = pd.concat(sheets, ignore_index=True) if sheets else pd.DataFrame()
    wy = wy.rename(columns={"Minutos jogados": "Minutos jogados:"})
    ss = pd.DataFrame()
    if csv.exists():
        raw = pd.read_csv(csv)
        ss = raw.groupby("player_id")[[c for c in SS_COLS if c in raw]].sum()
        ss.index = ss.index.astype(str)
    maps = {}
    folder = repo / f"data/action-maps/{league}-{season}"
    for path in folder.glob("*.json") if folder.exists() else []:
        if path.stem.isdigit():
            info = json.loads(path.read_text(encoding="utf-8"))["ins"]
            if info["min"] >= MAP_MIN_MINUTES:
                maps[path.stem] = {f"map_{k}": info.get(k) for k in ("carry_xt_p90", "carry_prog_p90", "carry_box_p90", "drib_ft_p90")}
    return wy, ss, pd.DataFrame.from_dict(maps, orient="index")


def _match_wyscout(rows: pd.DataFrame, wy: pd.DataFrame) -> pd.DataFrame:
    """Linha do site → linha da planilha, por nome cru + clube (+ minutos em empate)."""
    index: dict[tuple[str, str], list[int]] = {}
    for i, (name, club, period) in enumerate(zip(wy["Jogador"], wy["Equipa"], wy.get(CLUB_PERIOD, wy["Equipa"]))):
        for c in {_norm(club), _norm(period)}:
            index.setdefault((_norm(name), c), []).append(i)
    minutes = wy["Minutos jogados:"].tolist()
    picks = []
    for name, club, mins in zip(rows.raw_name, rows.club, rows.minutes):
        hits = index.get((_norm(name), _norm(club)), [])
        exact = [i for i in hits if minutes[i] == mins]
        picks.append(exact[0] if exact else hits[0] if len(hits) == 1 else -1)
    out = wy.reindex(picks)
    out.index = rows.index
    return out


def _measures(wy: pd.DataFrame, ss: pd.DataFrame) -> dict[str, pd.Series]:
    def w(col: str) -> pd.Series:
        return pd.to_numeric(wy[col], errors="coerce") if col in wy else pd.Series(np.nan, index=wy.index)

    def won(volume: str, pct: str) -> pd.Series:
        return w(volume) * w(pct) / 100

    def s(col: str) -> pd.Series:
        if col not in ss:
            return pd.Series(np.nan, index=wy.index)
        return ss[col] / ss["minutes_played"].where(ss["minutes_played"] > 0) * 90

    pens = w("Penaltis marcados").fillna((w("Golos") - w("Golos sem ser por penálti")).clip(lower=0) / PENALTY_CONVERSION)
    return {
        "npg": w("Golos sem ser por penálti/90"),
        "npxg": ((w("Golos esperados") - PENALTY_XG * pens) / (w("Minutos jogados:") / 90)).clip(lower=0),
        "chutes_gol": won("Remates/90", "Remates à baliza, %"),
        "toques_area": w("Toques na área/90"),
        "xa": w("Assistências esperadas/90"),
        "assist": w("Assistências/90"),
        "ass_remate": w("Assistências para remate/90"),
        "passe_chave": w("Passes chave/90"),
        "passe_area": won("Passes para a área de penálti/90", "Passes precisos para a área de penálti, %"),
        "prog_ok": won("Passes progressivos/90", "Passes progressivos certos, %"),
        "terco_ok": won("Passes para terço final/90", "Passes certos para terço final, %"),
        "longo_ok": won("Passes longos/90", "Passes longos certos, %"),
        "passe_vol": w("Passes/90"),
        "passe_pct": w("Passes certos, %"),
        "corrida_prog": w("Corridas progressivas/90"),
        "aceleracao": w("Acelerações/90"),
        "drible_ok": won("Dribles/90", "Dribles com sucesso, %"),
        "drible_pct": w("Dribles com sucesso, %"),
        "falta_sofrida": w("Faltas sofridas/90"),
        "rec_prof": w("Receção de passes em profundidade/90"),
        "ddef_ok": won("Duelos defensivos/90", "Duelos defensivos ganhos, %"),
        "ddef_pct": w("Duelos defensivos ganhos, %"),
        "inter_posse": w("Interceções ajust. à posse"),
        "recuperacao": s("ball_recovery"),
        "driblado": -s("challenge_lost"),
        "erro": -(s("error_lead_to_a_shot") + 2 * s("error_lead_to_a_goal")),
        "falta": -w("Faltas/90"),
        "aereo_ok": won("Duelos aérios/90", "Duelos aéreos ganhos, %"),
        "aereo_pct": w("Duelos aéreos ganhos, %"),
    }


def build_index(d: pd.DataFrame, repos: dict[str, Path]) -> pd.DataFrame:
    """Devolve, no índice de ``d``: z (índice final), z de cada bloco, gols e assistências."""
    groups = list(d.groupby(["site", "league", "season"]).groups.items())
    jobs = [(repos[site], site, league, int(season)) for (site, league, season), _ in groups]
    parts = []
    with ProcessPoolExecutor() as pool:
        for (key, idx), (wy, ss, maps) in zip(groups, pool.map(_load, jobs)):
            rows = d.loc[idx]
            if wy.empty:
                raise SystemExit(f"Sem planilha Wyscout para {key}")
            sheet = _match_wyscout(rows, wy)
            missing = int(sheet["Jogador"].isna().sum())
            if missing:
                print(f"  {key}: {missing} de {len(rows)} linhas sem par na planilha")
            stats = ss.reindex(rows.ss.astype(str)) if len(ss) else pd.DataFrame(index=rows.index)
            stats.index = rows.index
            part = pd.DataFrame(_measures(sheet, stats), index=rows.index)
            part["ss_nota"] = pd.to_numeric(rows.ss_rating, errors="coerce")
            for col in ("map_carry_xt_p90", "map_carry_prog_p90", "map_carry_box_p90", "map_drib_ft_p90"):
                part[col] = pd.to_numeric(maps[col].reindex(rows.ss.astype(str)), errors="coerce").to_numpy() if col in maps else np.nan
            part["goals"] = pd.to_numeric(sheet["Golos"], errors="coerce")
            part["assists"] = pd.to_numeric(sheet["Assistências"], errors="coerce")
            parts.append(part)
    x = pd.concat(parts).reindex(d.index)

    keys = [d.league, d.season, d.fam]

    def zscore(col: pd.Series) -> pd.Series:
        g = col.groupby(keys)
        return (col - g.transform("mean")) / g.transform("std")

    z = x.drop(columns=["goals", "assists"]).apply(zscore).clip(-CLIP, CLIP)
    out = x[["goals", "assists"]].copy()
    for block, measures in BLOCKS.items():
        out[block] = zscore(_weighted(z[list(measures)], pd.Series(measures)))
    roles = pd.Series([role_of(f, p) for f, p in zip(d.fam, d.pos)], index=d.index)
    total = pd.Series(np.nan, index=d.index)
    for role, weights in WEIGHTS.items():
        rows_of = roles.eq(role)
        total[rows_of] = _weighted(out.loc[rows_of, list(weights)], pd.Series(weights, dtype=float))
    out["role"] = roles
    out["z"] = zscore(total)
    return out


def _weighted(values: pd.DataFrame, weights: pd.Series) -> pd.Series:
    have = (values.notna() * weights).sum(axis=1)
    return (values.fillna(0) * weights).sum(axis=1) / have.where(have > 0)
