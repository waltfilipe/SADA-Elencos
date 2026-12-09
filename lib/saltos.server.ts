import "server-only";

import fs from "fs";
import path from "path";
import { getPlayers } from "./data.server";
import { getLeague, isLeagueId, type LeagueId } from "./leagues";
import { clubRegion, normClub } from "./clubGeo.server";
import { SALTO_LEAGUES, type SaltoPlayer, type SaltoSeasonGroup } from "./saltos";
import type { PlayerSummary } from "./types";

const DATA_DIR = path.join(process.cwd(), "data", "cross-season");

/** Nível de divisão — só A/B/C têm temporadas arquivadas. */
const LEVEL: Record<string, number> = { "serie-c": 1, "serie-b": 2, "serie-a": 3 };
const ORIGIN_SEASONS = ["2022", "2023", "2024", "2025"];

/** Cortes largos na geração — a página filtra rating/minutos no client. */
const CANDIDATE_MIN_RATING = 6.8;
const CANDIDATE_MIN_MINUTES = 400;

const IGNORED_TM_CLUBS = new Set([
  "fim de carreira",
  "sem clube",
  "sem contrato",
  "aposentado",
  "clube desconhecido",
  "pausa",
  "carreira encerrada",
]);
type PeopleRecord = {
  tm_club?: string | null;
  tm_id?: string | null;
  clubs?: string[];
  athlete_id?: string | null;
  rows?: { league: string; season: string; club?: string }[];
};

/** Perfil TM cacheado: data de chegada ao clube atual e clube anterior. */
type TmProfile = { joined?: string | null; move?: { from_club?: string | null; date?: string | null } | null };

let tmProfileCache: Record<string, TmProfile> | null = null;

function tmProfiles(): Record<string, TmProfile> {
  if (!tmProfileCache) {
    try {
      tmProfileCache = JSON.parse(
        fs.readFileSync(path.join(DATA_DIR, "tm-profile-cache.json"), "utf-8"),
      ) as Record<string, TmProfile>;
    } catch {
      tmProfileCache = {};
    }
  }
  return tmProfileCache;
}

let peopleByAthlete: Map<string, PeopleRecord> | null = null;

function personOf(player: PlayerSummary): PeopleRecord | null {
  if (player.person_key) {
    const hit = peopleIndex()[player.person_key];
    if (hit) return hit;
  }
  if (!player.athlete_id) return null;
  if (!peopleByAthlete) {
    peopleByAthlete = new Map();
    for (const record of Object.values(peopleIndex())) {
      if (record.athlete_id) peopleByAthlete.set(record.athlete_id, record);
    }
  }
  return peopleByAthlete.get(player.athlete_id) ?? null;
}

let peopleCache: Record<string, PeopleRecord> | null = null;

function peopleIndex(): Record<string, PeopleRecord> {
  if (!peopleCache) {
    peopleCache = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, "people.json"), "utf-8"),
    ) as Record<string, PeopleRecord>;
  }
  return peopleCache;
}

function normName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

type TmCacheEntry = { id?: string | null; club?: string | null };
let tmCacheByNameClub: Map<string, TmCacheEntry> | null = null;

/**
 * Cache TM (chave "nome::clube") → perfil. A busca exige NOME E CLUBE de
 * origem: o índice só por nome casava homônimos ("Rômulo" do Brasil de
 * Pelotas virava o Rômulo do RB Leipzig; vários "Wesley" num mesmo destino).
 */
function tmCacheEntry(name: string, club: string): TmCacheEntry | null {
  if (!tmCacheByNameClub) {
    tmCacheByNameClub = new Map();
    try {
      const cache = JSON.parse(
        fs.readFileSync(path.join(process.cwd(), "data", "transfermarkt-cache.json"), "utf-8"),
      ) as Record<string, TmCacheEntry>;
      for (const [key, entry] of Object.entries(cache)) {
        const [rawName, rawClub] = key.split("::");
        if (!rawName || !rawClub || !entry) continue;
        tmCacheByNameClub.set(`${normName(rawName)}::${normClub(rawClub)}`, entry);
      }
    } catch {
      /* cache ausente */
    }
  }
  return tmCacheByNameClub.get(`${normName(name)}::${normClub(club)}`) ?? null;
}

function sameClub(a: string, b: string): boolean {
  const x = normClub(a);
  const y = normClub(b);
  return x === y || (x.length >= 4 && y.includes(x)) || (y.length >= 4 && x.includes(y));
}

type ExteriorCheck =
  | { ok: false }
  | { ok: true; club: string; joined: string | null; verified: boolean; note: string | null };

