"use client";

import { useEffect, useMemo, useState } from "react";
import { ClubLogo } from "@/components/ClubLogo";
import { Tooltip } from "@/components/ui/Tooltip";
import { SectionRadar, statProfileScores, type SectionScore } from "@/components/position/profile/PlayerReport";
import { usePlayerProfile } from "@/hooks/usePlayerProfileCache";
import { formatFoot } from "@/lib/feet";
import { BASE_PATH } from "@/lib/paths";
import { fetchPlayer } from "@/lib/api";
import { getLeague } from "@/lib/leagues";
import { profileAccent, sortedProfileShareRows } from "@/lib/profileShares";
import type { LeagueId } from "@/lib/leagues";
import type { PlayerSearchRow, PositionFamily } from "@/lib/types";

type PositionViewPayload = {
  statScores: SectionScore[];
  profileScores: SectionScore[];
  estimatedProfile: string | null;
  coverage: number;
};

const numberFormat = new Intl.NumberFormat("pt-BR");

function monthsRemaining(iso?: string | null): string {
  if (!iso) return "—";
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month) return "—";
  const end = new Date(year, month - 1, day || 1);
  const now = new Date();
  let months = (end.getFullYear() - now.getFullYear()) * 12 + (end.getMonth() - now.getMonth());
  if (end.getDate() < now.getDate()) months -= 1;
  if (months < 0) return "Expirado";
  return `${months} ${months === 1 ? "mês" : "meses"}`;
}

export function formatDominantFoot(foot: string | null | undefined): string {
  return formatFoot(foot) ?? "—";
}

function CompareColumn({ title, player }: { title: string; player: PlayerSearchRow | null }) {
  return (
    <div className="shadow-mini-compare-col">
      <span className="shadow-mini-report-section-label">{title}</span>
      {player ? (
        <>
          <strong className="shadow-mini-compare-name">{player.name}</strong>
          <span className="shadow-mini-compare-meta">{player.profile}</span>
          <span className="shadow-mini-compare-foot">
            {numberFormat.format(player.minutes)} min · Pé {formatDominantFoot(player.foot)}
          </span>
        </>
      ) : (
        <span className="shadow-mini-compare-empty">Sem titular nesta vaga</span>
      )}
    </div>
  );
}

type CompiledLike = PlayerSearchRow & {
  compiledFrom?: { player_id: string; league: LeagueId; minutes: number; position_family: PositionFamily }[];
};

type RadarSource = { playerId: string; league?: LeagueId; family: PositionFamily; minutes: number };
type RadarRow = { minutes: number; statScores: SectionScore[]; profileScores: SectionScore[] } | null;

const radarCache = new Map<string, Promise<RadarRow>>();

/** Radar de uma linha (competição) já expresso na família alvo. */
function radarFor(source: RadarSource, family: PositionFamily, season?: string): Promise<RadarRow> {
  const key = `${source.league ?? ""}:${season ?? ""}:${source.playerId}:${family}`;
  const cached = radarCache.get(key);
  if (cached) return cached;
  const request: Promise<RadarRow> =
    source.family === family
      ? fetchPlayer(source.playerId, source.league, season).then((profile) => ({
          minutes: source.minutes,
          statScores: statProfileScores(profile),
          profileScores: sortedProfileShareRows(profile).map((row) => ({
            title: row.label,
            tone: row.tone,
            score: Math.round(row.share),
            color: profileAccent(row.label),
          })),
        }))
      : fetch(
          `${BASE_PATH}/api/position-view?playerId=${encodeURIComponent(source.playerId)}&family=${family}${source.league ? `&league=${source.league}` : ""}${season ? `&season=${season}` : ""}`,
        )
          .then((res) => (res.ok ? (res.json() as Promise<PositionViewPayload>) : null))
          .then((view) =>
            view ? { minutes: source.minutes, statScores: view.statScores, profileScores: view.profileScores } : null,
          );
  const safe = request.catch(() => null);
  radarCache.set(key, safe);
  return safe;
}

