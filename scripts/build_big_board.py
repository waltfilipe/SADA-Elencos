"""Big Board: um nível único por atleta, na régua da Série A.

1. Índice da temporada por posição (``big_board_index.py``): medidas por 90 do
   Wyscout, SofaScore e mapa de ações, GPS e constância, em desvios contra
   liga + ano + posição (600+ min).
2. Força da liga em desvios, com a Série A em zero = 85% ponte (atletas que
   jogaram em 2+ ligas, efeito fixo por atleta) + 15% mercado (diferença de ln do
   valor mediano / desvio do ln do valor dentro da liga). A ponte sozinha
   subestima a distância: só entra nela quem mudou de liga E jogou 600+ min.
   O peso do mercado é uma escolha, não um número estimado (ver README).
3. Média de 2024–26 ponderada por minutos (cada ano para trás vale 50%),
   encolhida para a média da liga (900 minutos de peso). Temporada passada em outra
   posição vale metade.

A prioridade (raridade, idade, custo e hierarquia) é somada ao nível na tela
(``lib/bigBoard.ts``); daqui saem os insumos: perfis que o atleta cobre, valor esperado
e bônus de carreira (data/big-board/careers.json, de ``fetch_careers.py``).

Nível = 6,7 + 0,3 × z. Lê os dados dos outros dois sites (clones ao lado):

    python scripts/build_big_board.py [--scout ../sada-test] [--latam ../sada-latinoamerica]
        [--sada-values http://localhost:3311]   # Valor SADA p/ quem não tem TM

Saída: public/big-board/board.json (tela /lab/big-board) e, nos outros sites,
data/big-board/ranks.json (posição do atleta na ficha).
"""
from __future__ import annotations

import argparse
import datetime
import glob
import json
import re
import unicodedata
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd

from big_board_index import MEASURES, PROFILE_WEIGHTS, WEIGHTS, build_index, covered_profiles
from performance_value import add_performance_value

ROOT = Path(__file__).resolve().parents[1]
YEAR = 2026
MIN_MINUTES = 600
MARKET_WEIGHT = 0.15
DECAY = 0.5
SHRINK_MIN = 900
FIRST_SEASON = 2024
RIDGE = 0.5
MIN_VALUES = 15
LOW_CONFIDENCE_PAIRS = 200
OTHER_ROLE = 0.5  # temporada passada em outra posição: prevê menos (r 0,24 contra 0,42)

# Hierarquia: nível médio das competições da carreira (minutos; meia-vida de 6 anos). Bônus
# pequeno, decisão da comissão: no teste a carreira não melhorou a previsão do ano seguinte.
CAREERS = ROOT / "data/big-board/careers.json"
CAREER_HALF_LIFE = 6
CAREER_SHRINK = 1500  # minutos na régua 0,3
CAREER_FLOOR, CAREER_TOP = 0.55, 0.80  # Séries A/B em sequência ≈ 0,55; elite ≈ 0,80
CAREER_BONUS = 0.05
COMPETITION_LEVEL = {comp: level for level, comps in {
    1.0: "GB1 ES1 IT1 L1 FR1 CL FIWC EURO",
    0.8: "PO1 NL1 EL BE1 TR1 RU1 COPA WMQ4 KLUB BRA1 CLI",
    0.65: "CLQ ELQ AR1N ARG1 ARGC ARCA TDeC TDeA MEX1 MEXA POMX MLS1 GB2 ES2 SA1 GR1 UKR1 A1P1 A1P2 CS CCL IT2 L2 "
          "SC1 A1 C1 DK1 SER1 TS1 KR1 PL1 UAE1 CIT CDR FAC DFB BRC UCOL SCIN",
    0.5: "BRA2 CLPD COLP COL1 COLF CDLP EC1N PR1A PR1C URU1 URUC PO2 JAP1 RSK1 CSL QSL RO1 CDCA MEXB FR2 CB20 BCP1 BRCG",
    0.35: "BRA3 BO1A BO1C VZ1A VZ1C ARG2 CLPI CL2B CO2T CO22 EC2L PAR2 URU2 PO3 BRPR BRCM BRRS BRSC BRNE BRGO BRPE "
          "BRCB BRCE CHL1 EL1S EL1A COPO COLO ECUP",
}.items() for comp in comps.split()}
OTHER_COMPETITION = 0.25
FRIENDLY = "FS"
ELITE_LABEL = {
    "GB1": "Premier League", "ES1": "LaLiga", "IT1": "Serie A da Itália", "L1": "Bundesliga", "FR1": "Ligue 1",
    "CL": "Champions League", "FIWC": "Copa do Mundo", "EURO": "Eurocopa", "PO1": "Liga Portugal", "NL1": "Eredivisie",
    "EL": "Liga Europa", "BE1": "Liga da Bélgica", "TR1": "Liga da Turquia", "RU1": "Liga da Rússia", "COPA": "Copa América",
    "WMQ4": "Eliminatórias", "KLUB": "Mundial de Clubes", "BRA1": "Brasileirão", "CLI": "Libertadores",
}