/**
 * Confere o destino no exterior com o perfil TM cacheado. O TM dá o clube
 * ATUAL — só é o destino do salto se a chegada foi até o fim da temporada
 * seguinte. Chegou depois: o clube anterior (move.from_club) é o destino se
 * for estrangeiro; se for brasileiro, ele ficou no Brasil e não houve salto.
 */
function checkExterior(
  player: PlayerSummary,
  season: string,
  tmClub: string,
  tmId: string | null,
): ExteriorCheck {
  const nextEnd = `${Number(season) + 1}-12-31`;
  const profile = tmId ? tmProfiles()[tmId] : undefined;
  const joined = profile?.joined ?? null;
  const fromClub = profile?.move?.from_club ?? null;
  // Continua no clube de origem (ex.: emprestado por um "dono" de direitos): não houve salto.
  if (sameClub(tmClub, player.club)) return { ok: false };
  if (!joined) return { ok: true, club: tmClub, joined: null, verified: false, note: null };
  if (joined <= nextEnd) {
    // Saiu por outro clube brasileiro (dono do empréstimo ou passagem curta):
    // o salto vale, mas a origem no TM não é o clube da temporada.
    if (fromClub && !sameClub(fromClub, player.club) && clubRegion(fromClub) === "brasil") {
      return { ok: true, club: tmClub, joined, verified: false, note: `saiu pelo ${fromClub}` };
    }
    // Chegou ao clube atual vindo de OUTRO clube estrangeiro: o salto foi
    // para o clube anterior (ex.: Santos → Tottenham → empréstimo ao Porto).
    if (
      fromClub &&
      !sameClub(fromClub, player.club) &&
      clubRegion(fromClub) !== "brasil" &&
      clubRegion(tmClub) !== "brasil"
    ) {
      return { ok: true, club: fromClub, joined: null, verified: true, note: `hoje no ${tmClub}` };
    }
    return { ok: true, club: tmClub, joined, verified: true, note: null };
  }
  if (fromClub && !sameClub(fromClub, player.club)) {
    if (clubRegion(fromClub) === "brasil") return { ok: false };
    return {
      ok: true,
      club: fromClub,
      joined: null,
      verified: false,
      note: `hoje no ${tmClub}`,
    };
  }
  if (fromClub && sameClub(fromClub, player.club)) {
    // Saiu do clube de origem, mas só anos depois — não é o salto daquela temporada.
    return { ok: false };
  }
  return { ok: true, club: tmClub, joined, verified: false, note: `chegou em ${joined.slice(0, 7)}` };
}

const NATIONAL_LEAGUES = new Set(["serie-a", "serie-b", "serie-c", "serie-d"]);

/** Voltou a jogar no Brasil depois da temporada seguinte: o clube atual no exterior não é o salto daquele ano. */
function playedInBrazilAfter(person: PeopleRecord | null, season: string): boolean {
  const limit = Number(season) + 1;
  return Boolean(
    person?.rows?.some((row) => NATIONAL_LEAGUES.has(row.league) && Number(row.season) > limit),
  );
}

function identityKeys(player: PlayerSummary): string[] {
  return [player.athlete_id, player.person_key].filter((key): key is string => Boolean(key));
}

/** athlete_id/person_key → melhor linha (mais minutos) da liga na temporada. */
function seasonIndex(league: LeagueId, season: string): Map<string, PlayerSummary> {
  const index = new Map<string, PlayerSummary>();
  let players: PlayerSummary[];
  try {
    players = getPlayers(league, season);
  } catch {
    return index;
  }
  for (const player of players) {
    for (const key of identityKeys(player)) {
      const current = index.get(key);
      if (!current || (player.minutes ?? 0) > (current.minutes ?? 0)) index.set(key, player);
    }
  }
  return index;
}

function nextSeasonIndexes(season: string): Map<LeagueId, Map<string, PlayerSummary>> {
  const next = String(Number(season) + 1);
  const map = new Map<LeagueId, Map<string, PlayerSummary>>();
  for (const league of SALTO_LEAGUES) {
    map.set(league, seasonIndex(league, next));
  }
  return map;
}

const saltosCache = new Map<string, SaltoSeasonGroup[]>();

/**
 * Atletas com boa temporada na liga/ano de origem que no ano seguinte subiram
 * de divisão (A–C) ou deixaram as séries nacionais com clube provável no
 * exterior (tm_club fora do conjunto de clubes brasileiros conhecidos).
 */
