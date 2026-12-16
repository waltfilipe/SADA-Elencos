"use client";

import { BASE_PATH, scoutPath } from "@/lib/paths";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useLeague } from "@/components/LeagueProvider";
import { ScoutTopbar } from "@/components/ScoutTopbar";
import { AddToShadowMenu } from "@/components/shadow/AddToShadowMenu";
import { ClubSearch, type ClubOption } from "@/components/shadow/ClubSearch";
import { PitchView } from "@/components/shadow/PitchView";
import { PositionAnalysis } from "@/components/shadow/PositionAnalysis";
import { ReserveBench } from "@/components/shadow/ReserveBench";
import { formatDominantFoot } from "@/components/shadow/ShadowPlayerMiniReport";
import { ClubLogo } from "@/components/ClubLogo";
import { PlayerPhoto } from "@/components/PlayerPhoto";
import { ShadowPlayerRow } from "@/components/shadow/ShadowPlayerChip";
import { TeamProfileMap } from "@/components/shadow/TeamProfileMap";
import { TeamStatsBar } from "@/components/shadow/TeamStatsBar";
import { useShadowTeam } from "@/hooks/useShadowTeam";
import { buildClubLineup, positionLines, type PositionLine } from "@/lib/clubLineup";
import { SquadListView } from "@/components/shadow/SquadListView";
import { FORMATIONS, fieldSlots, formationById, type FormationSlot } from "@/lib/formations";
import {
  clearElencoOverrides,
  elencoOverrideKey,
  cleanLineup,
  loadElencoOverrides,
  loadLegacyElencoOverrides,
  remapElencoOverrides,
  saveElencoOverrides,
  type ElencoOverrides,
} from "@/lib/elencoOverrides";
import { LATAM_LEAGUES, BRASILEIRAO_LEAGUES, getLeague, leaguePath, leaguesForSite, type LeagueId } from "@/lib/leagues";
import { shadowAllScope, type SiteId } from "@/lib/sites";
import { BRASILEIRAO_SEASONS, CURRENT_SEASON, isBrasileiraoLeague } from "@/lib/seasons";
import { ESTADUAIS_LEAGUE_IDS } from "@/lib/estaduaisHub";
import { benchPlayerIds, boardAssignments, boardReserves, boardSquad, type ElencoSaved, type ShadowScope, type TeamBoard } from "@/lib/shadowTeamStorage";
import { athleteRowKey, dedupeAthleteRows, dedupeClubOptions } from "@/lib/athleteDedupe";
import { compileAthleteRows, compiledIndex, type CompiledRow } from "@/lib/athleteCompile";
import { gradeTier, playerInitials, ratingToLetterGrade, tierVars } from "@/lib/scoutTheme";
import type { SimilarPlayerHit } from "@/lib/crossLeagueSimilarity";
import type { PlayerSearchRow } from "@/lib/types";

type SquadSource = "elenco" | "sombra" | "sombra-todas";

const numberFormat = new Intl.NumberFormat("pt-BR");
type SquadPlayer = CompiledRow<PlayerSearchRow & { sourceLeague: LeagueId }>;

const SOURCE_KEY = "scout:elenco-source";
const SOMBRA_LEAGUE_KEY = "scout:elenco-sombra-league";
const CLUB_KEY = "scout:elenco-club";

function readSource(): SquadSource {
  if (typeof window === "undefined") return "elenco";
  const value = sessionStorage.getItem(SOURCE_KEY);
  if (value === "sombra" || value === "sombra-todas" || value === "elenco") return value;
  return "elenco";
}

