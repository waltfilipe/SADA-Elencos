"""Índice do Big Board por posição: medidas por 90 do Wyscout, do SofaScore e do mapa
de ações (xPass, xPV, xKP, xT), GPS e constância jogo a jogo.

Cada medida vira z contra a mesma liga + temporada + posição (meia só contra meia, ponta
só contra ponta) e o índice é a média ponderada por ``WEIGHTS``. Sem mapa de ações, a
medida usa a equivalente do Wyscout (``fallback`` em ``MEASURES``); sem equivalente ou
sem GPS, sai da conta e as outras ocupam o peso. A nota SofaScore não entra.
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
MIN_TRACKED_MINUTES = 450  # mapa de ações e GPS
MIN_GAME_MINUTES = 45
MIN_GAMES = 8  # constância
MIN_ROLE_GROUP = 12  # meia × ponta separadas só com 12+ de cada na liga e ano
PENALTY_XG = 0.76
PENALTY_CONVERSION = 0.78  # planilha histórica não traz pênaltis batidos, só convertidos

# medida: (grupo, rótulo, reserva sem mapa de ações, rótulo da reserva)
MEASURES: dict[str, tuple[str, str, tuple[str, ...], str]] = {
    "npg": ("Gol", "Gols sem pênalti", (), ""),
    "npxg": ("Gol", "xG sem pênalti", (), ""),
    "chutes_gol": ("Gol", "Chutes no gol", (), ""),
    "toques_area": ("Gol", "Toques na área", (), ""),
    "rec_prof": ("Gol", "Bolas recebidas em profundidade", (), ""),
    "xkp": ("Criação", "Passes que viram finalização (xKP)", ("passe_chave", "ass_remate"), "Passes-chave e para finalização"),
    "xa": ("Criação", "Assistências esperadas (xA)", (), ""),
    "assist": ("Criação", "Assistências", (), ""),
    "passe_area": ("Criação", "Passes certos para a área", (), ""),
    "prof_ok": ("Criação", "Passes certos em profundidade", (), ""),
    "prog_ok": ("Passe", "Passes progressivos certos", (), ""),
    "terco_ok": ("Passe", "Passes certos para o terço final", (), ""),
    "xpv_passe": ("Passe", "Valor por passe certo (xPV)", (), ""),
    "xp_acima": ("Passe", "Acerto acima do esperado (xP)", ("passe_pct",), "% de passes certos"),
    "dificil": ("Passe", "Passes difíceis que avançam 20 m+", ("longo_ok",), "Passes longos certos"),
    "xt": ("Condução e drible", "Perigo gerado em conduções (xT)", ("corrida_prog",), "Corridas progressivas"),
    "cond_campo": ("Condução e drible", "Conduções ao campo ofensivo", ("corrida_prog",), "Corridas progressivas"),
    "cond_terco": ("Condução e drible", "Conduções ao terço final", ("corrida_prog",), "Corridas progressivas"),
    "cond_area": ("Condução e drible", "Conduções para a área", ("toques_area",), "Toques na área"),
    "drible_valor": ("Condução e drible", "Dribles certos em zona de perigo", ("drible_ok",), "Dribles certos"),
    "falta_sofrida": ("Condução e drible", "Faltas sofridas", (), ""),
    "ddef_pct": ("Defesa", "% de duelos defensivos ganhos", (), ""),
    "recuperacao": ("Defesa", "Recuperações e desarmes", ("recuperacao_ss",), "Recuperações"),
    "inter_posse": ("Defesa", "Interceptações ajustadas à posse", (), ""),
    "driblado": ("Defesa", "Poucas vezes driblado", (), ""),
    "falta": ("Defesa", "Poucas faltas cometidas", (), ""),
    "aereo_ok": ("Jogo aéreo", "Duelos aéreos ganhos", (), ""),
    "aereo_pct": ("Jogo aéreo", "% de duelos aéreos ganhos", (), ""),
    "gps_vel": ("GPS", "Velocidade máxima", (), ""),
    "gps_sprints": ("GPS", "Sprints", (), ""),
    "gps_km": ("GPS", "Distância percorrida", (), ""),
    "gps_alta": ("GPS", "Distância em alta intensidade", (), ""),
    "constancia": ("Constância", "Jogos acima da mediana da posição", (), ""),
}

# Pesos (%) escolhidos pela comissão, por função: ponto de partida do aprendizado. Volume defensivo cru (cortes, bloqueios) fica fora: mede quanto o
# time é atacado. xPV entra por passe: por 90 ele é quase o número de passes (r 0,92–0,96).
MANUAL_WEIGHTS: dict[str, dict[str, float]] = {
    "zagueiros": {"ddef_pct": 10, "recuperacao": 8, "driblado": 6, "inter_posse": 5, "falta": 3, "aereo_pct": 8, "aereo_ok": 7,
                  "xp_acima": 7, "prog_ok": 6, "terco_ok": 5, "xpv_passe": 4, "dificil": 4, "cond_campo": 7, "npxg": 2,
                  "gps_vel": 5, "gps_sprints": 1, "constancia": 12},
    "laterais": {"ddef_pct": 9, "driblado": 6, "recuperacao": 5, "inter_posse": 3, "xkp": 8, "xa": 5, "assist": 4,
                 "passe_area": 2, "prof_ok": 1, "xp_acima": 5, "prog_ok": 3, "terco_ok": 3, "xpv_passe": 3, "xt": 8,
                 "cond_terco": 4, "rec_prof": 5, "npxg": 3, "npg": 2, "gps_sprints": 5, "gps_vel": 4, "constancia": 12},
    "meio-campistas": {"xp_acima": 6, "prog_ok": 5, "terco_ok": 5, "xpv_passe": 4, "dificil": 3, "xkp": 8, "xa": 5, "assist": 3,
                       "prof_ok": 2, "passe_area": 1, "recuperacao": 7, "ddef_pct": 5, "driblado": 4, "inter_posse": 3,
                       "falta": 2, "xt": 7, "cond_campo": 3, "npxg": 5, "npg": 5, "gps_km": 3, "gps_alta": 2, "constancia": 12},
    "meias": {"xkp": 14, "assist": 10, "xa": 9, "passe_area": 2, "prof_ok": 2, "npg": 9, "npxg": 5, "chutes_gol": 2,
              "rec_prof": 4, "xp_acima": 5, "terco_ok": 3, "xpv_passe": 3, "prog_ok": 2, "xt": 7, "cond_area": 4,
              "drible_valor": 2, "recuperacao": 2, "gps_alta": 3, "constancia": 12},
    "pontas": {"npg": 12, "npxg": 8, "chutes_gol": 3, "rec_prof": 5, "xkp": 8, "assist": 8, "xa": 6, "passe_area": 2,
               "prof_ok": 1, "xt": 9, "cond_area": 6, "drible_valor": 5, "prog_ok": 2, "xpv_passe": 2, "xp_acima": 2,
               "terco_ok": 1, "recuperacao": 2, "gps_vel": 3, "gps_sprints": 3, "constancia": 12},
    "atacantes": {"npg": 22, "npxg": 16, "chutes_gol": 6, "rec_prof": 6, "toques_area": 4, "xkp": 5, "assist": 5, "xa": 3,
                  "passe_area": 1, "prof_ok": 1, "cond_area": 4, "xt": 4, "falta_sofrida": 1, "aereo_pct": 3, "aereo_ok": 2,
                  "gps_sprints": 3, "gps_vel": 2, "constancia": 12},
}

# Pesos usados: média entre os manuais e os aprendidos com o valor de mercado de 2026
# (scripts/learn_big_board_weights.py). Meias ficam com os manuais: ali aprender não ajudou.
WEIGHTS: dict[str, dict[str, float]] = {
    "zagueiros": {"ddef_pct": 9.1, "recuperacao": 6.5, "driblado": 4.1, "inter_posse": 3.3, "falta": 4.4, "aereo_pct": 7.7,
                  "aereo_ok": 5.6, "xp_acima": 7.8, "prog_ok": 6.2, "terco_ok": 6.2, "xpv_passe": 4, "dificil": 3.4,
                  "cond_campo": 7.4, "npxg": 4.2, "gps_vel": 7.5, "gps_sprints": 1.8, "constancia": 10.8},
    "laterais": {"ddef_pct": 9.9, "driblado": 5, "recuperacao": 3.9, "inter_posse": 1.5, "xkp": 6.3, "xa": 4.3,
                 "assist": 5, "passe_area": 1, "prof_ok": 2.1, "xp_acima": 5.4, "prog_ok": 2.3, "terco_ok": 2.4,
                 "xpv_passe": 1.6, "xt": 7.4, "cond_terco": 3.4, "rec_prof": 6.3, "npxg": 4.4, "npg": 4.5,
                 "gps_sprints": 5.7, "gps_vel": 7.3, "constancia": 10.3},
    "meio-campistas": {"xp_acima": 5.7, "prog_ok": 5.2, "terco_ok": 4.4, "xpv_passe": 3.8, "dificil": 1.9, "xkp": 6.5,
                       "xa": 4.2, "assist": 4.1, "prof_ok": 1.8, "passe_area": 2.6, "recuperacao": 8, "ddef_pct": 2.5,
                       "driblado": 4.9, "inter_posse": 1.5, "falta": 3.9, "xt": 7, "cond_campo": 1.9, "npxg": 8.2,
                       "npg": 6.7, "gps_km": 1.5, "gps_alta": 1, "constancia": 12.7},
    "meias": {"xkp": 14, "assist": 10, "xa": 9, "passe_area": 2, "prof_ok": 2, "npg": 9, "npxg": 5, "chutes_gol": 2,
              "rec_prof": 4, "xp_acima": 5, "terco_ok": 3, "xpv_passe": 3, "prog_ok": 2, "xt": 7, "cond_area": 4,
              "drible_valor": 2, "recuperacao": 2, "gps_alta": 3, "constancia": 12},
    "pontas": {"npg": 14.1, "npxg": 4.1, "chutes_gol": 3.2, "rec_prof": 7.2, "xkp": 8, "assist": 6.8, "xa": 6.9,
               "passe_area": 1, "prof_ok": 2.7, "xt": 4.5, "cond_area": 3.4, "drible_valor": 2.5, "prog_ok": 4,
               "xpv_passe": 3.1, "xp_acima": 3, "terco_ok": 4.1, "recuperacao": 1, "gps_vel": 5.9, "gps_sprints": 2,
               "constancia": 12.5},
    "atacantes": {"npg": 20.7, "npxg": 14, "chutes_gol": 7.9, "rec_prof": 5.6, "toques_area": 2, "xkp": 2.5, "assist": 4.3,
                  "xa": 3.1, "passe_area": 2.9, "prof_ok": 2.6, "cond_area": 2.8, "xt": 5.6, "falta_sofrida": 1.9,
                  "aereo_pct": 3.3, "aereo_ok": 1, "gps_sprints": 4, "gps_vel": 3.8, "constancia": 12},
}
assert all(abs(sum(w.values()) - 100) < 0.01 and set(w) <= set(MEASURES) for x in (MANUAL_WEIGHTS, WEIGHTS) for w in x.values())

# Peso (%) do grupo Gol por perfil (escolha da comissão). O resto se reparte na proporção de
# WEIGHTS; no meia ponta, o que sai do gol vai só para criação e passe.
GOAL_SHARE: dict[str, dict[str, float]] = {
    "atacantes": {"finalizador": 62, "movel": 57, "alvo": 55},
    "meias": {"meia_ponta": 12, "driblador": 15, "ruptura": 28},
    "pontas": {"meia_ponta": 22, "driblador": 24, "ruptura": 36},
}
COVER_SHARE = 35  # parcela (%) a partir da qual o atleta "cobre" um perfil


def _shift_goal(weights: dict[str, float], goal: float, creative: bool) -> dict[str, float]:
    group = {m: MEASURES[m][0] for m in weights}
    now = sum(w for m, w in weights.items() if group[m] == "Gol")
    takes = {m for m in weights if (group[m] in ("Criação", "Passe") if creative else group[m] != "Gol")}
    pool = sum(weights[m] for m in takes)
    return {m: w * goal / now if group[m] == "Gol" else w * (pool + now - goal) / pool if m in takes else w for m, w in weights.items()}


PROFILE_WEIGHTS = {role: {p: _shift_goal(WEIGHTS[role], goal, p == "meia_ponta") for p, goal in shares.items()} for role, shares in GOAL_SHARE.items()}


def covered_profiles(shares: object) -> dict[str, float]:
    """Perfis que o atleta cobre (parcela de 35%+; o maior sempre entra), somando 1."""
    if not isinstance(shares, dict) or not shares:
        return {}
    top = max(shares.values())
    kept = {k: v for k, v in shares.items() if v >= COVER_SHARE or v == top}
    return {k: v / sum(kept.values()) for k, v in kept.items()}


def weights_of(role: str, covers: dict[str, float]) -> dict[str, float]:
    by_profile = PROFILE_WEIGHTS.get(role)
    if not by_profile or not covers:
        return WEIGHTS[role]
    return {m: sum(share * by_profile[p][m] for p, share in covers.items()) for m in WEIGHTS[role]}


# Constância: o que forma o rendimento de cada jogo (por 90, z na liga e posição).
GAME_WEIGHTS: dict[str, dict[str, float]] = {
    "zagueiros": {"steal": 0.3, "advance": 0.3, "above_xp": 0.25, "protect": 0.15},
    "laterais": {"steal": 0.35, "advance": 0.2, "xkp": 0.15, "xt": 0.15, "above_xp": 0.15},
    "meio-campistas": {"steal": 0.35, "advance": 0.3, "xkp": 0.15, "above_xp": 0.1, "xt": 0.1},
    "meias": {"xkp": 0.35, "ga": 0.2, "advance": 0.2, "xt": 0.15, "steal": 0.1},
    "pontas": {"xkp": 0.25, "xt": 0.25, "ga": 0.2, "drible_valor": 0.1, "cond_area": 0.1, "steal": 0.1},
    "atacantes": {"ga": 0.35, "xt": 0.2, "xkp": 0.15, "cond_area": 0.15, "steal": 0.15},
}

CLUB_PERIOD = "Equipa dentro de um período de tempo seleccionado"
SS_COLS = ["minutes_played", "ball_recovery", "challenge_lost"]
BR_CSV = {"serie-a": "BRA", "serie-b": "BRB", "serie-c": "BRC", "serie-d": "BRD"}
GAME_COLS = ["passes", "ok", "xp", "xpv", "xkp", "advance", "dificil", "xt", "cond_campo", "cond_terco", "cond_area",
             "drible_valor", "dribles_ok", "tk", "int", "rec", "clr", "blk"]


def role_of(family: str, position: object) -> str:
    if family != "extremos":
        return family
    return "pontas" if isinstance(position, str) and position.lower().startswith("extremo") else "meias"


def comparison_group(d: pd.DataFrame, roles: pd.Series) -> pd.Series:
    """Meia contra meia e ponta contra ponta; juntas quando a liga tem poucos de um lado."""
    keys = [d.league, d.season]
    fewest = pd.concat([roles.eq(r).groupby(keys).transform("sum") for r in ("meias", "pontas")], axis=1).min(axis=1)
    return roles.where(~d.fam.eq("extremos") | fewest.ge(MIN_ROLE_GROUP), d.fam)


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


def _goal_distance(x: float, y: float) -> float:
    return float(np.hypot((100 - x) * 1.05, (50 - y) * 0.68))


def _progressive(x: float, y: float, ex: float, ey: float) -> bool:
    """Régua Wyscout: 30 m no próprio campo, 15 m cruzando o meio, 10 m no ataque."""
    return _goal_distance(x, y) - _goal_distance(ex, ey) >= (30 if ex < 50 else 15 if x < 50 else 10)


def _in_box(x: float, y: float) -> bool:
    return x >= 84.3 and 20.4 <= y <= 79.6


def _game_totals(actions: list[list]) -> dict[str, float]:
    t = dict.fromkeys(GAME_COLS, 0.0)
    for kind, x, y, ex, ey, flags, *extra in actions:
        ok = flags & 1
        if kind in ("p", "c") and ok and len(extra) > 2:
            t["xkp"] += extra[2] or 0
        if kind == "p" and extra and extra[0] is not None:
            t["passes"] += 1
            t["xp"] += extra[0]
            t["ok"] += ok
            if ok:
                t["xpv"] += extra[1] or 0
                if ex is not None:
                    t["advance"] += _progressive(x, y, ex, ey) or x < 66.7 <= ex
                    t["dificil"] += extra[0] < 0.85 and (ex - x) * 1.05 >= 20
        elif kind == "bc" and ex is not None:
            t["xt"] += max(extra[0] or 0, 0) if extra else 0
            forward = _progressive(x, y, ex, ey)
            t["cond_campo"] += forward and x < 50 <= ex
            t["cond_terco"] += forward and x < 66.7 <= ex
            t["cond_area"] += _in_box(ex, ey) and not _in_box(x, y)
        elif kind == "dr" and ok:
            t["dribles_ok"] += 1
            t["drible_valor"] += (extra[0] or 0) if extra else 0
        elif kind in ("tk", "int", "rec", "clr", "blk"):
            t[kind] += 1
    return t


def _load_maps(repo: Path, league: str, season: int) -> pd.DataFrame:
    """Uma linha por atleta e jogo, com gols e assistências do histórico por partida."""
    folder = repo / f"data/action-maps/{league}-{season}"
    rows = []
    for path in folder.glob("*.json") if folder.exists() else []:
        if not path.stem.isdigit():
            continue
        ratings = repo / f"data/match-ratings/{path.stem}.json"
        scored = {g.get("ev"): g for g in json.loads(ratings.read_text(encoding="utf-8"))["games"]} if ratings.exists() else {}
        for g in json.loads(path.read_text(encoding="utf-8"))["games"]:
            if g.get("min") and not g.get("no_outcome"):
                log = scored.get(g["e"], {})
                rows.append({"ss": path.stem, "min": g["min"], "ga": (log.get("g") or 0) + 0.7 * (log.get("a") or 0),
                             **_game_totals(g["a"])})
    return pd.DataFrame(rows)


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
    return wy, ss, _load_maps(repo, league, season)


def _map_measures(games: pd.DataFrame) -> pd.DataFrame:
    t = games.groupby("ss")[["min", *GAME_COLS]].sum()
    t = t[t["min"] >= MIN_TRACKED_MINUTES]
    out = t[["xkp", "dificil", "xt", "cond_campo", "cond_terco", "cond_area", "drible_valor"]].div(t["min"] / 90, axis=0)
    out["recuperacao"] = (t.rec + t.tk) / t["min"] * 90
    out["xpv_passe"] = t.xpv / t.ok
    out["xp_acima"] = (t.ok - t.xp) / t.passes
    return out


def _consistency(games: pd.DataFrame, group_of: pd.Series, role_of_ss: pd.Series) -> pd.Series:
    """% de jogos (45+ min) em que o atleta rende acima do jogo mediano da posição na liga."""
    g = games[games["min"].ge(MIN_GAME_MINUTES) & games.ss.isin(group_of.index)].copy()
    g["steal"] = g.rec + g.int + g.tk
    g["protect"] = g.clr + g.blk
    g["above_xp"] = g.ok - g.xp
    cols = ["steal", "protect", "above_xp", "advance", "xkp", "xt", "ga", "drible_valor", "cond_area"]
    per90 = g[cols].div(g["min"] / 90, axis=0)
    group, role = g.ss.map(group_of), g.ss.map(role_of_ss)
    by = per90.groupby(group)
    z = ((per90 - by.transform("mean")) / by.transform("std")).clip(-3, 3).fillna(0)
    score = pd.Series(0.0, index=g.index)
    for name, weights in GAME_WEIGHTS.items():
        rows = role.eq(name)
        score[rows] = (z.loc[rows, list(weights)] * pd.Series(weights)).sum(axis=1)
    above = score.gt(score.groupby(group).transform("median")).groupby(g.ss)
    return above.mean().where(above.size() >= MIN_GAMES)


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
        "prof_ok": won("Passes em profundidade/90", "Passes em profundidade certos, %"),
        "prog_ok": won("Passes progressivos/90", "Passes progressivos certos, %"),
        "terco_ok": won("Passes para terço final/90", "Passes certos para terço final, %"),
        "longo_ok": won("Passes longos/90", "Passes longos certos, %"),
        "passe_pct": w("Passes certos, %"),
        "corrida_prog": w("Corridas progressivas/90"),
        "drible_ok": won("Dribles/90", "Dribles com sucesso, %"),
        "falta_sofrida": w("Faltas sofridas/90"),
        "rec_prof": w("Receção de passes em profundidade/90"),
        "ddef_pct": w("Duelos defensivos ganhos, %"),
        "inter_posse": w("Interceções ajust. à posse"),
        "recuperacao_ss": s("ball_recovery"),
        "driblado": -s("challenge_lost"),
        "falta": -w("Faltas/90"),
        "aereo_ok": won("Duelos aérios/90", "Duelos aéreos ganhos, %"),
        "aereo_pct": w("Duelos aéreos ganhos, %"),
    }


def build_index(d: pd.DataFrame, repos: dict[str, Path]) -> pd.DataFrame:
    """No índice de ``d``: função, grupo, z final, percentil de cada medida (``pct_*``),
    constância (%), gols, assistências e se a linha tem mapa de ações."""
    roles = pd.Series([role_of(f, p) for f, p in zip(d.fam, d.pos)], index=d.index)
    group = comparison_group(d, roles)
    jobs_of = list(d.groupby(["site", "league", "season"]).groups.items())
    jobs = [(repos[site], site, league, int(season)) for (site, league, season), _ in jobs_of]
    parts = []
    with ProcessPoolExecutor() as pool:
        for (key, idx), (wy, ss, games) in zip(jobs_of, pool.map(_load, jobs)):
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
            part["goals"] = pd.to_numeric(sheet["Golos"], errors="coerce")
            part["assists"] = pd.to_numeric(sheet["Assistências"], errors="coerce")
            if len(games):
                known = rows[rows.ss.notna()].drop_duplicates("ss")
                maps = _map_measures(games)
                maps["constancia"] = _consistency(games, group[known.index].set_axis(known.ss), roles[known.index].set_axis(known.ss))
                for col in maps:
                    part[col] = rows.ss.map(maps[col])
            parts.append(part)
    x = pd.concat(parts).reindex(d.index)
    for col, source in (("gps_vel", "top_speed"), ("gps_sprints", "sprints_p90"), ("gps_km", "kilometers_p90"), ("gps_alta", "high_speed_km_p90")):
        x[col] = [g.get(source) if isinstance(g, dict) and (g.get("minutes") or 0) >= MIN_TRACKED_MINUTES else np.nan for g in d.gps]

    keys = [d.league, d.season, group]

    def zscore(col: pd.Series) -> pd.Series:
        g = col.groupby(keys)
        return (col - g.transform("mean")) / g.transform("std")

    z = x.drop(columns=["goals", "assists"]).astype(float).apply(zscore).clip(-CLIP, CLIP)
    out = x[["goals", "assists"]].copy()
    out["role"], out["grp"] = roles, group
    out["tracked"] = x["xkp"].notna()
    out["steady"] = x["constancia"] * 100
    final = pd.DataFrame({m: z[m].fillna(z[list(reserve)].mean(axis=1)) if reserve else z[m] for m, (_, _, reserve, _) in MEASURES.items()})
    for m in MEASURES:
        out[f"z_{m}"] = final[m]
        out[f"pct_{m}"] = final[m].groupby(keys).rank(pct=True) * 100
    weight = pd.DataFrame([weights_of(r, c) for r, c in zip(roles, d.covers)], index=d.index).reindex(columns=list(MEASURES)).fillna(0)
    known = final[list(MEASURES)].notna()
    total = (final[list(MEASURES)].fillna(0) * weight).sum(axis=1) / (known * weight).sum(axis=1)
    out["z"] = zscore(total)
    return out