BR = ["serie-a", "serie-b", "serie-c"]
LATAM_1 = ["arg-primera", "uru-primera", "chi-primera", "col-primera", "ecu-primera",
           "per-primera", "ven-primera", "par-primera", "bol-primera"]
LATAM_2 = ["arg-nacional", "uru-segunda", "chi-ascenso", "col-segunda", "ecu-segunda", "par-segunda"]
# Ligas que cada Série enxerga (pedido da comissão).
SCOPES = {
    "serie-a": BR + LATAM_1,
    "serie-b": ["serie-b", "serie-c"] + LATAM_1 + ["arg-nacional", "col-segunda"],
    "serie-c": ["serie-b", "serie-c"] + LATAM_2,
}
# Board citado na ficha: Brasil = o da própria Série; demais = o mais alto que inclui a liga.
HOME = {lg: lg if lg in SCOPES else next(s for s in SCOPES if lg in SCOPES[s]) for lg in BR + LATAM_1 + LATAM_2}
FAMILIES = ["zagueiros", "laterais", "meio-campistas", "extremos", "atacantes"]


def norm(text: object) -> set[str]:
    raw = unicodedata.normalize("NFD", text if isinstance(text, str) else "").encode("ascii", "ignore").decode().lower()
    return {t for t in re.findall(r"[a-z0-9]+", raw) if len(t) > 2 and t not in {"club", "clube", "atletico", "deportivo"}}


def load_rows(site_dirs: dict[str, Path]) -> pd.DataFrame:
    rows = []
    for site, data in site_dirs.items():
        leagues = BR + ["serie-d"] if site == "br" else LATAM_1 + LATAM_2
        for league in leagues:
            files = [(YEAR, data / league / "players.json")]
            files += [(int(Path(f).parent.name), Path(f)) for f in glob.glob(str(data / league / "seasons/*/players.json"))]
            for season, path in files:
                gps, shares = {}, {}  # GPS e parcelas de perfil só existem nos arquivos por posição
                for family in path.parent.glob("family-*.json"):
                    for p in json.loads(family.read_text(encoding="utf-8"))["players"]:
                        if p.get("physical_run"):
                            gps[p["player_id"]] = p["physical_run"]
                        cluster = p.get("cluster") or {}
                        if cluster.get("shares"):
                            shares[(p["player_id"], cluster.get("family"))] = cluster["shares"]
                for p in json.loads(path.read_text(encoding="utf-8"))["players"]:
                    if (p.get("minutes") or 0) < MIN_MINUTES or p.get("rating") is None or p.get("position_family") not in FAMILIES:
                        continue
                    tm = p.get("transfermarkt") or {}
                    rows.append({
                        "site": site, "league": league, "season": season, "pid": p["player_id"],
                        "name": p.get("name_display") or p["name"], "raw_name": p["name"], "club": p.get("club"),
                        "fam": p["position_family"], "pos": p.get("position"), "profile": p.get("profile"),
                        "covers": covered_profiles(shares.get((p["player_id"], p["position_family"]))),
                        "minutes": p["minutes"], "rating": p["rating"], "gps": gps.get(p["player_id"]), "birth": p.get("birth_year"),
                        "foot": p.get("foot"), "nat": p.get("nationality"),
                        "ath": f"{site}:{p['athlete_id']}" if p.get("athlete_id") else None,
                        "tm": str(tm["id"]) if tm.get("id") else None,
                        "ss": str(p["sofascore_id"]) if p.get("sofascore_id") else None,
                        "photo": tm.get("photo"), "value": tm.get("market_value_eur"),
                        "contract": tm.get("contract_until"), "loan": tm.get("on_loan_from"), "tm_club": tm.get("club"),
                    })
    return pd.DataFrame(rows)