/** Média ponderada por minutos, bloco a bloco (ordem do primeiro radar). */
function blendRadars(rows: RadarRow[]): { statScores: SectionScore[]; profileScores: SectionScore[] } {
  const valid = rows.filter((row): row is NonNullable<RadarRow> => Boolean(row));
  const mix = (pick: (row: NonNullable<RadarRow>) => SectionScore[], percent: boolean) => {
    const order: SectionScore[] = [];
    const acc = new Map<string, { sum: number; weight: number; estimated: boolean }>();
    for (const row of valid) {
      const weight = Math.max(1, row.minutes);
      for (const score of pick(row)) {
        if (!acc.has(score.title)) {
          order.push(score);
          acc.set(score.title, { sum: 0, weight: 0, estimated: true });
        }
        const entry = acc.get(score.title)!;
        entry.sum += score.score * weight;
        entry.weight += weight;
        if (!score.display?.startsWith("~")) entry.estimated = false;
      }
    }
    const out = order.map((score) => {
      const entry = acc.get(score.title)!;
      const value = Math.round(entry.sum / entry.weight);
      return {
        ...score,
        score: value,
        display: percent ? `${value}%` : entry.estimated ? `~${value}` : undefined,
      };
    });
    return percent ? out.sort((a, b) => b.score - a.score) : out;
  };
  return { statScores: mix((row) => row.statScores, false), profileScores: mix((row) => row.profileScores, true) };
}

