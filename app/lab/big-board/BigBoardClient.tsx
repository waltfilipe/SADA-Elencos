"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { ClubLogo } from "@/components/ClubLogo";
import { PlayerPhoto } from "@/components/PlayerPhoto";
import { ScoutTopbar } from "@/components/ScoutTopbar";
import {
  boardClubs,
  measureGroups,
  playerWeights,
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
import { coversOf, GOALS, GOOD_LEVEL, PRICE_FLOOR, PROFILE_LABEL, type BoardGoal, type Supply } from "@/lib/boardPriority";
import { getLeague, siteOfLeague } from "@/lib/leagues";
import { appPath, SCOUT_APP_URL, scoutPath } from "@/lib/paths";
import { POSITION_FAMILIES } from "@/lib/positions";
import { playerInitials } from "@/lib/scoutTheme";
import { LATAM_ORIGIN } from "@/lib/sites";
import type { PositionFamily } from "@/lib/types";

type View = "geral" | "liga" | "posicao" | "raridade";

const VIEWS: { key: View; label: string }[] = [
  { key: "geral", label: "Big Board" },
  { key: "liga", label: "Por liga" },
  { key: "posicao", label: "Por posição" },
  { key: "raridade", label: "Raridade" },
];
const SCOPE_LABEL: Record<BoardScope, string> = { "serie-a": "Série A", "serie-b": "Série B", "serie-c": "Série C" };
const PAGE = 50;
const TOP = 10;
const VALUE_CAPS = [250_000, 500_000, 1_000_000, 2_000_000, 5_000_000, 10_000_000];
const AGE_CAPS = [21, 23, 25, 28, 30, 33];
const STORAGE_KEY = "sada-big-board-clube";

const dec = (value: number, digits = 2) =>
  value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const signed = (value: number) => `${value >= 0.005 ? "+" : value <= -0.005 ? "−" : ""}${dec(Math.abs(value))}`;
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

/**
 * Destaques leves no atleta: contrato curto e pouca minutagem para o valor. Nunca mudam a
 * ordem do board.
 */
type FlagKey = "contrato" | "minutos";
const FLAG_META: Record<FlagKey, { label: string; icon: string; tip: string }> = {
  contrato: { label: "Contrato ≤ 1 ano", icon: "fa-hourglass-half", tip: "Contrato termina em até 12 meses" },
  minutos: {
    label: "Pouco minuto para o valor",
    icon: "fa-stopwatch",
    tip: "Valor entre os 25% mais altos da liga e minutagem entre os 25% mais baixos",
  },
};
type MinuteRef = Map<string, { value: number; minutes: number }>;

function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return Number.NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  return sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (pos - lo);
}

/** Por liga: P75 do valor e P25 dos minutos entre os atletas do board. */
function minuteReference(players: RankedPlayer[]): MinuteRef {
  const byLeague = new Map<string, RankedPlayer[]>();
  for (const player of players) byLeague.set(player.lg, [...(byLeague.get(player.lg) ?? []), player]);
  return new Map(
    [...byLeague].map(([lg, list]) => [
      lg,
      {
        value: quantile(list.flatMap((p) => (p.v != null ? [p.v] : [])), 0.75),
        minutes: quantile(list.map((p) => p.m), 0.25),
      },
    ]),
  );
}

function flagsOf(player: RankedPlayer, ref: MinuteRef): FlagKey[] {
  const out: FlagKey[] = [];
  const months = contractMonths(player.ct);
  if (months != null && months >= 0 && months <= 12) out.push("contrato");
  const league = ref.get(player.lg);
  if (league && player.v != null && player.v >= league.value && player.m <= league.minutes) out.push("minutos");
  return out;
}

function Flags({ flags, compact = false }: { flags: FlagKey[]; compact?: boolean }) {
  if (!flags.length) return null;
  return (
    <span className={`bb-flags${compact ? " is-compact" : ""}`}>
      {flags.map((key) => (
        <span key={key} className={`bb-flag is-${key}`} title={FLAG_META[key].tip}>
          <i className={`fa-solid ${FLAG_META[key].icon}`} aria-hidden="true" />
          {compact ? <span className="sr-only">{FLAG_META[key].label}</span> : FLAG_META[key].label}
        </span>
      ))}
    </span>
  );
}