def link_people(d: pd.DataFrame) -> list[int]:
    """Mesmo atleta entre ligas/anos/sites: athlete_id do site, tm ou SofaScore (nascimento ±1 ano)."""
    parent = list(range(len(d)))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    birth = d["birth"].tolist()
    for col in ("ath", "tm", "ss"):
        first: dict[str, int] = {}
        for i, key in enumerate(d[col].tolist()):
            if not isinstance(key, str):
                continue
            j = first.setdefault(key, i)
            if birth[i] and birth[j] and abs(birth[i] - birth[j]) > 1:  # NaN compara falso
                continue
            parent[find(i)] = find(j)
    return [find(i) for i in range(len(d))]


def bridge_strength(d: pd.DataFrame, leagues: list[str]) -> tuple[np.ndarray, pd.Series]:
    """z = talento do atleta − força da liga (efeito fixo por atleta, ridge fraco)."""
    m = d[d.groupby("who").league.transform("nunique") > 1]
    n = len(leagues)
    ix = {lg: i for i, lg in enumerate(leagues)}
    w = (m.minutes / (m.minutes + 900)).to_numpy()
    X = np.zeros((len(m), n + 1))
    X[np.arange(len(m)), m.league.map(ix)] = -1
    X[:, n] = ((m.season - m.birth).fillna(26) - 26).to_numpy() ** 2 / 25
    y = m.z.to_numpy(copy=True)
    who = pd.factorize(m.who)[0]
    sw = np.bincount(who, w)
    y -= (np.bincount(who, w * y) / sw)[who]
    for j in range(n + 1):
        X[:, j] -= (np.bincount(who, w * X[:, j]) / sw)[who]
    A = X.T @ (X * w[:, None]) + np.diag([1e6 if lg == "serie-a" else RIDGE for lg in leagues] + [1e-9])
    beta = np.linalg.solve(A, X.T @ (y * w))
    return beta[:n], m.groupby("league").who.nunique()


def market_strength(d: pd.DataFrame, leagues: list[str]) -> np.ndarray:
    c = d[(d.season == YEAR) & d.value.notna()].copy()
    c["lnv"] = np.log(c.value.astype(float))
    c["a"] = (YEAR - c.birth).fillna(26) - 26
    sds, ns = [], []
    for _, g in c.groupby(["league", "fam"]):
        if len(g) > 15:
            X = np.c_[np.ones(len(g)), g.a, g.a**2]
            sds.append((g.lnv - X @ np.linalg.lstsq(X, g.lnv, rcond=None)[0]).std())
            ns.append(len(g))
    sd = np.average(sds, weights=ns)
    med, n = c.groupby("league").lnv.median(), c.groupby("league").size()
    out = {lg: (med[lg] - med["serie-a"]) / sd for lg in leagues if n.get(lg, 0) >= MIN_VALUES}
    second = float(np.mean([out[lg] for lg in LATAM_2 if lg in out]))
    return np.array([out.get(lg, second) for lg in leagues])


def career_bonus(career: dict | None) -> tuple[float, list[list]]:
    """Bônus de hierarquia (em nível) e as competições de elite da carreira: [nome, jogos]."""
    if not career:
        return 0.0, []
    total = points = 0.0
    games: dict[str, int] = {}
    for comp, years in career.items():
        if comp == FRIENDLY:
            continue
        for year, (played, minutes) in years.items():
            w = minutes * 0.5 ** ((YEAR - int(year)) / CAREER_HALF_LIFE)
            total += w
            points += w * COMPETITION_LEVEL.get(comp, OTHER_COMPETITION)
            if comp in ELITE_LABEL:
                games[comp] = games.get(comp, 0) + played
    rate = (points + 0.3 * CAREER_SHRINK) / (total + CAREER_SHRINK)
    bonus = CAREER_BONUS * min(1.0, max(0.0, (rate - CAREER_FLOOR) / (CAREER_TOP - CAREER_FLOOR)))
    best = sorted(games, key=lambda c: (-COMPETITION_LEVEL[c], -games[c]))[:4]
    return round(bonus, 3), [[ELITE_LABEL[c], games[c]] for c in best]


