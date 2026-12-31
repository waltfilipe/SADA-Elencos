import { boardSupply, priorityOf, type BoardGoal, type Priority } from "./boardPriority";
import type { LeagueId } from "./leagues";
import type { PositionFamily } from "./types";

/** Linha de public/big-board/board.json (scripts/build_big_board.py). */
export type BoardPlayer = {
  id: string;
  lg: LeagueId;
  /** nome */
  n: string;
  /** clube atual */
  c: string;
  f: PositionFamily;
  /** posição e perfil */
  p?: string;
  pr?: string;
  /** ano de nascimento */
  b?: number;
  ft?: string;
  nt?: string;
  /** minutos em 2026 */
  m: number;
  /** função usada nos pesos (a família "extremos" se divide em meias e pontas) */
  ro: BoardRole;
  /** gols e assistências em 2026, na competição */
  g?: number;
  a?: number;
  /** percentil em cada medida da função (ordem de `BoardData.weights[ro]`), na liga e posição */
  ms: (number | null)[];
  /** sem mapa de ações: as medidas com `fallback` usam a equivalente do Wyscout */
  nm?: 1;
  /** constância: % de jogos acima do jogo mediano da posição na liga */
  co?: number;
  /** nível na régua da Série A (2 casas; `s` = 3 casas, para ordenar) */
  lv: number;
  s: number;
  /** % dos atletas da posição na Série A com nível menor */
  pa: number;
  ph?: string;
  /** valor em € (`ve` = estimativa SADA, sem Transfermarkt) */
  v?: number;
  ve?: 1;
  /** valor (€) que o rendimento justifica: só nível e posição (scripts/performance_value.py) */
  vr: number;
  /** até 23 anos: valor (€) do nível projetado para os 26 */
  vp?: number;
  /** fim de contrato (AAAA-MM-DD) e clube dono, em empréstimo */
  ct?: string;
  ln?: string;
  /** perfis que cobre (parcela de 35%+), somando 1 */
  cv?: Record<string, number>;
  /** bônus de hierarquia (carreira) e as competições de elite: [nome, jogos] */
  h?: number;
  hc?: [string, number][];
};

export type BoardScope = "serie-a" | "serie-b" | "serie-c";

export type BoardRole = "zagueiros" | "laterais" | "meio-campistas" | "meias" | "pontas" | "atacantes";

/** Pesos do atleta: os da função ou, onde há peso por perfil, a mistura dos perfis que ele cobre. */
export function playerWeights(data: BoardData, player: BoardPlayer): Record<string, number> {
  const base = data.weights[player.ro];
  const profiles = data.profile_weights[player.ro];
  if (!profiles || !player.cv) return base;
  const covers = Object.entries(player.cv);
  return Object.fromEntries(
    Object.keys(base).map((measure) => [measure, covers.reduce((sum, [profile, share]) => sum + share * profiles[profile][measure], 0)]),
  );
}

/** Medidas por grupo, do grupo mais pesado ao mais leve. */
export function measureGroups(data: BoardData, weights: Record<string, number>) {
  const groups = new Map<string, { measure: string; weight: number; index: number }[]>();
  Object.entries(weights).forEach(([measure, weight], index) => {
    const name = data.measures[measure].group;
    groups.set(name, [...(groups.get(name) ?? []), { measure, weight, index }]);
  });
  return [...groups]
    .map(([name, items]) => ({ name, items, weight: items.reduce((sum, item) => sum + item.weight, 0) }))
    .sort((a, b) => b.weight - a.weight);
}

export const ROLE_LABEL: Record<BoardRole, string> = {
  zagueiros: "Zagueiros",
  laterais: "Laterais",
  "meio-campistas": "Meio-campistas",
  meias: "Meias",
  pontas: "Pontas",
  atacantes: "Atacantes",
};

export type BoardData = {
  measures: Record<string, { group: string; label: string; fallback?: string }>;
  /** peso (%) de cada medida por função */
  weights: Record<BoardRole, Record<string, number>>;
  /** idem por perfil, nas funções em que o peso do gol muda com o perfil */
  profile_weights: Partial<Record<BoardRole, Record<string, Record<string, number>>>>;
  /** ln(valor) esperado por nível, idade e posição */
  value_model: { roles: BoardRole[]; coef: number[] };
  season: string;
  generated: string;
  min_minutes: number;
  scopes: Record<BoardScope, LeagueId[]>;
  leagues: Record<string, { strength: number; people: number; low: boolean; n: number }>;
  players: BoardPlayer[];
};

