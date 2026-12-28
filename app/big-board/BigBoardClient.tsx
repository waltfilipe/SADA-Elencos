"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ClubLogo } from "@/components/ClubLogo";
import { PlayerPhoto } from "@/components/PlayerPhoto";
import { ScoutTopbar } from "@/components/ScoutTopbar";
import {
  boardClubs,
  measureGroups,
  rankBoard,
  ROLE_LABEL,
  squadNeeds,
  STARTERS,
  type BoardClub,
  type BoardData,
  type BoardRole,
  type BoardScope,
  type RankedPlayer,
} from "@/lib/bigBoard";
import { getLeague, siteOfLeague } from "@/lib/leagues";
import { appPath, scoutPath } from "@/lib/paths";
import { POSITION_FAMILIES } from "@/lib/positions";
import { playerInitials } from "@/lib/scoutTheme";
import type { PositionFamily } from "@/lib/types";

type View = "geral" | "liga" | "posicao";

const VIEWS: { key: View; label: string }[] = [
  { key: "geral", label: "Big Board" },
  { key: "liga", label: "Por liga" },
  { key: "posicao", label: "Por posição" },
];
const SCOPE_LABEL: Record<BoardScope, string> = { "serie-a": "Série A", "serie-b": "Série B", "serie-c": "Série C" };
const PAGE = 50;
const TOP = 10;
const VALUE_CAPS = [250_000, 500_000, 1_000_000, 2_000_000, 5_000_000, 10_000_000];
const AGE_CAPS = [21, 23, 25, 28, 30, 33];
const STORAGE_KEY = "sada-big-board-clube";