const PERFORMANCE_GAP = 1.5; // diferença de 1,5× para cima ou para baixo já ganha marca
const POTENTIAL_AGE = 23; // até aqui o preço também é comparado com o potencial (`vp`)

const PERFORMANCE_LABEL = {
  over: "Overperforming",
  "under-potential": "Under Potential Value",
  even: "No valor",
  potential: "Potential Value",
  "over-potential": "Over Potential Value",
  under: "Underperforming",
};
type PerformanceKey = keyof typeof PERFORMANCE_LABEL;

/** Valor do Transfermarkt contra o rendimento (`vr`) e, nos jovens, contra o potencial (`vp`), em euros. */
function performanceOf({ v, ve, vr, vp }: RankedPlayer): PerformanceKey | null {
  if (!v || ve) return null;
  if (vr >= PERFORMANCE_GAP * v) return "over";
  if (vp && vp >= PERFORMANCE_GAP * v) return "under-potential";
  if (vr * PERFORMANCE_GAP > v) return "even";
  if (!vp) return "under";
  return vp * PERFORMANCE_GAP > v ? "potential" : "over-potential";
}

function Performance({ player }: { player: RankedPlayer }) {
  const result = performanceOf(player);
  if (!result || !player.v) return <span title="Sem valor no Transfermarkt para comparar">—</span>;
  const future = player.vp ? `. Potencial aos 26 anos, pela evolução média da idade: ${euro(player.vp)}` : "";
  return (
    <span
      className={`bb-perf is-${result}`}
      title={`Vale ${euro(player.v)} e rende como um atleta de ${euro(player.vr)} da posição${future}`}
    >
      {PERFORMANCE_LABEL[result]}
    </span>
  );
}

const profileNames = (player: RankedPlayer) =>
  coversOf(player).map(([profile]) => PROFILE_LABEL[profile] ?? profile).join(" + ") || player.pr;

/** Foto do SofaScore vem como `/photos/…`, que só existe no site da liga. */
const photoUrl = (player: RankedPlayer) =>
  player.ph?.startsWith("/") ? `${siteOfLeague(player.lg) === "latam" ? LATAM_ORIGIN : SCOUT_APP_URL}${player.ph}` : player.ph;

const profileUrl = (player: RankedPlayer) => scoutPath(`/${player.lg}/posicao/${player.f}?atleta=${player.id}`);

function Identity({ player, flags, compactFlags = false }: { player: RankedPlayer; flags?: FlagKey[]; compactFlags?: boolean }) {
  return (
    <a className="bb-player" href={profileUrl(player)} target="_blank" rel="noopener noreferrer" title="Abrir a ficha no SADA Scout">
      <span className="bb-photo">
        <PlayerPhoto src={photoUrl(player)} alt="" loading="lazy" fallback={<span>{playerInitials(player.n)}</span>} />
      </span>
      <span className="bb-player-copy">
        <strong>{player.n}</strong>
        <span className="bb-club">
          <ClubLogo club={player.c} size={14} site={siteOfLeague(player.lg)} />
          <span>{player.c}</span>
        </span>
        {flags ? <Flags flags={flags} compact={compactFlags} /> : null}
      </span>
    </a>
  );
}

