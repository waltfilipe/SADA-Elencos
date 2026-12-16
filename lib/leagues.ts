import { ESTADUAIS_LEAGUE_IDS, ESTADUAIS_LEVELS, type EstadualLeagueId } from "./estaduaisHub";
import { appPath } from "./paths";
import { LATAM_ORIGIN, type SiteId } from "./sites";

/** Ligas do site América Latina (dados servidos pelo sada-latinoamerica). */
export const LATAM_LEAGUE_IDS = [
  "arg-primera",
  "arg-nacional",
  "uru-primera",
  "uru-segunda",
  "chi-primera",
  "chi-ascenso",
  "col-primera",
  "col-segunda",
  "ecu-primera",
  "ecu-segunda",
  "per-primera",
  "ven-primera",
  "par-primera",
  "par-segunda",
  "bol-primera",
] as const;

export type LatamLeagueId = (typeof LATAM_LEAGUE_IDS)[number];

export type LeagueId = "serie-a" | "serie-b" | "serie-c" | "serie-d" | EstadualLeagueId | LatamLeagueId;

export type LeagueInfo = {
  id: LeagueId;
  slug: LeagueId;
  name: string;
  season: string;
  brand: string;
  tagline: string;
  heatmaps: boolean;
  physicalRun: boolean;
  logo: string;
  /** Site SADA dono da liga. */
  site?: SiteId;
  /** 1 = primeira divisão do país (América Latina). */
  tier?: number;
};

const BRASILEIRAO: LeagueInfo[] = [
  {
    id: "serie-a",
    slug: "serie-a",
    name: "Série A",
    season: "2026",
    brand: "A",
    tagline: "Brasileirão",
    heatmaps: true,
    physicalRun: true,
    logo: appPath("/competitions/serie-a.svg"),
  },
  {
    id: "serie-b",
    slug: "serie-b",
    name: "Série B",
    season: "2026",
    brand: "B",
    tagline: "Brasileirão",
    heatmaps: true,
    physicalRun: false,
    logo: appPath("/competitions/serie-b.svg"),
  },
  {
    id: "serie-c",
    slug: "serie-c",
    name: "Série C",
    season: "2026",
    brand: "C",
    tagline: "Brasileirão",
    heatmaps: true,
    physicalRun: false,
    logo: appPath("/competitions/serie-c.svg"),
  },
  {
    id: "serie-d",
    slug: "serie-d",
    name: "Série D",
    season: "2026",
    brand: "D",
    tagline: "Brasileirão",
    heatmaps: true,
    physicalRun: false,
    logo: appPath("/competitions/serie-d.svg"),
  },
];

const ESTADUAIS: LeagueInfo[] = ESTADUAIS_LEVELS.map((level) => ({
  id: level.id,
  slug: level.id,
  name: level.name,
  season: "2026",
  brand: level.id.replace("est-nv", "N"),
  tagline: "Estaduais",
  heatmaps: false,
  physicalRun: false,
  logo: level.members[0]?.logo ?? appPath("/competitions/outros.svg"),
}));

const LATAM_SOURCE: { id: LatamLeagueId; country: string; name: string; brand: string; tier: number }[] = [
  { id: "arg-primera", country: "Argentina", name: "Liga Profesional", brand: "LPF", tier: 1 },
  { id: "arg-nacional", country: "Argentina", name: "Primera Nacional", brand: "PNA", tier: 2 },
  { id: "uru-primera", country: "Uruguai", name: "Liga AUF Uruguaya", brand: "AUF", tier: 1 },
  { id: "uru-segunda", country: "Uruguai", name: "Segunda División", brand: "SDU", tier: 2 },
  { id: "chi-primera", country: "Chile", name: "Liga de Primera", brand: "CHI", tier: 1 },
  { id: "chi-ascenso", country: "Chile", name: "Liga de Ascenso", brand: "ASC", tier: 2 },
  { id: "col-primera", country: "Colômbia", name: "Liga BetPlay", brand: "COL", tier: 1 },
  { id: "col-segunda", country: "Colômbia", name: "Primera B", brand: "COL2", tier: 2 },
  { id: "ecu-primera", country: "Equador", name: "LigaPro Serie A", brand: "ECU", tier: 1 },
  { id: "ecu-segunda", country: "Equador", name: "LigaPro Serie B", brand: "ECU2", tier: 2 },
  { id: "per-primera", country: "Peru", name: "Liga 1", brand: "PER", tier: 1 },
  { id: "ven-primera", country: "Venezuela", name: "Liga FUTVE", brand: "VEN", tier: 1 },
  { id: "par-primera", country: "Paraguai", name: "Copa de Primera", brand: "PAR", tier: 1 },
  { id: "par-segunda", country: "Paraguai", name: "División Intermedia", brand: "PAR2", tier: 2 },
  { id: "bol-primera", country: "Bolívia", name: "División Profesional", brand: "BOL", tier: 1 },
];

/** América Latina: mesma forma das ligas daqui, logo servido pelo site latam. */
export const LATAM_LEAGUES: LeagueInfo[] = LATAM_SOURCE.map((league) => ({
  id: league.id,
  slug: league.id,
  name: `${league.country} · ${league.name}`,
  season: "2026",
  brand: league.brand,
  tagline: league.country,
  heatmaps: false,
  physicalRun: false,
  logo: `${LATAM_ORIGIN}/competitions/${league.id}.svg`,
  site: "latam",
  tier: league.tier,
}));

/** Ligas publicadas no site. Estaduais entram por nível, não por campeonato. */
export const LEAGUES: LeagueInfo[] = [...BRASILEIRAO, ...ESTADUAIS];

export const BRASILEIRAO_LEAGUES = BRASILEIRAO;

export const DEFAULT_LEAGUE: LeagueId = "serie-a";

export function isLeagueId(value: string): value is LeagueId {
  return (ESTADUAIS_LEAGUE_IDS as readonly string[]).includes(value) || BRASILEIRAO.some((league) => league.id === value);
}

export function getLeague(id: string): LeagueInfo | undefined {
  return LEAGUES.find((league) => league.id === id) ?? LATAM_LEAGUES.find((league) => league.id === id);
}

export function isLatamLeagueId(value: string): value is LatamLeagueId {
  return (LATAM_LEAGUE_IDS as readonly string[]).includes(value);
}

/** Ligas de um site (Brasil = Séries + estaduais; América Latina = catálogo latam). */
export function leaguesForSite(site: SiteId): LeagueInfo[] {
  return site === "latam" ? LATAM_LEAGUES : LEAGUES;
}

export function siteOfLeague(id: string): SiteId {
  return isLatamLeagueId(id) ? "latam" : "br";
}

/** Prefix internal app paths with the active league segment. */
export function leaguePath(league: LeagueId, path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (normalized === "/") return `/${league}`;
  return `/${league}${normalized}`;
}