export function getSaltos(league: LeagueId): SaltoSeasonGroup[] {
  if (!(league in LEVEL)) return [];
  const cached = saltosCache.get(league);
  if (cached) return cached;

  const fromLevel = LEVEL[league];
  const groups: SaltoSeasonGroup[] = [];

  for (const season of ORIGIN_SEASONS) {
    let players: PlayerSummary[];
    try {
      players = getPlayers(league, season);
    } catch {
      continue;
    }
    const nextIndexes = nextSeasonIndexes(season);
    const leagueName = getLeague(league)?.name ?? league;
    const out: SaltoPlayer[] = [];

    // Melhor linha por identidade (transferência na mesma janela duplica a pessoa).
    const best = new Map<string, PlayerSummary>();
    for (const player of players) {
      if ((player.rating ?? 0) < CANDIDATE_MIN_RATING || (player.minutes ?? 0) < CANDIDATE_MIN_MINUTES)
        continue;
      const key = identityKeys(player)[0] ?? player.player_id;
      const current = best.get(key);
      if (!current || (player.minutes ?? 0) > (current.minutes ?? 0)) best.set(key, player);
    }

    for (const player of best.values()) {
      const keys = identityKeys(player);
      let destination: SaltoPlayer["to"] | null = null;

      for (const [targetLeague, index] of nextIndexes) {
        if (!isLeagueId(targetLeague) || (LEVEL[targetLeague] ?? 0) <= fromLevel) continue;
        const hit = keys.map((key) => index.get(key)).find(Boolean);
        if (hit) {
          const a = normClub(player.club);
          const b = normClub(hit.club);
          const sameClub =
            a === b || (a.length >= 4 && b.includes(a)) || (b.length >= 4 && a.includes(b));
          // Subiu junto com o clube (mesmo time promovido) e ficou no banco:
          // ignora este hit — pode ainda haver venda real para divisão acima.
          if (sameClub && (hit.minutes_pct ?? 0) < 50) continue;
          destination = {
            kind: "league",
            league: targetLeague,
            leagueName: getLeague(targetLeague)?.name ?? targetLeague,
            club: hit.club,
          };
          break;
        }
      }

      if (!destination) {
        const inAnyNext = [...nextIndexes.values()].some((index) =>
          keys.some((key) => index.has(key)),
        );
        if (!inAnyNext) {
          // Clube atual no TM: âncora da pessoa, bloco TM da própria linha ou
          // qualquer match registrado no cache — nessa ordem de confiança.
          const person = personOf(player);
          const cached = tmCacheEntry(player.name, player.club);
          const tmClub = person?.tm_club ?? player.transfermarkt?.club ?? cached?.club ?? null;
          const tmId = person?.tm_id ?? player.transfermarkt?.id ?? cached?.id ?? null;
          if (tmClub && !IGNORED_TM_CLUBS.has(tmClub.toLowerCase())) {
            const check = checkExterior(player, season, tmClub, tmId);
            // Clube atual sem confirmação de data: se o atleta voltou a jogar
            // no Brasil depois da temporada seguinte, esse clube é de outra
            // saída — não do salto daquele ano.
            const trusted =
              check.ok && (check.verified || check.club !== tmClub || !playedInBrazilAfter(person, season));
            if (check.ok && trusted) {
              // Estrangeiro não-UE vence primeiro (ver clubRegion); sem isso
              // "Sporting Cristal" cairia no prefixo de "sporting" da lista EU.
              const r = clubRegion(check.club);
              const region = r === "europa" ? "europa" : r === "brasil" ? null : "outras";
              // Série A não tem divisão acima: salto só conta se foi para a Europa.
              if (region && (league !== "serie-a" || region === "europa")) {
                destination = {
                  kind: "exterior",
                  club: check.club,
                  region,
                  verified: check.verified,
                  joined: check.joined,
                  note: check.note,
                };
              }
            }
          }
        }
      }

      if (!destination) continue;
      out.push({
        playerId: player.player_id,
        athleteId: player.athlete_id ?? null,
        name: player.name,
        club: player.club,
        position: player.position,
        positionFamily: player.position_family ?? null,
        rating: player.rating,
        minutes: player.minutes,
        birthYear: player.birth_year,
        photo: player.transfermarkt?.photo ?? null,
        to: destination,
      });
    }

    out.sort((a, b) => b.minutes - a.minutes || b.rating - a.rating);
    groups.push({ season, players: out });
  }

  groups.sort((a, b) => Number(b.season) - Number(a.season));
  saltosCache.set(league, groups);
  return groups;
}