/** O que forma a prioridade e o nível: percentil do atleta em cada medida e o peso dela. */
function Breakdown({ player, data }: { player: RankedPlayer; data: BoardData }) {
  const { priority } = player;
  const parts: [string, string, string][] = [
    ["Nível", dec(player.s), `${player.levelRank}º só pelo nível`],
    ["Raridade", signed(priority.rarity), `${priority.similar} do mesmo perfil no nível dele`],
    ["Idade", signed(priority.age), player.b ? `${Number(data.season) - player.b} anos` : "sem idade"],
    [
      "Custo",
      signed(priority.cost),
      player.v && !player.ve && priority.expected ? `esperado ${euro(priority.expected)}, contando a idade` : "sem valor de mercado",
    ],
    ["Hierarquia", signed(priority.career), player.hc?.map(([name, games]) => `${name} (${games})`).join(", ") || "sem liga de elite na carreira"],
  ];
  return (
    <div className="bb-why">
      <dl className="bb-parts">
        {parts.map(([label, value, note]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="tabular">{value}</dd>
            <dd>{note}</dd>
          </div>
        ))}
        <div className="is-total">
          <dt>Prioridade</dt>
          <dd className="tabular">{dec(priority.total)}</dd>
          <dd>{player.rank}º geral</dd>
        </div>
      </dl>
      <p>
        O que forma o nível:{" "}
        {data.season}, contra {ROLE_LABEL[player.ro].toLowerCase()} da mesma liga: percentil em cada medida
        (por 90 min, fora percentuais, velocidade e constância) e quanto ela pesa. O nível ainda soma as temporadas
        anteriores e a força da liga.
        {player.nm ? " Sem mapa de ações deste atleta: parte das medidas usa a equivalente do Wyscout." : ""}
      </p>
      <div className="bb-why-groups">
        {measureGroups(data, playerWeights(data, player)).map((group) => (
          <section key={group.name}>
            <h4>
              {group.name} <span className="tabular">{Math.round(group.weight)}%</span>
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
                    <span className="bb-why-weight tabular">{dec(weight, 1)}%</span>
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
  flagsFor,
}: {
  title: string;
  logo?: string;
  note: string;
  players: RankedPlayer[];
  rankOf: (player: RankedPlayer) => number;
  onOpen: () => void;
  flagsFor: (player: RankedPlayer) => FlagKey[];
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
              <Identity player={player} flags={flagsFor(player)} compactFlags />
              <span className="bb-top-side">
                <strong className="tabular" title="Prioridade">{dec(player.priority.total)}</strong>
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

/** Quantos atletas bons existem em cada perfil e quanto se perde ao trocar o melhor pelo 15º. */
function RarityTable({ supply, family, onOpen }: { supply: Supply; family: PositionFamily | ""; onOpen: (family: PositionFamily, profile: string) => void }) {
  const roles = Object.keys(ROLE_LABEL) as BoardRole[];
  const rows = supply.list
    .filter((item) => !family || item.players[0].f === family)
    .sort((a, b) => roles.indexOf(a.role) - roles.indexOf(b.role) || a.good - b.good);
  return (
    <>
      <p className="bb-note">
        Nível bom = {dec(GOOD_LEVEL)} ou mais. Queda = distância do melhor até o 15º do perfil: quanto maior, mais difícil repor.
        Quem cobre dois perfis (35%+ em cada) conta nos dois.
      </p>
      <div className="bb-table-wrap">
        <table className="bb-table">
          <thead>
            <tr>
              <th scope="col" className="bb-left">Perfil</th>
              <th scope="col">Atletas</th>
              <th scope="col">Nível bom</th>
              <th scope="col">Melhor</th>
              <th scope="col">Queda até o 15º</th>
              <th scope="col" className="bb-left">Cinco melhores pelo nível</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item) => (
              <tr key={`${item.role}|${item.profile}`}>
                <td className="bb-left">
                  <button type="button" className="bb-link" onClick={() => onOpen(item.players[0].f, PROFILE_LABEL[item.profile])}>
                    {PROFILE_LABEL[item.profile]}
                  </button>
                  <span className="bb-sub">{ROLE_LABEL[item.role]}</span>
                </td>
                <td className="tabular">{item.players.length}</td>
                <td className="tabular bb-level">{item.good}</td>
                <td className="tabular">{dec(item.players[0].s)}</td>
                <td className="tabular">{dec(item.drop)}</td>
                <td className="bb-left bb-names">
                  {item.players.slice(0, 5).map((player) => `${player.n} ${dec(player.s)}`).join(" · ")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Peso de cada medida na função, por perfil onde ele muda. */
function WeightsTable({ data }: { data: BoardData }) {
  const [role, setRole] = useState<BoardRole>("atacantes");
  const profiles = data.profile_weights[role];
  const columns = profiles
    ? Object.entries(profiles).map(([key, weights]) => ({ label: PROFILE_LABEL[key], weights }))
    : [{ label: "Todos os perfis", weights: data.weights[role] }];
  const measures = Object.keys(data.weights[role]).sort((a, b) => data.weights[role][b] - data.weights[role][a]);
  return (
    <>
      <label className="bb-weights-role">
        Peso de cada medida em{" "}
        <select value={role} onChange={(event) => setRole(event.target.value as BoardRole)}>
          {(Object.keys(ROLE_LABEL) as BoardRole[]).map((key) => (
            <option key={key} value={key}>{ROLE_LABEL[key]}</option>
          ))}
        </select>
      </label>
      <div className="bb-table-wrap">
        <table className="bb-strength">
          <thead>
            <tr>
              <th scope="col" className="bb-left">Medida</th>
              {columns.map((column) => <th key={column.label} scope="col">{column.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {measures.map((measure) => {
              const info = data.measures[measure];
              return (
                <tr key={measure}>
                  <td className="bb-left">
                    {info.label}
                    <span className="bb-sub">
                      {info.group}
                      {info.fallback ? ` · sem mapa: ${info.fallback.toLowerCase()}` : ""}
                    </span>
                  </td>
                  {columns.map((column) => <td key={column.label} className="tabular">{dec(column.weights[measure], 1)}%</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function BigBoardClient() {
  const [data, setData] = useState<BoardData | null>(null);
  const [failed, setFailed] = useState(false);
  const [target, setTarget] = useState<BoardClub | null>(null);
  const [view, setView] = useState<View>("geral");
  const [goal, setGoal] = useState<BoardGoal>("equilibrio");
  const [career, setCareer] = useState(true);
  const [family, setFamily] = useState<PositionFamily | "">("");
  const [league, setLeague] = useState("");
  const [profile, setProfile] = useState("");
  const [query, setQuery] = useState("");
  const [maxAge, setMaxAge] = useState(0);
  const [maxValue, setMaxValue] = useState(0);
  const [nationality, setNationality] = useState<"" | "br" | "ext">("");
  const [ending, setEnding] = useState(false);
  const [upgrade, setUpgrade] = useState(false);
  const [performance, setPerformance] = useState<PerformanceKey | "">("");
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
        const wantedGoal = params.get("objetivo");
        if (wantedGoal && wantedGoal in GOALS) setGoal(wantedGoal as BoardGoal);
        if (params.get("hierarquia") === "0") setCareer(false);
        setData(payload);
      })
      .catch(() => setFailed(true));
  }, []);

  const clubs = useMemo(() => (data ? boardClubs(data) : []), [data]);
  const needs = useMemo(() => (data && target ? squadNeeds(data, target, clubs) : []), [data, target, clubs]);
  const ranked = useMemo(
    () => (data && target ? rankBoard(data, target, needs, goal, career) : null),
    [data, target, needs, goal, career],
  );
  const board = useMemo(() => ranked?.players ?? [], [ranked]);
  const minuteRef = useMemo(() => minuteReference(board), [board]);
  const flagsFor = (player: RankedPlayer) => flagsOf(player, minuteRef);
  const scopeLeagues = useMemo(() => (data && target ? data.scopes[target.league] : []), [data, target]);
  const activeLeague = (scopeLeagues as string[]).includes(league) ? league : "";

  useEffect(() => {
    if (!target) return;
    const params = new URLSearchParams({ time: `${target.league}|${target.club}` });
    if (view !== "geral") params.set("ver", view);
    if (family) params.set("pos", family);
    if (activeLeague) params.set("liga", activeLeague);
    if (goal !== "equilibrio") params.set("objetivo", goal);
    if (!career) params.set("hierarquia", "0");
    window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
    try {
      window.localStorage.setItem(STORAGE_KEY, `${target.league}|${target.club}`);
    } catch {
      // sem armazenamento: só não lembra o clube
    }
  }, [target, view, family, activeLeague, goal, career]);

  useEffect(() => setLimit(PAGE), [target, view, goal, career, family, league, profile, query, maxAge, maxValue, nationality, ending, upgrade, performance, showOwn]);

  const profiles = useMemo(
    () => (family
      ? [...new Set(board.filter((p) => p.f === family).flatMap((p) => coversOf(p).map(([key]) => PROFILE_LABEL[key])))].sort()
      : []),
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
      if (activeProfile && view !== "posicao" && !coversOf(player).some(([key]) => PROFILE_LABEL[key] === activeProfile)) return false;
      if (maxAge && (!player.b || year - player.b > maxAge)) return false;
      if (maxValue && (player.v == null || player.v > maxValue)) return false;
      if (nationality && (player.nt === "Brazil") !== (nationality === "br")) return false;
      if (ending) {
        const months = contractMonths(player.ct);
        if (months == null || months > 12) return false;
      }
      if (upgrade && (player.gain == null || player.gain <= 0)) return false;
      if (performance && performanceOf(player) !== performance) return false;
      if (text && !fold(`${player.n} ${player.c}`).includes(text)) return false;
      return true;
    });
  }, [board, data, view, family, activeLeague, activeProfile, query, maxAge, maxValue, nationality, ending, upgrade, performance, showOwn]);

  const openTable = (next: { family?: PositionFamily; league?: string; profile?: string }) => {
    if (next.profile) setProfile(next.profile);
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

            {view !== "raridade" ? (
            <div className="bb-goal">
              <span className="bb-goal-options" role="group" aria-label="Objetivo do clube">
                {(Object.keys(GOALS) as BoardGoal[]).map((key) => (
                  <button key={key} type="button" aria-pressed={goal === key} onClick={() => setGoal(key)}>
                    {GOALS[key].label}
                  </button>
                ))}
              </span>
              <label title="Bônus pequeno (até +0,05) para quem jogou em ligas e torneios de elite">
                <input type="checkbox" checked={career} onChange={(event) => setCareer(event.target.checked)} />
                Contar hierarquia
              </label>
              <span className="bb-goal-note">{GOALS[goal].label}: {GOALS[goal].note}.</span>
            </div>
            ) : null}

            {view === "raridade" && ranked ? (
              <RarityTable
                supply={ranked.supply}
                family={family}
                onOpen={(nextFamily, nextProfile) => openTable({ family: nextFamily, profile: nextProfile })}
              />
            ) : null}

            {view !== "raridade" ? (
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
                aria-label="Rendimento × valor"
                value={performance}
                onChange={(event) => setPerformance(event.target.value as PerformanceKey | "")}
              >
                <option value="">Rendimento × valor</option>
                {(Object.keys(PERFORMANCE_LABEL) as PerformanceKey[]).map((key) => (
                  <option key={key} value={key}>{PERFORMANCE_LABEL[key]}</option>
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
            ) : null}

            {view === "geral" ? (
              <>
                <p className="bb-flags-legend" aria-label="Destaques">
                  {(Object.keys(FLAG_META) as FlagKey[]).map((key) => (
                    <span key={key} className={`bb-flag is-${key}`} title={FLAG_META[key].tip}>
                      <i className={`fa-solid ${FLAG_META[key].icon}`} aria-hidden="true" />
                      {FLAG_META[key].label}
                    </span>
                  ))}
                  <span className="bb-flags-note">destaques, não mudam a ordem</span>
                </p>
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
                        <th scope="col" title="Nível + raridade + idade + custo + hierarquia">Prioridade</th>
                        <th scope="col" title="Quanto ele joga hoje: índice da posição ajustado pela força da liga">Nível</th>
                        <th scope="col" title={`Nível − média dos titulares do ${target.club} na posição`}>vs titulares</th>
                        <th scope="col">Valor</th>
                        <th scope="col" title="O que ele rende contra o que ele vale, sem contar a idade">
                          Rendimento × valor
                        </th>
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
                            <Identity player={player} flags={flagsFor(player)} />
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
                            <span className="bb-sub">{profileNames(player)}</span>
                          </td>
                          <td className="tabular">{player.b ? year - player.b : "—"}</td>
                          <td className="tabular">{player.g ?? "—"}</td>
                          <td className="tabular">{player.a ?? "—"}</td>
                          <td className="tabular bb-level">
                            <button
                              type="button"
                              aria-expanded={open === player.key}
                              aria-label={`Prioridade ${dec(player.priority.total)}: ver como foi formada`}
                              title="Clique para ver o que forma a prioridade e o nível"
                              onClick={() => setOpen(open === player.key ? null : player.key)}
                            >
                              {dec(player.priority.total)}
                              <i className={`fa-solid fa-chevron-${open === player.key ? "up" : "down"}`} aria-hidden="true" />
                            </button>
                          </td>
                          <td className="tabular" title={`Acima de ${player.pa}% da posição na Série A`}>
                            {dec(player.lv)}
                            <span className="bb-sub">{player.levelRank}º</span>
                          </td>
                          <td className={`tabular${player.gain == null ? "" : player.gain > 0 ? " bb-up" : " bb-down"}`}>
                            {player.gain == null ? "—" : signed(player.gain)}
                          </td>
                          <td className="tabular" title={player.ve ? "Estimativa do modelo SADA (sem valor no Transfermarkt)" : undefined}>
                            {player.v == null ? "—" : `${euro(player.v)}${player.ve ? "*" : ""}`}
                          </td>
                          <td className="tabular"><Performance player={player} /></td>
                          <td className={`tabular${flagsFor(player).includes("contrato") ? " bb-ending" : ""}`}>
                            {contractLabel(player.ct)}
                            {player.ln ? <span className="bb-sub">emprestado</span> : null}
                          </td>
                        </tr>
                        {open === player.key ? (
                          <tr className="bb-why-row">
                            <td colSpan={15}>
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
                    flagsFor={flagsFor}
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
                    flagsFor={flagsFor}
                  />
                ))}
              </div>
            ) : null}

            <details className="bb-method">
              <summary>Como a prioridade é calculada</summary>
              <p>
                Prioridade = nível + raridade + idade + custo + hierarquia, tudo na escala do nível. Raridade: quanto ele está
                acima de quem o substituiria (15º do mesmo perfil, com peso dois, e 30º da posição). Idade: mudança média de
                rendimento nos próximos anos e, conforme o objetivo, no valor de revenda. Custo: valor de mercado contra o
                esperado para nível, idade e posição; para este clube, diferenças abaixo de {euro(PRICE_FLOOR[target.league])} não
                contam. Hierarquia: bônus de até 0,05 pelo nível das competições da carreira, com os últimos anos pesando mais.
                Os pesos são escolha da comissão; no teste, a carreira não melhorou a previsão do ano seguinte.
              </p>
              <p>
                Rendimento × valor: o rendimento vira um preço, o de quem ocupa, entre os valores da posição, a mesma colocação
                que ele ocupa em nível, sem contar idade ou contrato. Overperforming: rende 1,5× ou mais o valor de mercado.
                Underperforming: vale 1,5× ou mais o que rende. Até {POTENTIAL_AGE} anos o preço também é comparado com o potencial,
                que é o nível projetado para os 26 anos pela evolução média da idade. Under Potential Value: o potencial vale 1,5×
                ou mais o preço. Potential Value: o preço combina com o potencial. Over Potential Value: o preço passa de 1,5× o
                potencial, ou seja, ele precisa evoluir mais que a média. Não muda a ordem.
              </p>
              <p>
                Nível é quanto ele joga hoje. Cada posição tem sua conta, com medidas por 90 minutos do Wyscout, do SofaScore e
                do mapa de ações, mais GPS e constância, contra a mesma posição na liga e no ano. Depois entram a força da liga e
                as temporadas de 2024 a {data.season} (cada ano para trás vale metade, e metade de novo se foi em outra
                posição), com uma puxada para a média quando há poucos minutos. 6,70 é o atleta médio da Série A na posição. Só
                entram atletas com {data.min_minutes}+ minutos em {data.season}; goleiros ficam fora.
              </p>
              <p>
                Constância é a % de jogos (45+ min) em que o atleta rende acima do jogo mediano da posição na liga. xKP, xPV,
                xP, conduções e constância vêm do mapa de ações: em {data.season}, Séries A e B, Argentina, Chile, Colômbia e
                Equador. Sem ele, entra a medida equivalente do Wyscout; o que falta sai da conta e o resto ocupa o peso.
              </p>
              <p>
                Os pesos do nível são a média entre os escolhidos pela comissão e os aprendidos com o valor de mercado (nos meias,
                só os da comissão). Em atacantes, meias e pontas, o peso do gol muda com o perfil.
              </p>
              <WeightsTable data={data} />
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