def value_model(rows: pd.DataFrame) -> dict:
    """ln(valor) esperado por nível, idade e posição. Sem a liga: um atleta bom de liga barata sai como oportunidade."""
    c = rows[rows.value.notna() & (rows.value > 0) & rows.birth.notna()]
    roles, e, a = list(WEIGHTS), c.level - 6.7, YEAR - c.birth - 26
    X = np.c_[np.ones(len(c)), e, e**2, a, a**2, *[c.role.eq(r).astype(float) for r in roles[1:]]]
    return {"roles": roles, "coef": np.linalg.lstsq(X.astype(float), np.log(c.value.astype(float)), rcond=None)[0].round(5).tolist()}


def fetch_sada_values(base: str | None) -> dict[tuple[str, str], float]:
    values: dict[tuple[str, str], float] = {}
    for league in BR if base else []:
        with urllib.request.urlopen(f"{base.rstrip('/')}/api/players?league={league}", timeout=120) as res:
            payload = json.load(res)
        for p in payload["players"]:
            if p.get("sada_value"):
                values[(league, p["player_id"])] = float(p["sada_value"])
    return values


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--scout", type=Path, default=ROOT.parent / "sada-test")
    ap.add_argument("--latam", type=Path, default=ROOT.parent / "sada-latinoamerica")
    ap.add_argument("--sada-values", default=None, help="origem do SADA Scout para o Valor SADA (sem TM)")
    args = ap.parse_args()

    d = load_rows({"br": args.scout / "data", "latam": args.latam / "data"})
    d["who"] = link_people(d)
    d = d.join(build_index(d, {"br": args.scout, "latam": args.latam}))
    leagues = sorted(d.league.unique())
    bridge, pairs = bridge_strength(d, leagues)
    market = market_strength(d, leagues)
    strength = dict(zip(leagues, (1 - MARKET_WEIGHT) * bridge + MARKET_WEIGHT * market))

    # Uma linha por atleta em 2026: a do clube atual no TM; senão, a de mais minutos.
    cur = d[(d.season == YEAR) & d.league.isin(HOME)].copy()
    cur["here"] = [len(norm(a) & norm(b)) > 0 for a, b in zip(cur.club, cur.tm_club)]
    cur = cur.sort_values(["here", "minutes"], ascending=False)
    main_row = cur.drop_duplicates("who").set_index("who", drop=False)

    h = d[d.season >= FIRST_SEASON].copy()
    h["s"] = h.league.map(strength)
    now = h.who.map(main_row.role)
    other = (h.season < YEAR) & now.notna() & h.role.ne(now)
    h["w"] = h.minutes * DECAY ** (YEAR - h.season) * np.where(other, OTHER_ROLE, 1)
    h["wz"] = h.w * (h.z + h.s)
    agg = h.groupby("who")[["w", "wz"]].sum()
    prior = main_row.league.map(strength)
    a = agg.loc[main_row.index]
    main_row["level"] = (6.7 + 0.3 * (a.wz + SHRINK_MIN * prior) / (a.w + SHRINK_MIN)).round(3)
    main_row = main_row.sort_values(["level", "minutes"], ascending=False)

    sada = fetch_sada_values(args.sada_values)
    careers = json.loads(CAREERS.read_text(encoding="utf-8")) if CAREERS.exists() else {}
    ref = {f: np.sort(main_row[(main_row.league == "serie-a") & (main_row.fam == f)].level.to_numpy()) for f in FAMILIES}

    players = []
    for r in main_row.to_dict("records"):
        est = None if r["value"] == r["value"] and r["value"] else sada.get((r["league"], r["pid"]))
        value = r["value"] if r["value"] == r["value"] else None
        bonus, elite = career_bonus(careers.get(r["tm"]))
        clean = {
            "id": r["pid"], "lg": r["league"], "n": r["name"], "c": r["club"], "f": r["fam"], "p": r["pos"],
            "pr": r["profile"], "b": int(r["birth"]) if r["birth"] == r["birth"] and r["birth"] else None,
            "ft": r["foot"], "nt": r["nat"], "m": int(r["minutes"]), "ro": r["role"],
            "g": int(r["goals"]) if r["goals"] == r["goals"] else None, "a": int(r["assists"]) if r["assists"] == r["assists"] else None,
            "ms": [int(round(r[f"pct_{m}"])) if r[f"pct_{m}"] == r[f"pct_{m}"] else None for m in WEIGHTS[r["role"]]],
            "nm": None if r["tracked"] else 1, "co": int(round(r["steady"])) if r["steady"] == r["steady"] else None, "lv": round(r["level"], 2),
            "s": round(r["level"], 3),
            "pa": int(round(100 * np.searchsorted(ref[r["fam"]], r["level"]) / len(ref[r["fam"]]))),
            "ph": r["photo"], "v": int(value) if value else (int(round(est, -4)) if est else None),
            "ve": 1 if est and not value else None, "ct": r["contract"], "ln": r["loan"],
            "cv": {k: round(x, 2) for k, x in r["covers"].items()} or None, "h": bonus or None, "hc": elite or None,
        }
        players.append({k: v for k, v in clean.items() if v is not None and v == v})

    add_performance_value(players)

    info = {lg: {"strength": round(float(strength[lg]) * 0.3, 2), "people": int(pairs.get(lg, 0)),
                 "low": int(pairs.get(lg, 0)) < LOW_CONFIDENCE_PAIRS and lg != "serie-a",
                 "n": int((main_row.league == lg).sum())} for lg in HOME}
    today = datetime.date.today().isoformat()
    out = ROOT / "public/big-board/board.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    board = {"season": str(YEAR), "generated": today, "min_minutes": MIN_MINUTES, "scopes": SCOPES, "measures": {m: {"group": g, "label": label, **({"fallback": alt} if alt else {})} for m, (g, label, _, alt) in MEASURES.items()}, "weights": WEIGHTS, "profile_weights": {r: {p: {m: round(x, 1) for m, x in w.items()} for p, w in ps.items()} for r, ps in PROFILE_WEIGHTS.items()}, "value_model": value_model(main_row), "leagues": info, "players": players}
    out.write_text(json.dumps(board, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    # Posições na ficha: [nível, board, liga, posição no board, posição na liga]
    ranks: dict[tuple, dict] = {}
    totals: dict[str, dict] = {}
    for scope in SCOPES:
        sub = main_row[main_row.league.isin(SCOPES[scope])]
        totals[scope] = {"n": len(sub), "fam": sub.fam.value_counts().to_dict()}
        for i, (who, fam_rank) in enumerate(zip(sub.index, sub.groupby("fam").cumcount() + 1)):
            if HOME[sub.league.iat[i]] == scope:
                ranks[who] = {"b": i + 1, "p": int(fam_rank)}
    lr = main_row.groupby("league").cumcount() + 1
    lpr = main_row.groupby(["league", "fam"]).cumcount() + 1
    for site, repo in (("br", args.scout), ("latam", args.latam)):
        payload: dict = {"season": str(YEAR), "generated": today, "min_minutes": MIN_MINUTES, "boards": totals, "leagues": {}}
        for lg in BR if site == "br" else LATAM_1 + LATAM_2:
            sub = main_row[main_row.league == lg]
            payload["leagues"][lg] = {
                "board": HOME[lg], "n": len(sub), "fam": sub.fam.value_counts().to_dict(),
                "players": {r.pid: [round(r.level, 2), ranks[r.who]["b"], int(lr[r.who]), ranks[r.who]["p"], int(lpr[r.who])]
                            for r in sub.itertuples(index=False)},
            }
        target = repo / "data/big-board/ranks.json"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print(pd.DataFrame({"ponte": bridge, "mercado": market, "força": [strength[x] for x in leagues], "atletas ponte": [pairs.get(x, 0) for x in leagues]}, index=leagues).round(2).sort_values("força", ascending=False).to_string())
    print(len(players), "atletas ·", {k: v["n"] for k, v in totals.items()}, "· valor estimado:", sum("ve" in p for p in players), "· sem valor:", sum("v" not in p for p in players), "· sem carreira:", sum(t not in careers for t in main_row.tm))


if __name__ == "__main__":
    main()