/** Tooltip do atleta no campinho: infos gerais + radar de perfil e radar estatístico (sem notas/letras). */
export function ShadowPlayerMiniReport({
  player,
  compareWith,
  compareLabel = "Time sombra",
  profileLeague,
  profileSeason,
  viewAs,
  viewAsLabel,
}: {
  player: PlayerSearchRow;
  /** Titular do outro time na mesma vaga (usado no time próprio). */
  compareWith?: PlayerSearchRow | null;
  compareLabel?: string;
  profileLeague?: LeagueId;
  /** Temporada do dossiê — obrigatória nos prévios (player_id é posicional
   *  por ano; sem ela a busca cai na temporada atual e o radar some/errado). */
  profileSeason?: string;
  /** Família primária do slot — diferente da do atleta, os radares são
   *  recalculados na pool dela ("como ponta" para um lateral, por ex.). */
  viewAs?: PositionFamily;
  viewAsLabel?: string;
}) {
  const league = profileLeague ?? player.sourceLeague;
  const { profile, loading } = usePlayerProfile(player.player_id, true, league, profileSeason);
  const tm = player.transfermarkt ?? profile?.transfermarkt;

  // Compilado do ano: cada competição vira um radar na família alvo e os
  // radares são mesclados pelos minutos jogados em cada uma.
  const compiled = (player as CompiledLike).compiledFrom;
  const targetFamily: PositionFamily = viewAs ?? player.position_family;
  const sources = useMemo<RadarSource[]>(
    () =>
      compiled && compiled.length > 1
        ? compiled.map((row) => ({
            playerId: row.player_id,
            league: row.league,
            family: row.position_family,
            minutes: row.minutes,
          }))
        : [
            {
              playerId: player.player_id,
              league: league ?? player.sourceLeague,
              family: player.position_family,
              minutes: player.minutes,
            },
          ],
    [compiled, player.player_id, player.position_family, player.minutes, player.sourceLeague, league],
  );
  const sourcesKey = sources.map((row) => `${row.league}:${row.playerId}`).join("|");
  const translated = sources.some((row) => row.family !== targetFamily);
  const [blend, setBlend] = useState<{ statScores: SectionScore[]; profileScores: SectionScore[] } | null>(null);
  const [blendLoading, setBlendLoading] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setBlend(null);
    setBlendLoading(true);
    Promise.all(sources.map((source) => radarFor(source, targetFamily, profileSeason)))
      .then((rows) => {
        if (cancelled) return;
        setBlend(blendRadars(rows));
        setBlendLoading(false);
      })
      .catch(() => {
        if (!cancelled) setBlendLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // sourcesKey cobre a identidade das fontes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourcesKey, targetFamily, profileSeason]);

  const useView = translated && Boolean(blend?.statScores.length);
  const profileScores = useMemo<SectionScore[]>(() => {
    if (blend?.profileScores.length) return blend.profileScores;
    if (!profile) return [];
    return sortedProfileShareRows(profile).map((row) => ({
      title: row.label,
      tone: row.tone,
      score: Math.round(row.share),
      color: profileAccent(row.label),
      display: `${Math.round(row.share)}%`,
    }));
  }, [blend, profile]);
  const statScores = useMemo<SectionScore[]>(
    () => (blend?.statScores.length ? blend.statScores : profile ? statProfileScores(profile) : []),
    [blend, profile],
  );
  const viewLoading = blendLoading;

  const birthYear = player.birth_year ?? profile?.birth_year;
  const height = player.height ?? profile?.height;
  const facts = [
    { label: "Minutos", value: numberFormat.format(player.minutes) },
    { label: "Idade", value: birthYear ? `${new Date().getFullYear() - birthYear} anos` : "—" },
    { label: "Altura", value: height ? `${(height / 100).toFixed(2).replace(".", ",")} m` : "—" },
    { label: "Pé", value: formatDominantFoot(player.foot ?? profile?.foot) },
    { label: "Contrato", value: monthsRemaining(tm?.contract_until) },
    { label: "Valor", value: tm?.market_value ?? "—" },
  ];

  const competitions =
    compiled && compiled.length > 1
      ? compiled
          .map((row) => `${getLeague(row.league)?.name ?? row.league} ${numberFormat.format(row.minutes)}′`)
          .join(" · ")
      : null;

  return (
    <div className="shadow-mini-report">
      <div className="shadow-mini-report-head">
        <strong>{player.name}</strong>
        <span className="shadow-mini-report-club">
          <ClubLogo club={player.club} size={14} />
          {player.club} · {player.position}
          {player.profile ? <em> · {player.profile}</em> : null}
        </span>
      </div>

      {competitions ? (
        <p className="shadow-mini-report-compiled">
          <i className="fa-solid fa-layer-group" aria-hidden="true" /> Compilado do ano · {competitions}
        </p>
      ) : null}

      <dl className="shadow-mini-facts">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>

      {profileScores.length >= 3 || statScores.length >= 3 ? (
        <div className="shadow-mini-radars stat-radar-card">
          {profileScores.length >= 3 ? (
            <figure>
              <figcaption className="shadow-mini-report-section-label">
                Perfil{useView && viewAsLabel ? ` · como ${viewAsLabel}` : ""}
              </figcaption>
              <SectionRadar scores={profileScores} variant="screen" shape="sectors" />
            </figure>
          ) : null}
          {statScores.length >= 3 ? (
            <figure>
              <figcaption className="shadow-mini-report-section-label">
                Perfil estatístico{useView && viewAsLabel ? ` · como ${viewAsLabel}` : ""}
              </figcaption>
              <SectionRadar scores={statScores} variant="screen" />
            </figure>
          ) : null}
        </div>
      ) : null}

      {useView && statScores.some((row) => row.display?.startsWith("~")) ? (
        <p className="shadow-mini-report-note">~ bloco estimado pelos atletas mais parecidos da posição</p>
      ) : null}

      {compareWith !== undefined ? (
        <div className="shadow-mini-compare">
          <CompareColumn title="Time próprio" player={player} />
          <CompareColumn title={compareLabel} player={compareWith} />
        </div>
      ) : null}

      {loading || viewLoading ? (
        <p className="shadow-mini-report-loading">Carregando radares…</p>
      ) : null}
    </div>
  );
}

export function ShadowPlayerTooltip({
  player,
  children,
  block,
  compareWith,
  profileLeague,
  profileSeason,
  viewAs,
  viewAsLabel,
}: {
  player: PlayerSearchRow;
  children: React.ReactNode;
  block?: boolean;
  compareWith?: PlayerSearchRow | null;
  profileLeague?: LeagueId;
  profileSeason?: string;
  viewAs?: PositionFamily;
  viewAsLabel?: string;
}) {
  return (
    <Tooltip
      content={
        <ShadowPlayerMiniReport
          player={player}
          compareWith={compareWith}
          profileLeague={profileLeague}
          profileSeason={profileSeason}
          viewAs={viewAs}
          viewAsLabel={viewAsLabel}
        />
      }
      block={block}
    >
      {children}
    </Tooltip>
  );
}