function fold(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function readSombraLeague(fallback: LeagueId | "estaduais", site: SiteId): LeagueId | "estaduais" {
  if (typeof window === "undefined") return fallback;
  const value = sessionStorage.getItem(SOMBRA_LEAGUE_KEY) ?? "";
  if (value === "estaduais") return site === "br" ? value : fallback;
  // A sessão é compartilhada entre os sites: só vale uma liga do site da página.
  return leaguesForSite(site).some((league) => league.id === value) ? (value as LeagueId) : fallback;
}

type Props = {
  /** Só a liga da página vem no payload — as demais chegam por /api/search-rows sob demanda. */
  playersByLeague: Partial<Record<LeagueId, PlayerSearchRow[]>>;
  /** Índice clube → contagem por liga: alimenta o picker sem serializar todas as linhas. */
  clubIndex: { leagueId: LeagueId; club: string; count: number }[];
  /** elenco = escalacao do clube real | previos = elencos de temporadas anteriores | sombra = times sombra. */
  board: "elenco" | "sombra" | "previos";
  /** Site SADA das ligas do quadro (Brasil por padrão; "latam" em /latam/*). */
  site?: SiteId;
};

type LineupId = "panorama" | "com-1" | "com-2" | "sem-1" | "sem-2";
const LINEUPS: { id: LineupId; label: string; phase: "com" | "sem" | null }[] = [
  { id: "panorama", label: "Panorama", phase: null },
  { id: "com-1", label: "Com bola 1", phase: "com" },
  { id: "com-2", label: "Com bola 2", phase: "com" },
  { id: "sem-1", label: "Sem bola 1", phase: "sem" },
  { id: "sem-2", label: "Sem bola 2", phase: "sem" },
];
const LINEUP_KEY = "sada-elenco-lineup";
const VIEW_KEY = "sada-elenco-view";
const LINEUP_FORMATIONS_KEY = "sada-elenco-lineup-formations";
const DEFAULT_LINEUP_FORMATIONS: Record<string, string> = {
  "com-1": "3-2-5",
  "com-2": "4-1-5",
  "sem-1": "4-4-2",
  "sem-2": "5-4-1",
};

export function TimeSombraClient({ playersByLeague, clubIndex, board: viewBoard, site = "br" }: Props) {
  const siteLeagues = leaguesForSite(site);
  const { href, leagueId } = useLeague();
  const isPrevios = viewBoard === "previos";
  const [savedMode, setSavedMode] = useState<SquadSource>("elenco");
  const [sombraLeague, setSombraLeague] = useState<LeagueId | "estaduais">(leagueId);
  const [prevLeague, setPrevLeague] = useState<LeagueId>(() =>
    leagueId === "serie-d" || isBrasileiraoLeague(leagueId) ? leagueId : "serie-a",
  );
  const [prevSeason, setPrevSeason] = useState<string>(CURRENT_SEASON);
  const [prevRows, setPrevRows] = useState<SquadPlayer[] | null>(null);
  const [prevLoading, setPrevLoading] = useState(false);
  const [prevFailed, setPrevFailed] = useState(false);
  const [prevClubKey, setPrevClubKey] = useState<string | null>(null);
  const [prevStandings, setPrevStandings] = useState<string[] | null>(null);

  useEffect(() => {
    setSavedMode(readSource());
    setSombraLeague(readSombraLeague(leagueId, site));
    setClubKey(sessionStorage.getItem(CLUB_KEY));
    setPrevLeague(leagueId === "serie-d" || isBrasileiraoLeague(leagueId) ? leagueId : "serie-a");
  }, [leagueId, site]);
  // A rota fixa o quadro: /elenco e /elencos-previos mostram escalação por
  // minutos; /time-sombra ignora um modo "elenco" salvo e cai no time sombra.
  const mode: SquadSource = viewBoard === "sombra" ? (savedMode === "elenco" ? "sombra" : savedMode) : "elenco";
  const scope: ShadowScope = mode === "sombra-todas" ? shadowAllScope(site) : mode === "sombra" ? sombraLeague : leagueId;
  const board: TeamBoard = mode === "elenco" ? "proprio" : "sombra";
  const { state, ready, changeFormation, assign, dropOnSlot, reserve, removeFromSquad, removeFromWatchlist, saveElencoOverride } =
    useShadowTeam(scope);
  // Elenco: 5 escalações independentes (cada uma com chave e formação próprias).
  const [lineupId, setLineupId] = useState<LineupId>("panorama");
  const [lineupFormations, setLineupFormations] = useState<Record<string, string>>(DEFAULT_LINEUP_FORMATIONS);
  const [viewMode, setViewMode] = useState<"campo" | "lista">("campo");
  useEffect(() => {
    const stored = sessionStorage.getItem(LINEUP_KEY) as LineupId | null;
    if (stored && LINEUPS.some((item) => item.id === stored)) setLineupId(stored);
    const view = sessionStorage.getItem(VIEW_KEY);
    if (view === "lista" || view === "campo") setViewMode(view);
    try {
      const raw = localStorage.getItem(LINEUP_FORMATIONS_KEY);
      if (raw) setLineupFormations({ ...DEFAULT_LINEUP_FORMATIONS, ...JSON.parse(raw) });
    } catch {
      /* ignora */
    }
  }, []);
  const lineupActive = mode === "elenco" && viewMode === "campo" ? lineupId : "panorama";
  const activeFormationId =
    lineupActive === "panorama" ? (state?.formationId ?? "4-3-3") : (lineupFormations[lineupActive] ?? "4-3-3");
  const activePhase = LINEUPS.find((item) => item.id === lineupActive)?.phase ?? null;
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [detailPlayerId, setDetailPlayerId] = useState<string | null>(null);
  const [clubKey, setClubKey] = useState<string | null>(null);
  const [placementPlayerId, setPlacementPlayerId] = useState<string | null>(null);
  const [panelTab, setPanelTab] = useState<"squad" | "watch">("squad");
  const [slotQuery, setSlotQuery] = useState("");
  const [elencoHidden, setElencoHidden] = useState<Set<string>>(() => new Set());
  const [picker, setPicker] = useState<{ slot: FormationSlot; mode: "starter" | "reserve" } | null>(null);
  const [elencoOverride, setElencoOverride] = useState<ElencoOverrides | null>(null);
  const [elencoDirty, setElencoDirty] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  // Marca que o usuário mexeu no campo nesta sessão — só assim a escala
  // "segue" a troca de clube; quem só navega entre elencos não carrega nada.
  const elencoEditedRef = useRef(false);

  // Ligas fora da página chegam por fetch único (/api/search-rows?slim=1) —
  // o corpo ISR ficaria acima de 20 MB com todas serializadas.
  const [remoteLeagues, setRemoteLeagues] = useState<Partial<Record<LeagueId, PlayerSearchRow[]>>>({});
  const requestedRef = useRef(new Set<LeagueId>());
  const retryRef = useRef(new Map<LeagueId, number>());
  const [pendingCount, setPendingCount] = useState(0);

  const ensureLeague = useCallback(
    (id: LeagueId) => {
      if (playersByLeague[id] || requestedRef.current.has(id)) return;
      requestedRef.current.add(id);
      setPendingCount((n) => n + 1);
      fetch(`${BASE_PATH}/api/search-rows?league=${id}&slim=1`)
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error("squad_rows_failed"))))
        .then((data: { players?: PlayerSearchRow[] }) => {
          setRemoteLeagues((prev) => ({ ...prev, [id]: data.players ?? [] }));
        })
        .catch(() => {
          requestedRef.current.delete(id);
          const tries = (retryRef.current.get(id) ?? 0) + 1;
          retryRef.current.set(id, tries);
          if (tries <= 3) setTimeout(() => ensureLeague(id), 700 * tries);
        })
        .finally(() => setPendingCount((n) => Math.max(0, n - 1)));
    },
    [playersByLeague],
  );

  const mergedByLeague = useMemo<Partial<Record<LeagueId, PlayerSearchRow[]>>>(
    () => ({ ...remoteLeagues, ...playersByLeague }),
    [remoteLeagues, playersByLeague],
  );

  const taggedPlayers = useMemo(() => {
    const rows: SquadPlayer[] = [];
    for (const league of siteLeagues) {
      for (const player of mergedByLeague[league.id] ?? []) {
        rows.push({ ...player, sourceLeague: league.id });
      }
    }
    return rows;
  }, [mergedByLeague]);

  // Compilado do ano: uma linha por atleta, somando as competições
  // (Série A + estadual etc.) com nota e perfil ponderados por minutos.
  const compiledPlayers = useMemo(() => compileAthleteRows(taggedPlayers), [taggedPlayers]);

  const pickerPool = useMemo(() => {
    if (mode === "sombra-todas") return compiledPlayers;
    const playedIn = (player: SquadPlayer, leagues: readonly string[]) =>
      leagues.includes(player.sourceLeague) ||
      Boolean(player.compiledFrom?.some((source) => leagues.includes(source.league)));
    if (mode === "sombra" && sombraLeague === "estaduais") {
      return compiledPlayers.filter((player) => playedIn(player, ESTADUAIS_LEAGUE_IDS));
    }
    const series = mode === "elenco" ? leagueId : sombraLeague;
    return compiledPlayers.filter((player) => playedIn(player, [series]));
  }, [compiledPlayers, mode, leagueId, sombraLeague]);

  const playersById = useMemo(() => compiledIndex(compiledPlayers), [compiledPlayers]);

  // Elencos prévios: a temporada atual vem de props; as antigas chegam por fetch
  // uma vez por série/ano, no mesmo formato dos rows atuais.
  useEffect(() => {
    if (!isPrevios || prevSeason === CURRENT_SEASON) {
      setPrevRows(null);
      setPrevFailed(false);
      return;
    }
    let cancelled = false;
    setPrevRows(null);
    setPrevLoading(true);
    setPrevFailed(false);
    fetch(`${BASE_PATH}/api/search-rows?league=${prevLeague}&season=${prevSeason}&slim=1`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("previos_fetch_failed"))))
      .then((data: { players?: PlayerSearchRow[] }) => {
        if (cancelled) return;
        setPrevRows((data.players ?? []).map((row) => ({ ...row, sourceLeague: prevLeague })));
        setPrevLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setPrevRows([]);
        setPrevFailed(true);
        setPrevLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isPrevios, prevLeague, prevSeason]);

  // Tabela da competição para ordenar a lista de clubes.
  useEffect(() => {
    if (!isPrevios) return;
    let cancelled = false;
    setPrevStandings(null);
    fetch(`${BASE_PATH}/api/standings?league=${prevLeague}&season=${prevSeason}`)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("standings_fetch_failed"))))
      .then((data: { clubs?: string[] }) => {
        if (!cancelled) setPrevStandings(data.clubs ?? []);
      })
      .catch(() => {
        if (!cancelled) setPrevStandings([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isPrevios, prevLeague, prevSeason]);

  const prevPool = useMemo<SquadPlayer[]>(() => {
    if (!isPrevios) return [];
    if (prevSeason === CURRENT_SEASON) {
      return taggedPlayers.filter((player) => player.sourceLeague === prevLeague);
    }
    return prevRows ?? [];
  }, [isPrevios, prevSeason, prevLeague, taggedPlayers, prevRows]);

  // O caminho de escalação por clube usa este pool: atual no /elenco, temporada
  // escolhida no /elencos-previos. Quadros sombra seguem nos pools próprios.
  const elencoPool = isPrevios ? prevPool : compiledPlayers;
  const elencoById = useMemo(
    () => new Map(elencoPool.map((player) => [player.player_id, player])),
    [elencoPool],
  );
  const lookupById = isPrevios ? elencoById : playersById;

  // Identidade do atleta na escalação: no Elenco a linha compilada (todas as
  // competições do ano resolvem para o mesmo player_id); nos Prévios, o id de
  // atleta. Comparar por ela impede o mesmo jogador em duas vagas.
  const identityOf = useCallback(
    (id: string) => {
      const row = lookupById.get(id);
      if (!row) return id;
      return isPrevios ? athleteRowKey(row) : row.player_id;
    },
    [lookupById, isPrevios],
  );
  const canonicalId = useCallback(
    (id: string) => (isPrevios ? id : (lookupById.get(id)?.player_id ?? id)),
    [lookupById, isPrevios],
  );
  const elencoClean = useMemo(
    () =>
      elencoOverride
        ? cleanLineup(elencoOverride.assignments, elencoOverride.reservesBySlot ?? {}, identityOf, canonicalId)
        : null,
    [elencoOverride, identityOf, canonicalId],
  );

  // Um clube por nome: entrada da competição nacional sempre; estadual só
  // para quem não disputa A/B/C (Série D também conta como "só estadual").
  const indexOptions = useMemo<ClubOption[]>(
    () =>
      dedupeClubOptions(
        clubIndex.map((entry) => ({
          ...entry,
          leagueName: siteLeagues.find((league) => league.id === entry.leagueId)?.name ?? entry.leagueId,
        })),
      ).sort((a, b) => a.club.localeCompare(b.club, "pt")),
    [clubIndex],
  );

  // Elenco atual cobre todas as ligas via índice (linhas sob demanda). Prévios
  // de temporada antiga seguem contando dos rows baixados por fetch.
  const clubOptions = useMemo<ClubOption[]>(() => {
    if (!isPrevios) return indexOptions;
    if (prevSeason === CURRENT_SEASON) {
      return indexOptions.filter((option) => option.leagueId === prevLeague);
    }
    const counts = new Map<string, ClubOption>();
    for (const player of prevPool) {
      if (!player.club) continue;
      const key = `${player.sourceLeague}::${player.club}`;
      const current = counts.get(key);
      if (current) current.count += 1;
      else {
        counts.set(key, {
          club: player.club,
          leagueId: player.sourceLeague,
          leagueName: siteLeagues.find((league) => league.id === player.sourceLeague)?.name ?? player.sourceLeague,
          count: 1,
        });
      }
    }
    return [...counts.values()].sort(
      (a, b) => a.leagueId.localeCompare(b.leagueId) || a.club.localeCompare(b.club, "pt"),
    );
  }, [isPrevios, prevSeason, prevLeague, indexOptions, prevPool]);

  const activeClubKey = isPrevios ? prevClubKey : clubKey;
  const selectedClub = clubOptions.find((option) => `${option.leagueId}::${option.club}` === activeClubKey) ?? null;

  // Busca do picker varre toda a base (qualquer liga/posição) — dispara carga
  // de todas as ligas sob demanda.
  const searching = Boolean(picker) && fold(slotQuery.trim()).length >= 2;

  // Linhas de ligas fora da página chegam por fetch sob demanda: clube
  // escolhido, série do sombra, "todas" e a busca global do picker.
  useEffect(() => {
    const needed: LeagueId[] = [];
    if (searching || mode === "sombra-todas") {
      needed.push(...siteLeagues.map((league) => league.id));
    } else if (isPrevios) {
      if (prevSeason === CURRENT_SEASON) needed.push(prevLeague);
    } else if (mode === "sombra") {
      needed.push(...(sombraLeague === "estaduais" ? [...ESTADUAIS_LEAGUE_IDS] : [sombraLeague]));
    } else if (mode === "elenco") {
      // O compilado do ano precisa de todas as competições carregadas.
      needed.push(...siteLeagues.map((league) => league.id));
    }
    needed.forEach(ensureLeague);
  }, [searching, mode, isPrevios, prevSeason, prevLeague, sombraLeague, selectedClub, ensureLeague]);

  // Elencos prévios: só clubes que disputaram a competição. Com tabela oficial,
  // filtra pelos participantes (remove artefatos de saída no meio da temporada);
  // sem tabela (Série D), mantém só elencos reais (>=10 atletas).
  const prevClubOptions = useMemo(() => {
    if (!isPrevios) return clubOptions;
    if (!prevStandings?.length) return clubOptions.filter((option) => option.count >= 10);
    const rank = new Map(prevStandings.map((club, index) => [club, index]));
    return clubOptions
      .filter((option) => rank.has(option.club))
      .sort(
        (a, b) =>
          (rank.get(a.club) ?? 0) - (rank.get(b.club) ?? 0) || a.club.localeCompare(b.club, "pt"),
      );
  }, [isPrevios, clubOptions, prevStandings]);

  const clubPlayers = useMemo(() => {
    if (!selectedClub) return [];
    if (isPrevios) {
      return elencoPool.filter(
        (player) => player.sourceLeague === selectedClub.leagueId && player.club === selectedClub.club,
      );
    }
    // Elenco atual: atletas compilados cujo clube (linha nacional ou única)
    // é o escolhido — inclui quem só jogou o estadual pelo clube.
    const target = fold(selectedClub.club);
    return elencoPool.filter((player) => fold(player.club) === target);
  }, [elencoPool, selectedClub, isPrevios]);

  useEffect(() => {
    setElencoHidden(new Set());
  }, [activeClubKey]);

  // Overrides manuais do campo automático (elenco e prévios): por quadro,
  // série, temporada e clube — a formação vai dentro do payload e é remapeada
  // ao trocar de esquema, então a escala não some mais. Rascunho fica no
  // localStorage na hora; o botão Salvar grava no estado sincronizado (nuvem).
  const baseOverrideKey = elencoOverrideKey(
    viewBoard,
    isPrevios ? prevLeague : leagueId,
    isPrevios ? prevSeason : CURRENT_SEASON,
    activeClubKey ?? "sem-clube",
  );
  const overrideKey = baseOverrideKey + (lineupActive === "panorama" ? "" : `:${lineupActive}`);
  const lineupKeyOf = (id: LineupId) => baseOverrideKey + (id === "panorama" ? "" : `:${id}`);
  /** Override próprio de uma escalação (rascunho local ou salvo na nuvem). */
  const ownOverride = (key: string): ElencoOverrides | null =>
    loadElencoOverrides(key) ?? state?.elencoOverrides?.[key] ?? null;
  const readExcluded = (): string[] => {
    const pan = ownOverride(baseOverrideKey)?.excluded ?? [];
    let local: string[] = [];
    try {
      local = JSON.parse(localStorage.getItem(`${baseOverrideKey}:excluded`) ?? "[]");
    } catch {
      /* ignora */
    }
    return [...new Set([...pan, ...local])];
  };
  const overrideLeague = isPrevios ? prevLeague : leagueId;
  const overrideSeason = isPrevios ? prevSeason : CURRENT_SEASON;
  const overrideClub = activeClubKey ?? "sem-clube";
  useEffect(() => {
    if (!overrideKey) {
      setElencoOverride(null);
      return;
    }
    const formation = activeFormationId;
    const draft =
      loadElencoOverrides(overrideKey) ??
      (lineupActive === "panorama"
        ? loadLegacyElencoOverrides(viewBoard, overrideLeague, overrideSeason, overrideClub)
        : null);
    const saved = state?.elencoOverrides?.[overrideKey] ?? null;
    setElencoHidden(new Set(readExcluded()));
    const own = draft ?? saved;
    // Com/Sem bola sem edição própria seguem o Panorama (mesmos atletas no
    // campo); ao editar, viram rascunho próprio e independente.
    const inherited = !own && lineupActive !== "panorama" ? ownOverride(baseOverrideKey) : null;
    if (inherited) {
      const { excluded: _ex, ...rest } = inherited;
      setElencoOverride(remapElencoOverrides(rest, formation));
      setElencoDirty(false);
      return;
    }
    const base = own;
    if (!base) {
      setElencoOverride(null);
      setElencoDirty(false);
      return;
    }
    // Remapeia posições se o override foi escrito noutra formação.
    const normalized = remapElencoOverrides(base, formation);
    setElencoOverride(normalized);
    setElencoDirty(draft != null);
    if (draft) saveElencoOverrides(overrideKey, normalized);
  }, [overrideKey, activeFormationId, state?.elencoOverrides]);

  // Atleta de outra competição salvo na escalação: carrega a liga dele (via
  // mapa playerLeague gravado no save) para a linha resolver — sem isso o
  // campo abre vazio e o atleta só "volta" quando uma busca carrega a liga.
  useEffect(() => {
    if (!elencoOverride) return;
    const ids = [
      ...Object.values(elencoOverride.assignments).filter((id): id is string => Boolean(id)),
      ...Object.values(elencoOverride.reservesBySlot ?? {}).flat(),
    ];
    const missing = ids.filter((id) => !lookupById.has(id));
    if (!missing.length) return;
    const map = elencoOverride.playerLeague ?? {};
    const known = new Set<LeagueId>();
    for (const id of missing) {
      const lg = map[id];
      if (lg) known.add(lg);
    }
    if (known.size) {
      known.forEach(ensureLeague);
    } else {
      // Override antigo sem mapa — varre as ligas uma vez (requestedRef dedup).
      siteLeagues.forEach((league) => ensureLeague(league.id));
    }
  }, [elencoOverride, lookupById, ensureLeague]);

  const visibleClubPlayers = useMemo(
    () => clubPlayers.filter((player) => !elencoHidden.has(player.player_id)),
    [clubPlayers, elencoHidden],
  );

  const clubLineup = useMemo(() => {
    if (mode !== "elenco" || !selectedClub) return null;
    return buildClubLineup(visibleClubPlayers, formationById(activeFormationId));
  }, [mode, selectedClub, visibleClubPlayers, activeFormationId]);

  const slotCandidates = useMemo(() => {
    if (!state || !picker) return [];
    const elencoPicking = mode === "elenco";
    const assignments = elencoPicking
      ? { ...(elencoClean?.assignments ?? clubLineup?.assignments ?? {}) }
      : boardAssignments(state, board);
    const reservesOn = elencoPicking
      ? new Set(Object.values(elencoClean?.reservesBySlot ?? clubLineup?.reservesBySlot ?? {}).flat())
      : new Set(boardSquad(state, board));
    // Slot ocupado também mostra candidatos — "Substituir" joga o titular
    // atual para a reserva (elencoAssign já trata o deslocamento).
    const query = fold(slotQuery.trim());
    // Com texto digitado, a busca varre toda a base do site (todas as séries e posições).
    const takenIds =
      picker.mode === "starter"
        ? (Object.values(assignments).filter((id): id is string => Boolean(id)))
        : [
            ...Object.values(assignments).filter((id): id is string => Boolean(id)),
            ...reservesOn,
          ];
    // Compara por identidade (athlete_id/person_key): o mesmo atleta pode
    // estar escalado pela linha de outra competição — ele não pode entrar
    // de novo pela segunda linha.
    const taken = new Set(
      takenIds.map((id) => athleteRowKey(lookupById.get(id) ?? { player_id: id })),
    );
    const families = picker.slot.families;
    const familyRank = (player: SquadPlayer) => {
      const index = families.indexOf(player.position_family);
      return index < 0 ? families.length : index;
    };
    const candidatePool = searching ? elencoPool : elencoPicking ? visibleClubPlayers : pickerPool;
    // Resumo do atleta: uma linha só por pessoa — a da competição nacional
    // (mais minutos em empate), com `alsoIn` anotando as outras no card.
    const dedupedPool = isPrevios ? dedupeAthleteRows(candidatePool) : candidatePool;
    const matches = dedupedPool
      .filter((player) => {
        if (taken.has(athleteRowKey(player))) return false;
        if (!searching) return families.includes(player.position_family);
        const leagueName = siteLeagues.find((league) => league.id === player.sourceLeague)?.name ?? "";
        return fold(player.name).includes(query) || fold(player.club).includes(query) || fold(leagueName).includes(query);
      })
      .sort((a, b) => familyRank(a) - familyRank(b) || b.rating - a.rating);
    return searching ? matches.slice(0, 120) : matches;
  }, [pickerPool, visibleClubPlayers, elencoPool, state, picker, slotQuery, board, mode, elencoClean, clubLineup, lookupById, searching, isPrevios]);

  if (!ready || !state) {
    return (
      <div className="scout-root profile-page">
        <ScoutTopbar
          active={
            viewBoard === "elenco" ? "elenco" : viewBoard === "previos" ? "elencos-previos" : "time-sombra"
          }
        />
        <div className="scout-empty">Carregando elenco…</div>
      </div>
    );
  }

  const formation = formationById(activeFormationId);
  const storedAssignments = boardAssignments(state, board);
  const reservesBySlot = boardReserves(state, board);
  const benchIds = benchPlayerIds(state, board);
  const slottedReserveIds = new Set(Object.values(reservesBySlot).flat());
  const looseReserveIds = benchIds.filter((id) => !slottedReserveIds.has(id));
  const emptyAssignments = Object.fromEntries(fieldSlots(formation).map((slot) => [slot.id, null]));
  const elencoBaseAssignments = elencoClean?.assignments ?? clubLineup?.assignments ?? emptyAssignments;
  const elencoBaseReserves = elencoClean?.reservesBySlot ?? clubLineup?.reservesBySlot ?? {};
  const viewAssignments =
    mode === "elenco"
      ? Object.fromEntries(
          Object.entries(elencoBaseAssignments).map(([slotId, id]) => [
            slotId,
            id && elencoHidden.has(id) ? null : id,
          ]),
        )
      : storedAssignments;
  const viewReserves =
    mode === "elenco"
      ? Object.fromEntries(
          Object.entries(elencoBaseReserves).map(([slotId, ids]) => [
            slotId,
            ids.filter((id) => !elencoHidden.has(id)),
          ]),
        )
      : reservesBySlot;
  const viewLoose = mode === "elenco" ? [] : looseReserveIds;
  const lines: PositionLine[] =
    mode === "elenco"
      ? elencoOverride
        ? positionLines(formation, viewAssignments, viewReserves, viewLoose, lookupById)
        : (clubLineup?.lines ?? [])
      : positionLines(formation, viewAssignments, viewReserves, viewLoose, lookupById);
  // Reservas no campo: cada um embaixo do titular da vaga. Quem só tem a
  // linha (sem vaga gravada) vai para a primeira vaga daquele rótulo; GOL/OUT
  // (sem vaga no esquema) ficam numa lista curta abaixo do campo.
  // Lista = elenco do clube + quem está no campo/reservas do Panorama (atleta
  // de outro clube ou liga escalado à mão também aparece), sem excluídos.
  const listPlayers = (() => {
    const out = [...visibleClubPlayers];
    const seen = new Set(out.map((p) => identityOf(p.player_id)));
    const ids = [
      ...Object.values(viewAssignments).filter((id): id is string => Boolean(id)),
      ...Object.values(viewReserves).flat(),
      ...lines.flatMap((line) => line.entries.map((entry) => entry.playerId)),
    ];
    for (const id of ids) {
      if (elencoHidden.has(id) || seen.has(identityOf(id))) continue;
      const player = lookupById.get(id);
      if (!player) continue;
      seen.add(identityOf(id));
      out.push(player);
    }
    return out;
  })();
  const formationPicker = (
    <div className="shadow-formation-picker" role="group" aria-label="Formação tática">
              <span className="shadow-formation-label">Formação</span>
              <div className="shadow-formation-chips">
                {(mode === "elenco" && !activePhase ? FORMATIONS.slice(0, 6) : FORMATIONS.filter((f) => (activePhase ? (f.phases ?? []).includes(activePhase) : true))).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`shadow-formation-chip${activeFormationId === f.id ? " active" : ""}`}
                    onClick={() => {
                      if (lineupActive === "panorama") changeFormation(f.id);
                      else {
                        const next = { ...lineupFormations, [lineupActive]: f.id };
                        setLineupFormations(next);
                        localStorage.setItem(LINEUP_FORMATIONS_KEY, JSON.stringify(next));
                      }
                      setSelectedSlotId(null);
                      setPlacementPlayerId(null);
                      setPicker(null);
                    }}
                    aria-pressed={activeFormationId === f.id}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
  );
  const lineupPhase = lineupId === "panorama" ? "panorama" : lineupId.startsWith("com") ? "com" : "sem";
  const lineupVariant = lineupId.endsWith("2") ? 2 : 1;
  const chooseLineup = (next: LineupId) => {
    setLineupId(next);
    sessionStorage.setItem(LINEUP_KEY, next);
    setSelectedSlotId(null);
    setPlacementPlayerId(null);
    setPicker(null);
  };
  const pitchPanel = (
    <div className="pitch-panel">
      <div className="pitch-panel-row">
        <div className="seg" role="tablist" aria-label="Visualização">
          {(["campo", "lista"] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={viewMode === v} aria-label={v === "campo" ? "Campo" : "Lista"} title={v === "campo" ? "Campo" : "Lista"} className={`seg-btn seg-icon${viewMode === v ? " active" : ""}`}
              onClick={() => { setViewMode(v); sessionStorage.setItem(VIEW_KEY, v); }}>
              {v === "campo" ? (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                  <rect x="3.5" y="2.5" width="17" height="19" rx="2.5" />
                  <line x1="3.5" y1="12" x2="20.5" y2="12" />
                  <circle cx="12" cy="12" r="3" />
                  <rect x="8" y="2.5" width="8" height="4" />
                  <rect x="8" y="17.5" width="8" height="4" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                  <circle cx="5" cy="6" r="1.4" fill="currentColor" stroke="none" />
                  <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
                  <circle cx="5" cy="18" r="1.4" fill="currentColor" stroke="none" />
                  <line x1="9.5" y1="6" x2="20" y2="6" />
                  <line x1="9.5" y1="12" x2="20" y2="12" />
                  <line x1="9.5" y1="18" x2="20" y2="18" />
                </svg>
              )}
            </button>
          ))}
        </div>
        {viewMode === "campo" ? (
          <div className="seg seg-phase" role="tablist" aria-label="Fase">
            {(["panorama", "com", "sem"] as const).map((ph) => (
              <button key={ph} type="button" role="tab" aria-selected={lineupPhase === ph} className={`seg-btn${lineupPhase === ph ? " active" : ""}`}
                onClick={() => chooseLineup(ph === "panorama" ? "panorama" : (`${ph}-${lineupPhase === ph ? lineupVariant : 1}` as LineupId))}>
                {ph === "panorama" ? "Panorama" : ph === "com" ? "Com bola" : "Sem bola"}
              </button>
            ))}
          </div>
        ) : null}
        {viewMode === "campo" && lineupPhase !== "panorama" ? (
          <div className="seg seg-variant" role="tablist" aria-label="Variação">
            {[1, 2].map((n) => (
              <button key={n} type="button" role="tab" aria-selected={lineupVariant === n} className={`seg-btn${lineupVariant === n ? " active" : ""}`}
                onClick={() => chooseLineup(`${lineupPhase}-${n}` as LineupId)}>
                Variação {n}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {viewMode === "campo" ? <div className="pitch-panel-row">{formationPicker}</div> : null}
    </div>
  );
  const pitchReserves: Record<string, string[]> = {};
  const reserveSlotOf = new Map<string, string>();
  for (const [slotId, ids] of Object.entries(viewReserves)) {
    for (const id of ids) {
      if (reserveSlotOf.has(id)) continue;
      reserveSlotOf.set(id, slotId);
      (pitchReserves[slotId] ??= []).push(id);
    }
  }
  const unslottedReserveIds: string[] = [];
  for (const line of lines) {
    const slot = fieldSlots(formation).find((item) => item.label === line.label);
    for (const entry of line.entries) {
      if (entry.role !== "reserva" || reserveSlotOf.has(entry.playerId)) continue;
      if (slot) {
        reserveSlotOf.set(entry.playerId, slot.id);
        (pitchReserves[slot.id] ??= []).push(entry.playerId);
      } else {
        unslottedReserveIds.push(entry.playerId);
      }
    }
  }
  const reserveIds = lines.flatMap((line) => line.entries.filter((entry) => entry.role === "reserva").map((entry) => entry.playerId));
  const reserveLabels = new Map(lines.flatMap((line) => line.entries.filter((entry) => entry.role === "reserva").map((entry) => [entry.playerId, line.label] as const)));
  const selectedPlayerId = detailPlayerId ?? (selectedSlotId ? viewAssignments[selectedSlotId] : null);
  const selectedPlayer = selectedPlayerId ? lookupById.get(selectedPlayerId) : null;
  const activeSquadIds = mode === "elenco" ? clubPlayers.map((player) => player.player_id) : boardSquad(state, board);

  const squadPlayers = (
    mode === "elenco"
      ? [
          ...fieldSlots(formation)
            .map((slot) => viewAssignments[slot.id])
            .filter((id): id is string => Boolean(id)),
          ...reserveIds,
        ]
      : activeSquadIds
  )
    .map((id) => lookupById.get(id))
    .filter((p): p is SquadPlayer => Boolean(p));
  const watchPlayers = state.watchlistIds
    .map((id) => playersById.get(id))
    .filter((p): p is SquadPlayer => Boolean(p));

  const starters = Object.values(viewAssignments)
    .filter((id): id is string => Boolean(id))
    .map((id) => lookupById.get(id))
    .filter((p): p is SquadPlayer => Boolean(p));
  // Titulares na ordem das linhas (GOL -> AT) para o card de similares.
  const orderedStarters = lines.flatMap((line) =>
    line.entries
      .filter((entry) => entry.role === "titular")
      .map((entry) => ({ player: lookupById.get(entry.playerId), slot: line.label }))
      .filter((item): item is { player: SquadPlayer; slot: string } => Boolean(item.player)),
  );
  const editable = true;
  const usingAutoElenco = mode === "elenco";

  const applyElencoOverride = (produce: (current: ElencoOverrides) => ElencoOverrides) => {
    if (!overrideKey) return;
    setElencoOverride((current) => {
      const raw = current ?? {
        formationId: activeFormationId,
        assignments: clubLineup?.assignments ?? emptyAssignments,
        reservesBySlot: clubLineup?.reservesBySlot ?? {},
      };
      const base = {
        ...raw,
        ...cleanLineup(raw.assignments, raw.reservesBySlot ?? {}, identityOf, canonicalId),
      };
      const produced = produce(base);
      const next: ElencoOverrides = {
        ...produced,
        ...cleanLineup(produced.assignments, produced.reservesBySlot ?? {}, identityOf, canonicalId),
        formationId: activeFormationId,
      };
      // Liga de cada atleta escalado — sem ela, a linha de outra competição
      // fica sem resolução ao recarregar e o atleta "some" do campo.
      const ids = [
        ...Object.values(next.assignments).filter((id): id is string => Boolean(id)),
        ...Object.values(next.reservesBySlot).flat(),
      ];
      const playerLeague: Record<string, LeagueId> = {};
      for (const id of ids) {
        const src = lookupById.get(id)?.sourceLeague;
        if (src) playerLeague[id] = src;
      }
      next.playerLeague = playerLeague;
      // Rascunho salvo na hora — não some na busca nem ao navegar; o botão
      // Salvar é quem publica para a nuvem.
      saveElencoOverrides(overrideKey, next);
      if (lineupActive === "panorama") propagateFromPanorama(base, next);
      return next;
    });
    setElencoDirty(true);
    elencoEditedRef.current = true;
    setSaveState("idle");
  };

  /**
   * Panorama → Com/Sem bola que já têm edição própria: quem entra no campo
   * passa para lá (titular se a vaga do mesmo rótulo estiver livre, senão
   * reserva); quem sai do campo do Panorama sai do campo delas (vira reserva)
   * e quem sai do elenco sai de todas. Promoções lá continuam independentes.
   */
  const propagateFromPanorama = (prev: ElencoOverrides, next: ElencoOverrides) => {
    const panSlots = fieldSlots(formationById(next.formationId ?? activeFormationId));
    const labelOf = (assignments: Record<string, string | null>, id: string) =>
      panSlots.find((slot) => sameAthlete(assignments[slot.id], id))?.label ?? null;
    const starters = (o: ElencoOverrides) => Object.values(o.assignments).filter((id): id is string => Boolean(id));
    const everyone = (o: ElencoOverrides) => [...starters(o), ...Object.values(o.reservesBySlot ?? {}).flat()];
    const has = (list: string[], id: string) => list.some((other) => sameAthlete(other, id));
    const prevAll = everyone(prev);
    const nextAll = everyone(next);
    const prevStarters = starters(prev);
    const nextStarters = starters(next);
    const removed = prevAll.filter((id) => !has(nextAll, id));
    const benched = prevStarters.filter((id) => !has(nextStarters, id) && has(nextAll, id));
    const fieldedNew = nextStarters.filter((id) => !has(prevStarters, id));
    if (!removed.length && !benched.length && !fieldedNew.length) return;
    for (const sub of LINEUPS) {
      if (sub.id === "panorama") continue;
      const key = lineupKeyOf(sub.id);
      const cur = ownOverride(key);
      if (!cur) continue; // segue o Panorama automaticamente
      const slots = fieldSlots(formationById(cur.formationId ?? DEFAULT_LINEUP_FORMATIONS[sub.id]));
      const assignments = { ...cur.assignments };
      let reservesBySlot = { ...(cur.reservesBySlot ?? {}) };
      for (const id of removed) {
        clearFromSlots(assignments, id);
        reservesBySlot = stripFromReserves(reservesBySlot, id);
      }
      for (const id of benched) {
        const slot = slots.find((item) => sameAthlete(assignments[item.id], id));
        if (!slot) continue;
        assignments[slot.id] = null;
        reservesBySlot[slot.id] = [...(reservesBySlot[slot.id] ?? []), id];
      }
      for (const id of fieldedNew) {
        if (has(Object.values(assignments).filter((v): v is string => Boolean(v)), id)) continue;
        const label = labelOf(next.assignments, id);
        const family = lookupById.get(id)?.position_family;
        const target =
          slots.find((item) => item.label === label && !assignments[item.id]) ??
          slots.find((item) => item.label === label) ??
          slots.find((item) => family && item.families.includes(family)) ??
          slots[0];
        if (!target) continue;
        reservesBySlot = stripFromReserves(reservesBySlot, id);
        if (!assignments[target.id]) assignments[target.id] = id;
        else reservesBySlot[target.id] = [...(reservesBySlot[target.id] ?? []), id];
      }
      saveElencoOverrides(key, {
        ...cur,
        assignments,
        reservesBySlot,
        playerLeague: { ...(cur.playerLeague ?? {}), ...(next.playerLeague ?? {}) },
      });
    }
  };

  // Botão Salvar: publica o rascunho no estado do time sombra (que já
  // sincroniza localStorage + nuvem) e confirma o envio imediato.
  const saveElenco = () => {
    if (!overrideKey || !elencoOverride || saveState === "saving") return;
    setSaveState("saving");
    const saved: ElencoSaved = {
      formationId: activeFormationId,
      assignments: elencoOverride.assignments,
      reservesBySlot: elencoOverride.reservesBySlot,
      playerLeague: elencoOverride.playerLeague,
    };
    if (lineupActive === "panorama") saved.excluded = readExcluded();
    // Rascunhos das outras escalações (ex.: propagados do Panorama) vão junto.
    const siblings = LINEUPS.map((item) => lineupKeyOf(item.id)).filter((key) => key !== overrideKey);
    const pending = siblings.flatMap((key) => {
      const draft = loadElencoOverrides(key);
      if (!draft) return [];
      const payload: ElencoSaved = {
        ...draft,
        formationId: draft.formationId ?? activeFormationId,
        ...(key === baseOverrideKey ? { excluded: readExcluded() } : {}),
      };
      return [saveElencoOverride(key, payload).then(() => clearElencoOverrides(key))];
    });
    void Promise.all([saveElencoOverride(overrideKey, saved), ...pending]).then(() => {
      // Mesmo se a nuvem falhar, o estado local já está gravado.
      clearElencoOverrides(overrideKey);
      setElencoDirty(false);
      setSaveState("saved");
      window.setTimeout(() => setSaveState("idle"), 2500);
    });
  };

  const sameAthlete = (a: string | null | undefined, b: string) => Boolean(a) && identityOf(a!) === identityOf(b);

  const stripFromReserves = (reserves: Record<string, string[]>, playerId: string) => {
    const next: Record<string, string[]> = {};
    for (const [slotId, ids] of Object.entries(reserves)) {
      const kept = ids.filter((id) => !sameAthlete(id, playerId));
      if (kept.length) next[slotId] = kept;
    }
    return next;
  };

  const clearFromSlots = (assignments: Record<string, string | null>, playerId: string, except?: string) => {
    for (const key of Object.keys(assignments)) {
      if (key !== except && sameAthlete(assignments[key], playerId)) assignments[key] = null;
    }
  };

  // Espelha dropPlayerOnSlot: slot↔slot troca; reserva/lista→slot desloca o
  // titular para a reserva daquela posição.
  const elencoDrop = (sourceSlotId: string | null, targetSlotId: string, playerId: string) => {
    applyElencoOverride((current) => {
      const assignments = { ...current.assignments };
      const reservesBySlot = stripFromReserves(current.reservesBySlot, playerId);
      const occupant = assignments[targetSlotId] ?? null;
      const occupantIsSelf = sameAthlete(occupant, playerId);
      // Origem só vale se o atleta ainda estiver nela (arrasto "velho" vira banco→slot).
      const fromSlot = sourceSlotId && sameAthlete(assignments[sourceSlotId], playerId) ? sourceSlotId : null;
      clearFromSlots(assignments, playerId);
      if (fromSlot && fromSlot !== targetSlotId) {
        assignments[fromSlot] = occupant && !occupantIsSelf ? occupant : null;
      } else if (occupant && !occupantIsSelf) {
        reservesBySlot[targetSlotId] = [...(reservesBySlot[targetSlotId] ?? []), occupant];
      }
      assignments[targetSlotId] = playerId;
      return { assignments, reservesBySlot };
    });
  };

  /** Titular na vaga (null = tirar). Quem sai vai para a reserva da posição. */
  const elencoAssign = (slotId: string, playerId: string | null) => {
    applyElencoOverride((current) => {
      const assignments = { ...current.assignments };
      let reservesBySlot = { ...current.reservesBySlot };
      const cleared = assignments[slotId] ?? null;
      if (playerId) {
        clearFromSlots(assignments, playerId);
        reservesBySlot = stripFromReserves(reservesBySlot, playerId);
      }
      assignments[slotId] = playerId;
      if (cleared && !(playerId && sameAthlete(cleared, playerId))) {
        reservesBySlot = stripFromReserves(reservesBySlot, cleared);
        reservesBySlot[slotId] = [...(reservesBySlot[slotId] ?? []), cleared];
      }
      return { assignments, reservesBySlot };
    });
  };

  const elencoReserveAdd = (slotId: string, playerId: string) => {
    applyElencoOverride((current) => {
      const assignments = { ...current.assignments };
      clearFromSlots(assignments, playerId);
      const reservesBySlot = stripFromReserves(current.reservesBySlot, playerId);
      reservesBySlot[slotId] = [...(reservesBySlot[slotId] ?? []), playerId];
      return { assignments, reservesBySlot };
    });
  };

  /** Excluir do elenco: sai do campo e das reservas (fica gravado no rascunho). */
  const elencoExclude = (playerId: string) => {
    setElencoHidden((prev) => new Set(prev).add(playerId));
    const excluded = [...new Set([...readExcluded(), playerId])];
    localStorage.setItem(`${baseOverrideKey}:excluded`, JSON.stringify(excluded));
    for (const item of LINEUPS) {
      const key = lineupKeyOf(item.id);
      if (key === overrideKey) continue;
      const cur = ownOverride(key);
      if (!cur) continue;
      const assignments = { ...cur.assignments };
      clearFromSlots(assignments, playerId);
      saveElencoOverrides(key, { ...cur, assignments, reservesBySlot: stripFromReserves(cur.reservesBySlot ?? {}, playerId) });
    }
    applyElencoOverride((current) => {
      const assignments = { ...current.assignments };
      clearFromSlots(assignments, playerId);
      return { assignments, reservesBySlot: stripFromReserves(current.reservesBySlot, playerId) };
    });
  };

  const excludeCandidates = (() => {
    const query = slotQuery.trim();
    if (!query || !picker) return [] as SquadPlayer[];
    const q = fold(query);
    const pool =
      mode === "elenco" && selectedClub
        ? squadPlayers.filter((player) => !elencoHidden.has(player.player_id))
        : editable
          ? squadPlayers
          : [];
    return pool.filter((player) => {
      const leagueName = siteLeagues.find((league) => league.id === player.sourceLeague)?.name ?? "";
      return fold(player.name).includes(q) || fold(player.club).includes(q) || fold(leagueName).includes(q);
    });
  })();

  const avgLetter =
    starters.length > 0
      ? ratingToLetterGrade(starters.reduce((sum, p) => sum + p.rating, 0) / starters.length)
      : null;

  function setSource(next: SquadSource) {
    setSavedMode(next);
    sessionStorage.setItem(SOURCE_KEY, next);
    setSelectedSlotId(null);
    setDetailPlayerId(null);
    setPlacementPlayerId(null);
    setPicker(null);
    setSlotQuery("");
  }

  function chooseSombraLeague(next: LeagueId | "estaduais") {
    setSombraLeague(next);
    sessionStorage.setItem(SOMBRA_LEAGUE_KEY, next);
    setSelectedSlotId(null);
    setDetailPlayerId(null);
    setPlacementPlayerId(null);
    setPicker(null);
    setSlotQuery("");
  }

  function chooseClub(option: ClubOption | null) {
    const key = option ? `${option.leagueId}::${option.club}` : null;
    if (isPrevios) {
      setPrevClubKey(key);
    } else {
      // Campo em edição acompanha a troca de clube: atleta colocado fica
      // até ser removido. O rascunho é regravado sob a chave do novo clube
      // (o efeito de carga lê de lá e mantém a mesma escala).
      if (
        mode === "elenco" &&
        !isPrevios &&
        elencoOverride &&
        (elencoDirty || elencoEditedRef.current) &&
        key !== clubKey
      ) {
        const nextKey = elencoOverrideKey(
          viewBoard,
          leagueId,
          CURRENT_SEASON,
          key ?? "sem-clube",
        );
        saveElencoOverrides(nextKey, elencoOverride);
      }
      setClubKey(key);
      if (key) sessionStorage.setItem(CLUB_KEY, key);
      else sessionStorage.removeItem(CLUB_KEY);
    }
    setSelectedSlotId(null);
    setDetailPlayerId(null);
    setPlacementPlayerId(null);
    setPicker(null);
    setSlotQuery("");
  }

  function choosePrevLeague(next: LeagueId) {
    setPrevLeague(next);
    setPrevClubKey(null);
    if (next === "serie-d") setPrevSeason(CURRENT_SEASON);
    setSelectedSlotId(null);
    setDetailPlayerId(null);
    setPlacementPlayerId(null);
    setPicker(null);
    setSlotQuery("");
  }

  function choosePrevSeason(next: string) {
    setPrevSeason(next);
    setPrevClubKey(null);
    if (next !== CURRENT_SEASON && prevLeague === "serie-d") setPrevLeague("serie-a");
    setSelectedSlotId(null);
    setDetailPlayerId(null);
    setPlacementPlayerId(null);
    setPicker(null);
    setSlotQuery("");
  }

  const sourceLabel =
    mode === "elenco"
      ? selectedClub
        ? isPrevios
          ? `Elenco ${prevSeason} · ${selectedClub.club}`
          : `Elenco atual · ${selectedClub.club}`
        : isPrevios
          ? "Elencos prévios"
          : "Elenco atual"
      : mode === "sombra-todas"
        ? "Time sombra · todas as competições"
        : `Time sombra · ${sombraLeague === "estaduais" ? "Estaduais" : (siteLeagues.find((league) => league.id === sombraLeague)?.name ?? "")}`;
  const rosterLabel = mode === "elenco" ? "Elenco" : mode === "sombra-todas" ? "Todas" : "Time sombra";

  return (
    <div className="scout-root profile-page shadow-page">
      <ScoutTopbar
        active={
          viewBoard === "elenco" ? "elenco" : viewBoard === "previos" ? "elencos-previos" : "time-sombra"
        }
      />

      <div className="shadow-page-body">
        <header className="shadow-page-header">
          <div className="shadow-page-heading">
            <h1 className="shadow-page-title">
              {viewBoard === "elenco" ? "Elenco" : viewBoard === "previos" ? "Elencos Prévios" : "Time Sombra"}
            </h1>
            <p className="shadow-page-sub">
              {sourceLabel} · {starters.length} titulares · {reserveIds.length} reservas
              {avgLetter != null ? ` · letra ${avgLetter}` : ""}
            </p>
          </div>

          <div className="shadow-page-controls">
            {mode === "elenco" ? (
              <button
                type="button"
                className={`elenco-save-btn${elencoDirty ? " dirty" : ""}${saveState === "saved" ? " saved" : ""}`}
                disabled={saveState === "saving" || (!elencoDirty && !elencoOverride)}
                title={
                  elencoDirty
                    ? "Publica a escalação editada (sincroniza com a nuvem)"
                    : "Escalação salva — edite o campo para alterar"
                }
                onClick={saveElenco}
              >
                <i
                  className={saveState === "saved" ? "fa-solid fa-check" : "fa-solid fa-floppy-disk"}
                  aria-hidden="true"
                />
                {saveState === "saving"
                  ? "Salvando…"
                  : saveState === "saved"
                    ? "Salvo"
                    : elencoDirty
                      ? "Salvar ●"
                      : "Salvar"}
              </button>
            ) : null}
            {viewBoard === "sombra" ? (
              <div className="shadow-board-switch" role="tablist" aria-label="Fonte do time sombra">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "sombra"}
                  className={`shadow-board-tab${mode === "sombra" ? " active" : ""}`}
                  onClick={() => setSource("sombra")}
                >
                  Time sombra
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "sombra-todas"}
                  className={`shadow-board-tab${mode === "sombra-todas" ? " active" : ""}`}
                  onClick={() => setSource("sombra-todas")}
                >
                  Todas as competições
                </button>
              </div>
            ) : null}

            {isPrevios ? (
              <>
                <div className="shadow-formation-picker">
                  <span className="shadow-formation-label">Série</span>
                  <div className="shadow-formation-chips" role="group" aria-label="Competição do elenco">
                    {BRASILEIRAO_LEAGUES.map((league) => (
                      <button
                        key={league.id}
                        type="button"
                        className={`shadow-formation-chip${league.id === prevLeague ? " active" : ""}`}
                        aria-pressed={league.id === prevLeague}
                        disabled={league.id === "serie-d" && prevSeason !== CURRENT_SEASON}
                        title={league.id === "serie-d" ? "Série D só tem a temporada atual" : undefined}
                        onClick={() => choosePrevLeague(league.id)}
                      >
                        {league.name}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="shadow-formation-picker">
                  <span className="shadow-formation-label">Ano</span>
                  <div className="shadow-formation-chips" role="group" aria-label="Temporada do elenco">
                    {BRASILEIRAO_SEASONS.map((season) => (
                      <button
                        key={season}
                        type="button"
                        className={`shadow-formation-chip${season === prevSeason ? " active" : ""}`}
                        aria-pressed={season === prevSeason}
                        disabled={prevLeague === "serie-d" && season !== CURRENT_SEASON}
                        onClick={() => choosePrevSeason(season)}
                      >
                        {season}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : mode === "elenco" ? (
              <ClubSearch options={clubOptions} value={selectedClub} onChange={chooseClub} />
            ) : null}

            {mode === "sombra" ? (
              <div className="shadow-formation-picker">
              <span className="shadow-formation-label">Série</span>
              <div className="shadow-formation-chips" role="group" aria-label="Competição do time sombra">
                {(site === "latam" ? LATAM_LEAGUES : BRASILEIRAO_LEAGUES).map((league) => (
                  <button
                    key={league.id}
                    type="button"
                    className={`shadow-formation-chip${league.id === sombraLeague ? " active" : ""}`}
                    aria-pressed={league.id === sombraLeague}
                    onClick={() => chooseSombraLeague(league.id)}
                  >
                    {league.name}
                  </button>
                ))}
                {site === "br" ? (
                  <button
                    type="button"
                    className={`shadow-formation-chip${sombraLeague === "estaduais" ? " active" : ""}`}
                    aria-pressed={sombraLeague === "estaduais"}
                    onClick={() => chooseSombraLeague("estaduais")}
                  >
                    Estaduais
                  </button>
                ) : null}
              </div>
              </div>
            ) : null}

            {mode !== "elenco" ? formationPicker : null}
          </div>
        </header>

        <TeamStatsBar starters={starters} squad={squadPlayers} />

        <div className="shadow-layout">
          <section className="shadow-main player-card" aria-label="Campo e reservas">
            {isPrevios ? (
              <div className="previos-clubs">
                <div className="previos-clubs-head">
                  <h3 className="section-label">Clubes</h3>
                  <span className="previos-similar-note">
                    {prevStandings?.length
                      ? `ordem da tabela · ${siteLeagues.find((l) => l.id === prevLeague)?.name ?? ""} ${prevSeason}`
                      : "ordem alfabética"}
                  </span>
                </div>
                {prevLoading ? (
                  <p className="previos-similar-hint">Carregando clubes de {prevSeason}…</p>
                ) : (
                  <div className="previos-club-grid">
                    {prevClubOptions.map((option) => {
                      const pos = prevStandings?.indexOf(option.club) ?? -1;
                      const active =
                        selectedClub?.club === option.club && selectedClub.leagueId === option.leagueId;
                      return (
                        <button
                          key={`${option.leagueId}-${option.club}`}
                          type="button"
                          className={`previos-club${active ? " active" : ""}`}
                          aria-pressed={active}
                          onClick={() => chooseClub(active ? null : option)}
                        >
                          {prevStandings?.length ? (
                            <span className="previos-club-pos tabular">{pos >= 0 ? `${pos + 1}º` : "—"}</span>
                          ) : null}
                          <ClubLogo club={option.club} size={16} />
                          <span className="previos-club-name">{option.club}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}
            {mode === "elenco" ? pitchPanel : null}
            <div className="shadow-pitch-stage">
              <div className="shadow-stage-pitch">
                {mode === "elenco" && !selectedClub ? (
                  <p className="shadow-club-prompt">
                    {isPrevios
                      ? prevLoading
                        ? `Carregando elencos de ${prevSeason}…`
                        : prevFailed
                          ? "Não foi possível carregar essa temporada. Troque a série ou o ano."
                          : "Escolha a série, o ano e o clube para escalar o elenco da temporada, por minutos e por posição."
                      : "Busque um clube para escalar o elenco inteiro, por minutos e por posição."}
                  </p>
                ) : null}
                {mode === "elenco" && viewMode === "lista" ? (
                  <SquadListView players={listPlayers} onSelect={(id) => setDetailPlayerId(id)} />
                ) : (
                <PitchView
                  formationId={activeFormationId}
                  assignments={viewAssignments}
                  compareAssignments={mode === "elenco" && !isPrevios ? state.assignments : null}
                  playersById={lookupById}
                  reservesBySlot={pitchReserves}
                  selectedReserveId={detailPlayerId}
                  onSelectReserve={(playerId) => {
                    setSelectedSlotId(null);
                    setPicker(null);
                    setPlacementPlayerId(null);
                    setDetailPlayerId((current) => (current === playerId ? null : playerId));
                  }}
                  profileSeason={isPrevios ? prevSeason : undefined}
                  selectedSlotId={selectedSlotId}
                  placementPlayerId={editable ? placementPlayerId : null}
                  editable={editable}
                  onSelectSlot={(id) => {
                    setPlacementPlayerId(null);
                    setSlotQuery("");
                    setDetailPlayerId(null);
                    if (!id) {
                      setSelectedSlotId(null);
                      setPicker(null);
                      return;
                    }
                    const slot = formation.slots.find((item) => item.id === id);
                    const occupied = Boolean(viewAssignments[id]);
                    setSelectedSlotId(occupied ? id : null);
                    if (editable && slot && !occupied) setPicker({ slot, mode: "starter" });
                    else setPicker(null);
                  }}
                  onAssign={(slotId, playerId) => {
                    if (!editable) return;
                    if (usingAutoElenco) elencoAssign(slotId, playerId);
                    else assign(slotId, playerId, board);
                    setPlacementPlayerId(null);
                    setDetailPlayerId(null);
                    setPicker(null);
                    setSelectedSlotId(playerId ? slotId : null);
                  }}
                  onDrop={(sourceSlotId, targetSlotId, playerId) => {
                    if (!editable) return;
                    if (usingAutoElenco) elencoDrop(sourceSlotId, targetSlotId, playerId);
                    else dropOnSlot(sourceSlotId, targetSlotId, playerId, board);
                    setPlacementPlayerId(null);
                    setDetailPlayerId(null);
                    setPicker(null);
                    setSelectedSlotId(targetSlotId);
                  }}
                  onAddReserve={(slot) => {
                    if (!editable) return;
                    setSelectedSlotId(slot.id);
                    setDetailPlayerId(null);
                    setPlacementPlayerId(null);
                    setSlotQuery("");
                    // Slot vazio: "+" escala titular; ocupado: "+" adiciona reserva.
                    setPicker({ slot, mode: viewAssignments[slot.id] ? "reserve" : "starter" });
                  }}
                />
                )}
              </div>

              <TeamProfileMap
                formationId={activeFormationId}
                assignments={viewAssignments}
                playersById={lookupById}
              />
            </div>

            {unslottedReserveIds.length ? (
              <ReserveBench
                playerIds={unslottedReserveIds}
                playersById={lookupById}
                labels={reserveLabels}
                placementPlayerId={editable ? placementPlayerId : null}
                editable={editable}
                onPlace={(playerId) => {
                  setPicker(null);
                  setDetailPlayerId(null);
                  setPlacementPlayerId((current) => (current === playerId ? null : playerId));
                }}
                onSelect={(playerId) => {
                  setSelectedSlotId(null);
                  setPicker(null);
                  setDetailPlayerId(playerId);
                }}
              />
            ) : null}

            {mode === "elenco" && !selectedClub ? null : <PositionAnalysis lines={lines} />}

            {isPrevios && selectedClub && orderedStarters.length ? (
              <PreviosSimilarSection league={prevLeague} season={prevSeason} starters={orderedStarters} />
            ) : null}
          </section>

          <aside className="shadow-side">
            {picker ? (
              <article className="player-card shadow-slot-picker">
                <div className="profile-card-head">
                  <h3 className="section-label">
                    {picker.mode === "reserve" ? "Reserva" : "Titular"} · {picker.slot.label}
                  </h3>
                  <button
                    type="button"
                    className="shadow-link-btn"
                    onClick={() => {
                      setPicker(null);
                      setSelectedSlotId(null);
                    }}
                  >
                    Fechar
                  </button>
                </div>
                <input
                  className="shadow-slot-search"
                  type="search"
                  value={slotQuery}
                  placeholder="Buscar em toda a base: nome, clube ou série…"
                  aria-label="Buscar atleta em toda a base do site"
                  autoFocus
                  onChange={(event) => setSlotQuery(event.target.value)}
                />
                {excludeCandidates.length ? (
                  <ul className="shadow-slot-picker-remove">
                    {excludeCandidates.map((player) => (
                      <li key={`remove-${player.player_id}`}>
                        <button
                          type="button"
                          className="shadow-slot-picker-remove-item"
                          onClick={() => {
                            if (mode === "elenco") {
                              elencoExclude(player.player_id);
                            } else {
                              removeFromSquad(player.player_id, board);
                            }
                            setSlotQuery("");
                            setPicker(null);
                            setSelectedSlotId(null);
                          }}
                        >
                          <span>
                            <strong>Remover {player.name}</strong>
                            <em>
                              {mode === "elenco"
                                ? "Oculta do elenco escalado desta sessão"
                                : "Tira do time sombra"}
                            </em>
                          </span>
                          <i className="fa-solid fa-user-minus" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="shadow-slot-picker-hint">
                  {slotQuery.trim().length >= 2
                    ? `${slotCandidates.length >= 120 ? "120+" : slotCandidates.length} resultado(s) em toda a base`
                    : `Sugestões para ${picker.slot.label} · digite para buscar em toda a base`}
                </p>
                {slotCandidates.length ? (
                  <ul className="shadow-slot-picker-list">
                    {slotCandidates.map((player) => (
                      <li key={player.player_id}>
                        <button
                          type="button"
                          className="shadow-slot-picker-item"
                          onClick={() => {
                            if (picker.mode === "reserve") {
                              if (usingAutoElenco) elencoReserveAdd(picker.slot.id, player.player_id);
                              else reserve(player.player_id, board, picker.slot.id);
                            } else if (usingAutoElenco) {
                              elencoAssign(picker.slot.id, player.player_id);
                            } else {
                              assign(picker.slot.id, player.player_id, board);
                            }
                            setPicker(null);
                            setSelectedSlotId(picker.slot.id);
                          }}
                        >
                          <PlayerPhoto
                            className="shadow-slot-picker-photo"
                            src={player.transfermarkt?.photo}
                            alt=""
                            loading="lazy"
                            fallback={<span className="shadow-slot-picker-photo">{playerInitials(player.name)}</span>}
                          />
                          <span className="shadow-slot-picker-copy">
                            <strong>{player.name}</strong>
                            <em>
                              <ClubLogo club={player.club} size={13} /> {player.club} · {player.position}
                            </em>
                            <small>
                              {player.profile} · {numberFormat.format(player.minutes)} min
                              {(() => {
                                const extra = "alsoIn" in player ? (player as { alsoIn?: unknown[] }).alsoIn?.length ?? 0 : 0;
                                const competitions = player.compiledFrom?.length ?? 1 + extra;
                                return competitions > 1 ? ` · ${competitions} competições no ano` : "";
                              })()}
                            </small>
                          </span>
                          <span className="shadow-slot-picker-rating tabular">
                            {ratingToLetterGrade(player.rating)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="shadow-roster-empty">
                    {pendingCount > 0
                      ? "Carregando base de atletas…"
                      : slotQuery.trim().length >= 2
                        ? "Nenhum atleta encontrado na base."
                        : "Nenhum atleta disponível para esta posição."}
                  </p>
                )}
              </article>
            ) : selectedPlayer ? (
              <PlayerDetailCard
                player={selectedPlayer}
                slotLabel={
                  formation.slots.find((s) => s.id === selectedSlotId)?.label ??
                  reserveLabels.get(selectedPlayer.player_id) ??
                  null
                }
                role={selectedSlotId ? "titular" : reserveSlotOf.has(selectedPlayer.player_id) ? "reserva" : null}
                profileHref={scoutPath(
                  `/${selectedPlayer.sourceLeague}/posicao/${selectedPlayer.position_family}?atleta=${selectedPlayer.player_id}${
                    isPrevios && prevSeason !== CURRENT_SEASON ? `&temporada=${prevSeason}` : ""
                  }`,
                )}
                showShadowMenu={!isPrevios}
                onClose={() => {
                  setSelectedSlotId(null);
                  setDetailPlayerId(null);
                }}
                onReplace={
                  mode === "elenco" && selectedSlotId
                    ? () => {
                        const slot = formation.slots.find((item) => item.id === selectedSlotId);
                        if (!slot) return;
                        setSlotQuery("");
                        setDetailPlayerId(null);
                        setPicker({ slot, mode: "starter" });
                      }
                    : undefined
                }
                onRemove={
                  mode === "elenco" && selectedSlotId
                    ? () => {
                        elencoAssign(selectedSlotId, null);
                        setSelectedSlotId(null);
                        setDetailPlayerId(null);
                      }
                    : undefined
                }
                onPromote={
                  editable && !selectedSlotId && reserveSlotOf.has(selectedPlayer.player_id)
                    ? () => {
                        const slotId = reserveSlotOf.get(selectedPlayer.player_id)!;
                        if (usingAutoElenco) elencoDrop(null, slotId, selectedPlayer.player_id);
                        else dropOnSlot(null, slotId, selectedPlayer.player_id, board);
                        setDetailPlayerId(null);
                        setSelectedSlotId(slotId);
                      }
                    : undefined
                }
              />
            ) : null}

            <article className="player-card shadow-roster-card">
              <div className="shadow-roster-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={panelTab === "squad"}
                  className={panelTab === "squad" ? "active" : ""}
                  onClick={() => setPanelTab("squad")}
                >
                  {rosterLabel} ({squadPlayers.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={panelTab === "watch"}
                  className={panelTab === "watch" ? "active" : ""}
                  onClick={() => setPanelTab("watch")}
                >
                  Observação ({watchPlayers.length})
                </button>
              </div>

              <div className="shadow-roster-body">
                {panelTab === "squad" ? (
                  squadPlayers.length ? (
                    <ul className="shadow-roster-list">
                      {squadPlayers.map((player) => (
                        <li key={player.player_id}>
                          <ShadowPlayerRow
                            player={player}
                            profileLabel={player.profile}
                            profileSeason={isPrevios ? prevSeason : undefined}
                            draggable={editable}
                            onRemove={
                              editable
                                ? mode === "elenco"
                                  ? () => elencoExclude(player.player_id)
                                  : () => removeFromSquad(player.player_id, board)
                                : undefined
                            }
                          />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="shadow-roster-empty">
                      {pendingCount > 0
                        ? "Carregando atletas…"
                        : mode === "elenco"
                          ? "Busque um clube para ver o elenco completo, já escalado por posição."
                        : (
                          <>
                            Nenhum atleta neste time. Clique numa vaga do campo ou abra{" "}
                            <a href={scoutPath(href("/posicao/zagueiros"))} target="_blank" rel="noopener noreferrer">Posições</a>{" "}
                            e{" "}
                            <a href={scoutPath(href("/filtros"))} target="_blank" rel="noopener noreferrer">Filtros</a>{" "}
                            para adicionar pelo perfil.
                          </>
                        )}
                    </p>
                  )
                ) : watchPlayers.length ? (
                  <ul className="shadow-roster-list">
                    {watchPlayers.map((player) => (
                      <li key={player.player_id}>
                        <ShadowPlayerRow
                          player={player}
                          profileLabel={player.profile}
                          profileSeason={isPrevios ? prevSeason : undefined}
                          onRemove={() => removeFromWatchlist(player.player_id)}
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="shadow-roster-empty">
                    Lista vazia. Adicione atletas para acompanhar sem escalar.
                  </p>
                )}
              </div>
            </article>
          </aside>
        </div>
      </div>
    </div>
  );
}

const ageFormat = (birthYear: number | null | undefined) =>
  birthYear ? `${new Date().getFullYear() - birthYear} anos` : "—";

/** Card do atleta selecionado (titular ou reserva) na coluna lateral. */
function PlayerDetailCard({
  player,
  slotLabel,
  role,
  profileHref,
  showShadowMenu,
  onClose,
  onReplace,
  onRemove,
  onPromote,
}: {
  player: SquadPlayer;
  slotLabel: string | null;
  role: "titular" | "reserva" | null;
  profileHref: string;
  showShadowMenu: boolean;
  onClose: () => void;
  onReplace?: () => void;
  onRemove?: () => void;
  onPromote?: () => void;
}) {
  const letter = ratingToLetterGrade(player.rating);
  const tm = player.transfermarkt;
  const competitions = player.compiledFrom ?? [];
  const facts = [
    { label: "Minutos", value: numberFormat.format(player.minutes) },
    { label: "Gols", value: String(player.goals ?? 0) },
    { label: "Assist.", value: String(player.assists ?? 0) },
    { label: "Idade", value: ageFormat(player.birth_year) },
    { label: "Altura", value: player.height ? `${(player.height / 100).toFixed(2).replace(".", ",")} m` : "—" },
    { label: "Valor", value: tm?.market_value ?? "—" },
  ];
  return (
    <article className="player-card shadow-detail-card" style={tierVars(gradeTier(letter))}>
      <header className="shadow-detail-head">
        <span className="shadow-detail-slot">
          {slotLabel ?? "Atleta"}
          {role ? <em>{role}</em> : null}
        </span>
        <button type="button" className="shadow-detail-close" aria-label="Fechar" onClick={onClose}>
          <i className="fa-solid fa-xmark" aria-hidden="true" />
        </button>
      </header>

      <div className="shadow-detail-hero">
        <span className="shadow-detail-photo">
          <PlayerPhoto
            src={tm?.photo}
            alt=""
            fallback={<span className="shadow-detail-initials">{playerInitials(player.name)}</span>}
          />
        </span>
        <div className="shadow-detail-id">
          <h4 title={player.name}>{player.name}</h4>
          <p className="shadow-detail-club">
            <ClubLogo club={player.club} size={14} />
            <span>{player.club}</span>
          </p>
          <p className="shadow-detail-position">{player.position}</p>
        </div>
        <span className="shadow-detail-grade tabular" aria-label={`Nota ${letter}`}>
          {letter}
        </span>
      </div>

      <div className="shadow-detail-chips">
        {player.profile ? <span className="shadow-detail-chip is-profile">{player.profile}</span> : null}
        <span className="shadow-detail-chip">
          <i className="fa-solid fa-shoe-prints" aria-hidden="true" /> Pé {formatDominantFoot(player.foot)}
        </span>
        {player.nationality ? <span className="shadow-detail-chip">{player.nationality}</span> : null}
      </div>

      <dl className="shadow-detail-facts">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd className="tabular">{fact.value}</dd>
          </div>
        ))}
      </dl>

      {competitions.length > 1 ? (
        <div className="shadow-detail-compiled">
          <span className="shadow-detail-compiled-label">Compilado do ano · ponderado por minutos</span>
          <ul>
            {competitions.map((row) => {
              const share = player.minutes ? Math.round((row.minutes / player.minutes) * 100) : 0;
              return (
                <li key={`${row.league}-${row.player_id}`}>
                  <span className="shadow-detail-compiled-name">
                    {getLeague(row.league)?.name ?? row.league}
                    <em>{row.club !== player.club ? ` · ${row.club}` : ""}</em>
                  </span>
                  <span className="shadow-detail-compiled-bar" aria-hidden="true">
                    <i style={{ width: `${share}%` }} />
                  </span>
                  <span className="shadow-detail-compiled-min tabular">{numberFormat.format(row.minutes)}′</span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="shadow-detail-actions">
        <a className="shadow-detail-btn is-primary" href={profileHref} target="_blank" rel="noopener noreferrer">
          <i className="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" /> Ver perfil
        </a>
        {onPromote ? (
          <button type="button" className="shadow-detail-btn" onClick={onPromote}>
            <i className="fa-solid fa-arrow-up" aria-hidden="true" /> Titular
          </button>
        ) : null}
        {onReplace ? (
          <button type="button" className="shadow-detail-btn" onClick={onReplace}>
            <i className="fa-solid fa-right-left" aria-hidden="true" /> Substituir
          </button>
        ) : null}
        {onRemove ? (
          <button type="button" className="shadow-detail-btn is-danger" onClick={onRemove}>
            <i className="fa-solid fa-user-minus" aria-hidden="true" /> Remover
          </button>
        ) : null}
        {showShadowMenu ? <AddToShadowMenu playerId={player.player_id} family={player.position_family} /> : null}
      </div>
    </article>
  );
}

type SimilarTarget = LeagueId | "estaduais";

const SIMILAR_TARGETS: { id: SimilarTarget; name: string }[] = [
  ...BRASILEIRAO_LEAGUES.map((league) => ({ id: league.id as SimilarTarget, name: league.name })),
  { id: "estaduais", name: "Estaduais" },
];

/** Card duplo dos Elencos Prévios: escolhe a competição e lista o top 5 similar de cada titular. */
function PreviosSimilarSection({
  league,
  season,
  starters,
}: {
  league: LeagueId;
  season: string;
  starters: { player: SquadPlayer; slot: string }[];
}) {
  const [target, setTarget] = useState<SimilarTarget | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [results, setResults] = useState<Record<string, SimilarPlayerHit[]>>({});
  const reqRef = useRef(0);

  async function choose(to: SimilarTarget) {
    setTarget(to);
    setLoading(true);
    setFailed(false);
    const req = ++reqRef.current;
    try {
      const entries = await Promise.all(
        starters.map(async ({ player }) => {
          const params = new URLSearchParams({
            from: league,
            to,
            playerId: player.player_id,
            family: player.position_family,
            limit: "5",
          });
          if (season !== CURRENT_SEASON) params.set("season", season);
          const res = await fetch(`${BASE_PATH}/api/similar?${params.toString()}`);
          if (!res.ok) return [player.player_id, []] as const;
          const data = (await res.json()) as { matches?: SimilarPlayerHit[] };
          return [player.player_id, data.matches ?? []] as const;
        }),
      );
      if (reqRef.current !== req) return;
      setResults(Object.fromEntries(entries));
    } catch {
      if (reqRef.current === req) setFailed(true);
    } finally {
      if (reqRef.current === req) setLoading(false);
    }
  }

  const targetName =
    target === "estaduais" ? "Estaduais" : (getLeague(target ?? "")?.name ?? "");

  return (
    <>
      <article className="player-card previos-similar-pick">
        <div className="profile-card-head">
          <h3 className="section-label">Atletas similares</h3>
          <span className="previos-similar-note">top 5 por titular</span>
        </div>
        <p className="previos-similar-hint">
          Em qual competição buscar atletas parecidos com os titulares de {season}?
        </p>
        <div className="shadow-formation-chips previos-similar-leagues">
          {SIMILAR_TARGETS.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`shadow-formation-chip${target === option.id ? " active" : ""}`}
              aria-pressed={target === option.id}
              onClick={() => void choose(option.id)}
            >
              {option.name}
            </button>
          ))}
        </div>
      </article>

      {target ? (
        <article className="player-card previos-similar-results" aria-live="polite">
          <div className="profile-card-head">
            <h3 className="section-label">Top 5 por titular · {targetName}</h3>
            <span className="previos-similar-note">percentis de ações certas por 90</span>
          </div>
          {loading ? (
            <p className="previos-similar-hint">Calculando similares em {targetName}…</p>
          ) : failed ? (
            <p className="previos-similar-hint">
              Não foi possível calcular agora — toque na competição para tentar de novo.
            </p>
          ) : (
            <div className="previos-similar-groups">
              {starters.map(({ player, slot }) => {
                const hits = results[player.player_id] ?? [];
                return (
                  <section key={player.player_id} className="previos-similar-group">
                    <header className="previos-similar-starter">
                      <span className="previos-similar-slot">{slot}</span>
                      <div className="previos-similar-starter-copy">
                        <strong>{player.name}</strong>
                        <em>
                          {player.club} · {player.position} · {player.profile}
                        </em>
                      </div>
                    </header>
                    {hits.length ? (
                      <ul className="previos-similar-hits">
                        {hits.map((hit, index) => (
                          <li key={hit.player_id}>
                            <a
                              className="previos-similar-hit"
                              href={scoutPath(
                                leaguePath(
                                  hit.league ?? (target === "estaduais" ? "est-nv1" : target),
                                  `/posicao/${player.position_family}?atleta=${encodeURIComponent(hit.player_id)}`,
                                ),
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <span className="previos-similar-rank tabular">{index + 1}</span>
                              <PlayerPhoto
                                className="previos-similar-photo"
                                src={hit.photo}
                                alt=""
                                fallback={
                                  <span className="previos-similar-photo previos-similar-fallback">
                                    {playerInitials(hit.name)}
                                  </span>
                                }
                              />
                              <span className="previos-similar-copy">
                                <strong>{hit.name}</strong>
                                <em>
                                  <ClubLogo club={hit.club} size={13} /> {hit.club} · {hit.profile}
                                </em>
                              </span>
                              <span className="previos-similar-score tabular">{hit.similarity}%</span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="previos-similar-empty">Sem atletas com minutos suficientes nessa posição.</p>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </article>
      ) : null}
    </>
  );
}