export type RankedPlayer = BoardPlayer & {
  key: string;
  priority: Priority;
  /** colocação só pelo nível */
  levelRank: number;
  /** colocação pela prioridade no board, na liga, e na posição (board / liga) */
  rank: number;
  leagueRank: number;
  famRank: number;
  famLeagueRank: number;
  /** nível − média dos titulares do clube na posição */
  gain: number | null;
  own: boolean;
};

export type BoardClub = { club: string; league: BoardScope };

export type SquadNeed = {
  family: PositionFamily;
  starters: BoardPlayer[];
  level: number | null;
  /** posição do clube na Série, pelo nível dos titulares */
  rank: number | null;
  clubs: number;
};

/** Titulares por posição num 4-2-3-1 (os de mais minutos no ano). */
export const STARTERS: Record<PositionFamily, number> = {
  zagueiros: 2,
  laterais: 2,
  "meio-campistas": 2,
  extremos: 3,
  atacantes: 1,
};

/** Clube com menos atletas que isto na Série = destino de quem saiu, não participante. */
const MIN_CLUB_PLAYERS = 8;

export function boardClubs(data: BoardData): BoardClub[] {
  const counts = new Map<string, number>();
  for (const player of data.players) {
    if (!(player.lg in data.scopes)) continue;
    const key = `${player.lg}|${player.c}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, count]) => count >= MIN_CLUB_PLAYERS)
    .map(([key]) => {
      const [league, club] = key.split("|");
      return { league: league as BoardScope, club };
    })
    .sort((a, b) => a.league.localeCompare(b.league) || a.club.localeCompare(b.club, "pt-BR"));
}

/** Homônimos de fora (Fortaleza e Nacional existem na Colômbia/Uruguai) não são do elenco. */
function playsFor(player: BoardPlayer, club: string): boolean {
  return player.c === club && player.lg.startsWith("serie-");
}

function startersOf(players: BoardPlayer[], club: string, family: PositionFamily): BoardPlayer[] {
  return players
    .filter((player) => playsFor(player, club) && player.f === family)
    .sort((a, b) => b.m - a.m)
    .slice(0, STARTERS[family]);
}

function mean(players: BoardPlayer[]): number | null {
  return players.length ? players.reduce((sum, player) => sum + player.s, 0) / players.length : null;
}

/** Nível dos titulares do clube por posição e colocação na própria Série. */
export function squadNeeds(data: BoardData, target: BoardClub, clubs: BoardClub[]): SquadNeed[] {
  const rivals = clubs.filter((item) => item.league === target.league);
  return (Object.keys(STARTERS) as PositionFamily[]).map((family) => {
    const starters = startersOf(data.players, target.club, family);
    const level = mean(starters);
    const levels = rivals
      .map((item) => mean(startersOf(data.players, item.club, family)))
      .filter((value): value is number => value != null);
    return {
      family,
      starters,
      level,
      rank: level == null ? null : levels.filter((value) => value > level).length + 1,
      clubs: levels.length,
    };
  });
}

/** Board da Série do clube, por prioridade, com as colocações fixas (filtros da tela não mudam os números). */
export function rankBoard(data: BoardData, target: BoardClub, needs: SquadNeed[], goal: BoardGoal, career: boolean) {
  const leagues = new Set<string>(data.scopes[target.league]);
  const levels = new Map(needs.map((need) => [need.family, need.level]));
  const seen = new Map<string, number>();
  const next = (key: string) => {
    const value = (seen.get(key) ?? 0) + 1;
    seen.set(key, value);
    return value;
  };
  // O arquivo já vem ordenado por nível (desempate: minutos).
  const pool = data.players.filter((player) => leagues.has(player.lg));
  const supply = boardSupply(pool, target.league);
  const players = pool
    .map((player, index) => ({ player, levelRank: index + 1, priority: priorityOf(data, supply, goal, career, player) }))
    .sort((a, b) => b.priority.total - a.priority.total)
    .map(({ player, levelRank, priority }, index): RankedPlayer => {
      const base = levels.get(player.f) ?? null;
      return {
        ...player,
        key: `${player.lg}|${player.id}`,
        priority,
        levelRank,
        rank: index + 1,
        leagueRank: next(player.lg),
        famRank: next(player.f),
        famLeagueRank: next(`${player.lg}|${player.f}`),
        gain: base == null ? null : player.s - base,
        own: playsFor(player, target.club),
      };
    });
  return { players, supply };
}