const dec = (value: number, digits = 2) =>
  value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${dec(Math.abs(value))}`;
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const familyInfo = (family: PositionFamily) => POSITION_FAMILIES.find((item) => item.key === family)!;
const leagueName = (id: string) => getLeague(id)?.name ?? id;

function euro(value: number): string {
  if (value >= 1_000_000) return `€ ${(value / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  return `€ ${Math.round(value / 1000).toLocaleString("pt-BR")} mil`;
}

function contractLabel(iso?: string): string {
  if (!iso) return "—";
  const [year, month] = iso.split("-");
  return `${month}/${year}`;
}

function contractMonths(iso?: string): number | null {
  if (!iso) return null;
  const [year, month] = iso.split("-").map(Number);
  const now = new Date();
  return (year - now.getFullYear()) * 12 + (month - 1 - now.getMonth());
}

const profileUrl = (player: RankedPlayer) => scoutPath(`/${player.lg}/posicao/${player.f}?atleta=${player.id}`);

function Identity({ player }: { player: RankedPlayer }) {
  return (
    <a className="bb-player" href={profileUrl(player)} target="_blank" rel="noopener noreferrer" title="Abrir a ficha no SADA Scout">
      <span className="bb-photo">
        <PlayerPhoto src={player.ph} alt="" loading="lazy" fallback={<span>{playerInitials(player.n)}</span>} />
      </span>
      <span className="bb-player-copy">
        <strong>{player.n}</strong>
        <span className="bb-club">
          <ClubLogo club={player.c} size={14} site={siteOfLeague(player.lg)} />
          <span>{player.c}</span>
        </span>
      </span>
    </a>
  );
}

/** O que forma o nível: percentil do atleta em cada medida e o peso dela. */
function Breakdown({ player, data }: { player: RankedPlayer; data: BoardData }) {
  return (
    <div className="bb-why">
      <p>
        {data.season}, contra {ROLE_LABEL[player.ro].toLowerCase()} da mesma liga: percentil em cada medida
        (por 90 min, fora percentuais, velocidade e constância) e quanto ela pesa. O nível ainda soma as temporadas
        anteriores e a força da liga.
        {player.nm ? " Sem mapa de ações deste atleta: parte das medidas usa a equivalente do Wyscout." : ""}
      </p>
      <div className="bb-why-groups">
        {measureGroups(data, player.ro).map((group) => (
          <section key={group.name}>
            <h4>
              {group.name} <span className="tabular">{group.weight}%</span>
            </h4>
            <ul>
              {group.items.map(({ measure, weight, index }) => {
                const pct = player.ms[index];
                const info = data.measures[measure];
                return (
                  <li key={measure}>
                    <span>
                      {(player.nm && info.fallback) || info.label}
                      {measure === "constancia" && player.co != null ? ` (${player.co}%)` : ""}
                    </span>
                    <span className="bb-why-weight tabular">{weight}%</span>
                    <span className="bb-why-track" aria-hidden="true">
                      <span style={{ width: `${pct ?? 0}%` }} />
                    </span>
                    <strong className="tabular">{pct ?? "—"}</strong>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function TopList({
  title,
  logo,
  note,
  players,
  rankOf,
  onOpen,
}: {
  title: string;
  logo?: string;
  note: string;
  players: RankedPlayer[];
  rankOf: (player: RankedPlayer) => number;
  onOpen: () => void;
}) {
  return (
    <section className="bb-top">
      <header>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {logo ? <img src={logo} alt="" loading="lazy" /> : null}
        <div>
          <h2>{title}</h2>
          <p>{note}</p>
        </div>
        <button type="button" onClick={onOpen}>
          Ver todos
        </button>
      </header>
      {players.length ? (
        <ol>
          {players.slice(0, TOP).map((player) => (
            <li key={player.key} className={player.own ? "is-own" : undefined}>
              <span className="bb-rank tabular">{rankOf(player)}</span>
              <Identity player={player} />
              <span className="bb-top-side">
                <strong className="tabular">{dec(player.lv)}</strong>
                <span className="tabular" title="Colocação no Big Board">
                  {player.rank}º geral
                </span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="bb-empty">Ninguém passa nos filtros.</p>
      )}
    </section>
  );
}

export function BigBoardClient() {
  const [data, setData] = useState<BoardData | null>(null);
  const [failed, setFailed] = useState(false);
  const [target, setTarget] = useState<BoardClub | null>(null);
  const [view, setView] = useState<View>("geral");
  const [family, setFamily] = useState<PositionFamily | "">("");
  const [league, setLeague] = useState("");
  const [profile, setProfile] = useState("");
  const [query, setQuery] = useState("");
  const [maxAge, setMaxAge] = useState(0);
  const [maxValue, setMaxValue] = useState(0);
  const [nationality, setNationality] = useState<"" | "br" | "ext">("");
  const [ending, setEnding] = useState(false);
  const [upgrade, setUpgrade] = useState(false);
  const [showOwn, setShowOwn] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    fetch(appPath("/big-board/board.json"))
      .then((res) => {
        if (!res.ok) throw new Error(String(res.status));
        return res.json() as Promise<BoardData>;
      })
      .then((payload) => {
        const list = boardClubs(payload);
        const params = new URLSearchParams(window.location.search);
        let wanted = params.get("time");
        try {
          wanted ??= window.localStorage.getItem(STORAGE_KEY);
        } catch {
          // navegador sem armazenamento: começa no primeiro clube
        }
        setTarget(list.find((item) => `${item.league}|${item.club}` === wanted) ?? list[0] ?? null);
        const wantedView = VIEWS.find((item) => item.key === params.get("ver"));
        if (wantedView) setView(wantedView.key);
        const wantedFamily = POSITION_FAMILIES.find((item) => item.key === params.get("pos"));
        if (wantedFamily) setFamily(wantedFamily.key);
        setLeague(params.get("liga") ?? "");
        setData(payload);
      })
      .catch(() => setFailed(true));
  }, []);

  const clubs = useMemo(() => (data ? boardClubs(data) : []), [data]);
  const needs = useMemo(() => (data && target ? squadNeeds(data, target, clubs) : []), [data, target, clubs]);
  const board = useMemo(() => (data && target ? rankBoard(data, target, needs) : []), [data, target, needs]);
  const scopeLeagues = useMemo(() => (data && target ? data.scopes[target.league] : []), [data, target]);
  const activeLeague = (scopeLeagues as string[]).includes(league) ? league : "";

  useEffect(() => {
    if (!target) return;
    const params = new URLSearchParams({ time: `${target.league}|${target.club}` });
    if (view !== "geral") params.set("ver", view);
    if (family) params.set("pos", family);
    if (activeLeague) params.set("liga", activeLeague);
    window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
    try {
      window.localStorage.setItem(STORAGE_KEY, `${target.league}|${target.club}`);
    } catch {
      // sem armazenamento: só não lembra o clube
    }
  }, [target, view, family, activeLeague]);

  useEffect(() => setLimit(PAGE), [target, view, family, league, profile, query, maxAge, maxValue, nationality, ending, upgrade, showOwn]);

  const profiles = useMemo(
    () => (family ? [...new Set(board.filter((p) => p.f === family && p.pr).map((p) => p.pr!))].sort() : []),
    [board, family],
  );
  const activeProfile = profiles.includes(profile) ? profile : "";

  const filtered = useMemo(() => {
    const text = fold(query.trim());
    const year = Number(data?.season ?? 0);
    return board.filter((player) => {
      if (!showOwn && player.own) return false;
      // Na visão por liga/posição o próprio recorte vira coluna.
      if (family && view !== "posicao" && player.f !== family) return false;
      if (activeLeague && view !== "liga" && player.lg !== activeLeague) return false;
      if (activeProfile && view !== "posicao" && player.pr !== activeProfile) return false;
      if (maxAge && (!player.b || year - player.b > maxAge)) return false;
      if (maxValue && (player.v == null || player.v > maxValue)) return false;
      if (nationality && (player.nt === "Brazil") !== (nationality === "br")) return false;
      if (ending) {
        const months = contractMonths(player.ct);
        if (months == null || months > 12) return false;
      }
      if (upgrade && (player.gain == null || player.gain <= 0)) return false;
      if (text && !fold(`${player.n} ${player.c}`).includes(text)) return false;
      return true;
    });
  }, [board, data, view, family, activeLeague, activeProfile, query, maxAge, maxValue, nationality, ending, upgrade, showOwn]);

  const openTable = (next: { family?: PositionFamily; league?: string }) => {
    if (next.family) setFamily(next.family);
    if (next.league) setLeague(next.league);
    setView("geral");
  };

  const year = Number(data?.season ?? 0);

  return (
    <div className="scout-root shadow-page bb-page">
      <ScoutTopbar active="big-board" />
      <main className="bb-body">
        <header className="bb-header">
          <div>
            <h1>Big Board</h1>
            <p>
              {target && data
                ? `${board.length.toLocaleString("pt-BR")} atletas de ${scopeLeagues.length} ligas, na régua da Série A`
                : "Alvos de todas as ligas numa régua só"}
            </p>
          </div>
          {target ? (
            <label className="bb-club-picker">
              <ClubLogo club={target.club} size={34} site="br" />
              <span>Time</span>
              <select
                value={`${target.league}|${target.club}`}
                onChange={(event) =>
                  setTarget(clubs.find((item) => `${item.league}|${item.club}` === event.target.value) ?? target)
                }
              >
                {(Object.keys(SCOPE_LABEL) as BoardScope[]).map((scope) => (
                  <optgroup key={scope} label={SCOPE_LABEL[scope]}>
                    {clubs
                      .filter((item) => item.league === scope)
                      .map((item) => (
                        <option key={item.club} value={`${scope}|${item.club}`}>
                          {item.club}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
          ) : null}
        </header>

        {failed ? <p className="bb-empty">Não foi possível carregar o Big Board. Recarregue a página.</p> : null}
        {!data && !failed ? <p className="bb-empty">Carregando o Big Board…</p> : null}

        {data && target ? (
          <>
            <section className="bb-needs" aria-label={`Titulares do ${target.club} por posição`}>
              {needs.map((need) => {
                const weak = need.rank != null && need.rank > need.clubs * 0.65;
                const strong = need.rank != null && need.rank <= need.clubs * 0.25;
                return (
                  <button
                    key={need.family}
                    type="button"
                    className={`bb-need${family === need.family ? " active" : ""}${weak ? " is-weak" : strong ? " is-strong" : ""}`}
                    aria-pressed={family === need.family}
                    title={`Titulares por minutos: ${need.starters.map((p) => `${p.n} (${dec(p.lv)})`).join(", ") || "sem dados"}`}
                    onClick={() => {
                      setFamily(family === need.family ? "" : need.family);
                      if (view === "posicao") setView("geral");
                    }}
                  >
                    <span className="bb-need-label">{familyInfo(need.family).label}</span>
                    <strong className="tabular">{need.level == null ? "—" : dec(need.level)}</strong>
                    <span className="bb-need-rank">
                      {need.rank == null ? "sem dados" : `${need.rank}º de ${need.clubs} na ${SCOPE_LABEL[target.league]}`}
                    </span>
                    <span className="bb-need-names">{need.starters.map((player) => player.n).join(", ")}</span>
                  </button>
                );
              })}
            </section>

            <div className="bb-tabs" role="tablist" aria-label="Visão do Big Board">
              {VIEWS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={view === item.key}
                  className={view === item.key ? "active" : undefined}
                  onClick={() => setView(item.key)}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="bb-filters" aria-label="Filtros">
              <input
                type="search"
                value={query}
                placeholder="Atleta ou clube"
                aria-label="Buscar atleta ou clube"
                onChange={(event) => setQuery(event.target.value)}
              />
              {view !== "liga" ? (
                <select aria-label="Liga" value={activeLeague} onChange={(event) => setLeague(event.target.value)}>
                  <option value="">Todas as ligas</option>
                  {scopeLeagues.map((id) => (
                    <option key={id} value={id}>
                      {leagueName(id)}
                    </option>
                  ))}
                </select>
              ) : null}
              {view !== "posicao" ? (
                <select
                  aria-label="Posição"
                  value={family}
                  onChange={(event) => setFamily(event.target.value as PositionFamily | "")}
                >
                  <option value="">Todas as posições</option>
                  {POSITION_FAMILIES.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label}
                    </option>
                  ))}
                </select>
              ) : null}
              {view !== "posicao" && profiles.length ? (
                <select aria-label="Perfil" value={activeProfile} onChange={(event) => setProfile(event.target.value)}>
                  <option value="">Todos os perfis</option>
                  {profiles.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              ) : null}
              <select aria-label="Idade máxima" value={maxAge} onChange={(event) => setMaxAge(Number(event.target.value))}>
                <option value={0}>Qualquer idade</option>
                {AGE_CAPS.map((age) => (
                  <option key={age} value={age}>
                    Até {age} anos
                  </option>
                ))}
              </select>
              <select aria-label="Valor máximo" value={maxValue} onChange={(event) => setMaxValue(Number(event.target.value))}>
                <option value={0}>Qualquer valor</option>
                {VALUE_CAPS.map((value) => (
                  <option key={value} value={value}>
                    Até {euro(value)}
                  </option>
                ))}
              </select>
              <select
                aria-label="Nacionalidade"
                value={nationality}
                onChange={(event) => setNationality(event.target.value as "" | "br" | "ext")}
              >
                <option value="">Todas as nacionalidades</option>
                <option value="br">Brasileiros</option>
                <option value="ext">Estrangeiros</option>
              </select>
              <label>
                <input type="checkbox" checked={upgrade} onChange={(event) => setUpgrade(event.target.checked)} />
                Acima dos meus titulares
              </label>
              <label>
                <input type="checkbox" checked={ending} onChange={(event) => setEnding(event.target.checked)} />
                Contrato em até 12 meses
              </label>
              <label>
                <input type="checkbox" checked={showOwn} onChange={(event) => setShowOwn(event.target.checked)} />
                Mostrar meu elenco
              </label>
            </div>

            {view === "geral" ? (
              <>
                <div className="bb-table-wrap">
                  <table className="bb-table">
                    <thead>
                      <tr>
                        <th scope="col" title="Colocação entre todas as ligas deste board">Geral</th>
                        <th scope="col" title="Colocação na própria liga">Liga</th>
                        <th scope="col" title="Colocação na posição, entre todas as ligas deste board">Posição</th>
                        <th scope="col" className="bb-left">Atleta</th>
                        <th scope="col" className="bb-left">Competição</th>
                        <th scope="col" className="bb-left">Função</th>
                        <th scope="col">Idade</th>
                        <th scope="col" title="Gols na competição em 2026">Gols</th>
                        <th scope="col" title="Assistências na competição em 2026">Assist.</th>
                        <th scope="col" title="Índice da posição ajustado pela força da liga">Nível</th>
                        <th scope="col" title={`Nível − média dos titulares do ${target.club} na posição`}>vs titulares</th>
                        <th scope="col">Valor</th>
                        <th scope="col">Contrato</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.slice(0, limit).map((player) => (
                        <Fragment key={player.key}>
                        <tr className={player.own ? "is-own" : undefined}>
                          <td className="bb-rank tabular">{player.rank}</td>
                          <td className="tabular">{player.leagueRank}</td>
                          <td className="tabular">{player.famRank}</td>
                          <td className="bb-left">
                            <Identity player={player} />
                          </td>
                          <td className="bb-left">
                            {leagueName(player.lg)}
                            {data.leagues[player.lg]?.low ? (
                              <span className="bb-low" title="Poucos atletas jogaram nesta liga e em outra: o ajuste é menos confiável">
                                ajuste incerto
                              </span>
                            ) : null}
                          </td>
                          <td className="bb-left">
                            {player.p ?? familyInfo(player.f).label}
                            {player.pr ? <span className="bb-sub">{player.pr}</span> : null}
                          </td>
                          <td className="tabular">{player.b ? year - player.b : "—"}</td>
                          <td className="tabular">{player.g ?? "—"}</td>
                          <td className="tabular">{player.a ?? "—"}</td>
                          <td className="tabular bb-level">
                            <button
                              type="button"
                              aria-expanded={open === player.key}
                              aria-label={`Nível ${dec(player.lv)}: ver como foi formado`}
                              title={`Acima de ${player.pa}% da posição na Série A. Clique para ver o que forma o nível.`}
                              onClick={() => setOpen(open === player.key ? null : player.key)}
                            >
                              {dec(player.lv)}
                              <i className={`fa-solid fa-chevron-${open === player.key ? "up" : "down"}`} aria-hidden="true" />
                            </button>
                          </td>
                          <td className={`tabular${player.gain == null ? "" : player.gain > 0 ? " bb-up" : " bb-down"}`}>
                            {player.gain == null ? "—" : signed(player.gain)}
                          </td>
                          <td className="tabular" title={player.ve ? "Estimativa do modelo SADA (sem valor no Transfermarkt)" : undefined}>
                            {player.v == null ? "—" : `${euro(player.v)}${player.ve ? "*" : ""}`}
                          </td>
                          <td className="tabular">
                            {contractLabel(player.ct)}
                            {player.ln ? <span className="bb-sub">emprestado</span> : null}
                          </td>
                        </tr>
                        {open === player.key ? (
                          <tr className="bb-why-row">
                            <td colSpan={13}>
                              <Breakdown player={player} data={data} />
                            </td>
                          </tr>
                        ) : null}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!filtered.length ? <p className="bb-empty">Ninguém passa nos filtros.</p> : null}
                <div className="bb-more">
                  <span>
                    {Math.min(limit, filtered.length).toLocaleString("pt-BR")} de {filtered.length.toLocaleString("pt-BR")} atletas
                  </span>
                  {limit < filtered.length ? (
                    <button type="button" onClick={() => setLimit(limit + PAGE)}>
                      Mostrar mais {PAGE}
                    </button>
                  ) : null}
                </div>
              </>
            ) : null}

            {view === "liga" ? (
              <div className="bb-columns">
                {scopeLeagues.map((id) => (
                  <TopList
                    key={id}
                    title={leagueName(id)}
                    logo={getLeague(id)?.logo}
                    note={`${data.leagues[id].n} atletas${data.leagues[id].low ? " · ajuste incerto" : ""}`}
                    players={filtered.filter((player) => player.lg === id)}
                    rankOf={(player) => (family ? player.famLeagueRank : player.leagueRank)}
                    onOpen={() => openTable({ league: id })}
                  />
                ))}
              </div>
            ) : null}

            {view === "posicao" ? (
              <div className="bb-columns">
                {POSITION_FAMILIES.map((item) => (
                  <TopList
                    key={item.key}
                    title={item.label}
                    note={activeLeague ? leagueName(activeLeague) : "Todas as ligas do board"}
                    players={filtered.filter((player) => player.f === item.key)}
                    rankOf={(player) => (activeLeague ? player.famLeagueRank : player.famRank)}
                    onOpen={() => openTable({ family: item.key })}
                  />
                ))}
              </div>
            ) : null}

            <details className="bb-method">
              <summary>Como o nível é calculado</summary>
              <p>
                Cada posição tem sua própria conta, com medidas por 90 minutos do Wyscout, do SofaScore e do mapa de ações,
                mais GPS e constância. O atleta é comparado com a posição dele na liga e no ano. Depois entram a força da
                liga e as temporadas de 2024 a {data.season} (cada ano para trás vale metade), com uma puxada para a média
                quando há poucos minutos. 6,70 é o atleta médio da Série A na posição. Só entram atletas com{" "}
                {data.min_minutes}+ minutos em {data.season}; goleiros ficam fora.
              </p>
              <p>
                Constância é a % de jogos (45+ min) em que o atleta rende acima do jogo mediano da posição na liga. xKP, xPV,
                xP, conduções e constância vêm do mapa de ações: em {data.season}, Séries A e B, Argentina, Chile, Colômbia e
                Equador. Sem ele, entra a medida equivalente do Wyscout; o que falta sai da conta e o resto ocupa o peso.
              </p>
              <div className="bb-table-wrap">
                <table className="bb-strength bb-weights">
                  <thead>
                    <tr>
                      <th scope="col" className="bb-left">Peso de cada medida</th>
                      {(Object.keys(data.weights) as BoardRole[]).map((role) => (
                        <th key={role} scope="col">{ROLE_LABEL[role]}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(data.measures).map(([measure, info]) => (
                      <tr key={measure}>
                        <td className="bb-left">
                          {info.label}
                          <span className="bb-sub">
                            {info.group}
                            {info.fallback ? ` · sem mapa: ${info.fallback.toLowerCase()}` : ""}
                          </span>
                        </td>
                        {(Object.keys(data.weights) as BoardRole[]).map((role) => (
                          <td key={role} className="tabular">
                            {data.weights[role][measure] ? `${data.weights[role][measure]}%` : "—"}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p>
                A força da liga vem 85% de atletas que jogaram em duas ou mais ligas e 15% do valor de mercado. É uma
                estimativa: use a ordem para montar a lista, não para decidir por centésimos. Titulares são os de mais
                minutos no ano ({Object.entries(STARTERS).map(([key, count]) => `${count} ${familyInfo(key as PositionFamily).short}`).join(", ")}).
              </p>
              <table className="bb-strength">
                <thead>
                  <tr>
                    <th scope="col" className="bb-left">Liga</th>
                    <th scope="col">Ajuste no nível</th>
                    <th scope="col">Atletas com 2+ ligas</th>
                  </tr>
                </thead>
                <tbody>
                  {[...scopeLeagues]
                    .sort((a, b) => data.leagues[b].strength - data.leagues[a].strength)
                    .map((id) => (
                      <tr key={id}>
                        <td className="bb-left">{leagueName(id)}</td>
                        <td className="tabular">{data.leagues[id].strength ? signed(data.leagues[id].strength) : "base"}</td>
                        <td className="tabular">
                          {data.leagues[id].people}
                          {data.leagues[id].low ? " (incerto)" : ""}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </details>
          </>
        ) : null}
      </main>
    </div>
  );
}
