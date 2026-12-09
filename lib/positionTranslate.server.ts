import "server-only";

import {
  buildCertosModel,
  certosFeaturesForLabel,
  percentileInPool,
  rankCrossLeagueSimilarity,
  rawCertos,
} from "@/lib/crossLeagueSimilarity";
import {
  AT_ARCHETYPE_META,
  EX_ARCHETYPE_META,
  LAT_ARCHETYPE_META,
  MC_ARCHETYPE_META,
  ZAG_ARCHETYPE_META,
} from "@/lib/clusterMeta";
import { archetypeClusterSlug, profileAccent } from "@/lib/profileShares";
import { statSectionsForFamily } from "@/lib/aspectStatSections";
import { getFamilyPlayers, getPlayerProfile } from "@/lib/data.server";
import type { LeagueId } from "@/lib/leagues";
import type { PlayerProfile, PositionFamily } from "@/lib/types";

export type PositionViewMetric = {
  /** "Cruzamentos · certos/90" — feature id do modelo. */
  label: string;
  /** Valor bruto por 90 do atleta (formato de exibição já truncado). */
  value: number;
  /** Percentil do valor dentro da pool da família alvo da própria liga. */
  percentile: number;
};

export type PositionViewSection = {
  title: string;
  items: PositionViewMetric[];
};

export type PositionViewSimilar = {
  name: string;
  club: string;
  profile: string;
  similarity: number;
};

/** Linha pronta para o SectionRadar (mesmo shape do relatório nativo). */
export type PositionViewScore = {
  title: string;
  tone: string;
  score: number;
  color?: string;
  display?: string;
};

export type PositionView = {
  family: PositionFamily;
  poolSize: number;
  /** Cobertura: fração das métricas da família alvo em que o atleta tem dado. */
  coverage: number;
  /** Perfil estimado dentro da família alvo (arquétipo dominante estimado). */
  estimatedProfile: string | null;
  /** Radar "Perfil estatístico" recalculado na pool da família alvo. */
  statScores: PositionViewScore[];
  /** Radar "Perfil": shares por arquétipo ponderados pelos mais parecidos. */
  profileScores: PositionViewScore[];
  sections: PositionViewSection[];
  similar: PositionViewSimilar[];
};

const FAMILY_LABEL: Record<PositionFamily, string> = {
  zagueiros: "zagueiros",
  laterais: "laterais",
  "meio-campistas": "meio-campistas",
  extremos: "extremos",
  atacantes: "atacantes",
};

/** Arquétipos da família (sem "Híbrido"), na ordem do meta. */
const FAMILY_ARCHETYPES: Record<PositionFamily, { archetype: string; tone: string }[]> = {
  zagueiros: ZAG_ARCHETYPE_META.map((m) => ({ archetype: m.archetype, tone: m.tone })),
  laterais: LAT_ARCHETYPE_META.filter((m) => m.archetype !== "Híbrido").map((m) => ({
    archetype: m.archetype,
    tone: m.tone,
  })),
  "meio-campistas": MC_ARCHETYPE_META.filter((m) => m.archetype !== "Híbrido").map((m) => ({
    archetype: m.archetype,
    tone: m.tone,
  })),
  extremos: EX_ARCHETYPE_META.filter((m) => m.archetype !== "Híbrido").map((m) => ({
    archetype: m.archetype,
    tone: m.tone,
  })),
  atacantes: AT_ARCHETYPE_META.filter((m) => m.archetype !== "Híbrido").map((m) => ({
    archetype: m.archetype,
    tone: m.tone,
  })),
};

/**
 * Mesma estatística com nome diferente entre os dossiês das famílias (ex.:
 * "Aéreo" do zagueiro = "Duelos Aéreos" dos demais). Sem isso, o atleta fora
 * da posição perde blocos inteiros do radar.
 */
type FeatureAlias = {
  id: string;
  /** "Gols e xG" e "Pré Assistências e xA" são totais da temporada; o resto é por 90. */
  scale?: "per90ToTotal" | "totalToPer90";
};

const FEATURE_ALIASES: Record<string, FeatureAlias[]> = {
  "Aéreo · volume/90": [{ id: "Duelos Aéreos · volume/90" }],
  "Aéreo · eficiência": [{ id: "Duelos Aéreos · eficiência" }],
  "Duelos Aéreos · volume/90": [{ id: "Aéreo · volume/90" }],
  "Duelos Aéreos · eficiência": [{ id: "Aéreo · eficiência" }],
  "Recuperações · volume/90": [{ id: "Ações Defensivas e Recuperações · Recuperações" }],
  "Ações Defensivas e Recuperações · Recuperações": [{ id: "Recuperações · volume/90" }],
  "Progressão · Conduções Progressivas": [{ id: "Conduções Progressivas · volume/90" }],
  "Conduções Progressivas · volume/90": [{ id: "Progressão · Conduções Progressivas" }],
  "Ofensividade · Ações Ofensivas": [{ id: "Ações Terminais · Ações Ofensivas" }],
  "Ofensividade · Toques na Área": [{ id: "Ações Terminais · Toques na Área" }],
  "Ações Terminais · Ações Ofensivas": [{ id: "Ofensividade · Ações Ofensivas" }],
  "Ações Terminais · Toques na Área": [{ id: "Ofensividade · Toques na Área" }],
  "Finalizações · xG": [{ id: "Gols e xG · xG", scale: "totalToPer90" }],
  "Gols e xG · xG": [{ id: "Finalizações · xG", scale: "per90ToTotal" }],
  "Pré Assistências e xA · xA": [{ id: "Gols e xG · xA" }],
};

/** Valor da feature no dossiê do atleta, com aliases e derivados do resumo. */
function translatedValue(player: PlayerProfile, featureId: string): number | null {
  const direct = rawCertos(player, featureId);
  if (direct != null) return direct;
  for (const alias of FEATURE_ALIASES[featureId] ?? []) {
    const value = rawCertos(player, alias.id);
    if (value == null) continue;
    if (!alias.scale) return value;
    if (!player.minutes) continue;
    return alias.scale === "totalToPer90" ? (value * 90) / player.minutes : (value * player.minutes) / 90;
  }
  // Gols da temporada (total, como no card "Gols e xG") vêm do resumo.
  if (featureId === "Gols e xG · Gols") return player.goals ?? 0;
  return null;
}

/**
 * Tradução de posição: pontua o atleta contra a pool da família alvo na
 * própria liga dele — mesma régua do dossiê, família diferente. Métricas que
 * o dossiê dele não coleta simplesmente não aparecem (cobertura sinaliza).
 */
export function positionViewFor(
  playerId: string,
  league: LeagueId | undefined,
  targetFamily: PositionFamily,
  season?: string,
): PositionView | null {
  const source = getPlayerProfile(playerId, league, season);
  if (!source || source.position_family === targetFamily) return null;
  const pool = getFamilyPlayers(targetFamily, league, season).filter(
    (player) => player.minutes >= 300,
  );
  if (pool.length < 10) return null;

  const { featureIds } = buildCertosModel(targetFamily, pool);
  if (!featureIds.length) return null;

  // Percentil de cada feature do atleta dentro da pool alvo + score por
  // seção (média — mesmo cálculo do radar "Perfil estatístico" nativo).
  // As features vêm da POOL (vocabulário da família alvo); o valor do atleta
  // sai do próprio dossiê ou de um card equivalente da família dele (aliases).
  const poolFeatures = (labels: string[]) => {
    const ids = new Set<string>();
    for (const label of labels) {
      if (label === "Eficiência Defensiva") continue;
      for (const player of pool) {
        for (const feature of certosFeaturesForLabel(player, label)) ids.add(`${label} · ${feature.key}`);
      }
    }
    return [...ids].sort();
  };
  const poolValuesCache = new Map<string, number[]>();
  const poolValues = (featureId: string) => {
    let values = poolValuesCache.get(featureId);
    if (!values) {
      values = pool
        .map((player) => translatedValue(player, featureId))
        .filter((value): value is number => value != null);
      poolValuesCache.set(featureId, values);
    }
    return values;
  };

  const targetSections = statSectionsForFamily(targetFamily).map((section) => ({
    section,
    featureIds: poolFeatures(section.labels),
  }));

  const sections: PositionViewSection[] = [];
  const statScores: (PositionViewScore & { estimated?: boolean })[] = [];
  for (const { section, featureIds: sectionFeatures } of targetSections) {
    const items: PositionViewMetric[] = [];
    for (const featureId of sectionFeatures) {
      const value = translatedValue(source, featureId);
      if (value == null) continue;
      const values = poolValues(featureId);
      if (values.length < 10) continue;
      items.push({
        label: featureId,
        value,
        percentile: Math.round(percentileInPool(value, values)),
      });
    }
    if (items.length) {
      const score = Math.round(items.reduce((sum, item) => sum + item.percentile, 0) / items.length);
      statScores.push({ title: section.title, tone: section.tone, score });
    } else {
      // Sem métrica comparável (ex.: zagueiro avaliado como ponta em
      // Ofensividade): o bloco é imputado pelos atletas da pool mais
      // parecidos com ele — marcado com "~" no radar.
      statScores.push({ title: section.title, tone: section.tone, score: -1, estimated: true });
    }
    // As mais fortes primeiro — é a "nova perspectiva" que interessa.
    items.sort((a, b) => b.percentile - a.percentile);
    if (items.length) sections.push({ title: section.title, items: items.slice(0, 4) });
  }

  const covered = featureIds.filter((fid) => translatedValue(source, fid) != null).length;
  const sharesById = new Map(
    pool.map((player) => [player.player_id, player.cluster?.shares as Record<string, number> | undefined]),
  );
  const similarHits = rankCrossLeagueSimilarity(source, pool, {
    limit: 8,
    targetFamily,
    sourcePool: pool,
  });
  const similar = similarHits.map((hit) => ({
    name: hit.name,
    club: hit.club,
    profile: hit.profile,
    similarity: hit.similarity,
    shares: sharesById.get(hit.player_id),
  }));

  // Imputação dos blocos sem métrica: média (ponderada pela similaridade)
  // do score que os mais parecidos têm naquele bloco dentro da pool.
  if (statScores.some((row) => row.estimated)) {
    const poolById = new Map(pool.map((player) => [player.player_id, player]));
    const hits = similarHits.filter((hit) => poolById.has(hit.player_id));
    for (const row of statScores) {
      if (!row.estimated) continue;
      const featureIdsOf = targetSections.find((entry) => entry.section.title === row.title)?.featureIds ?? [];
      let weighted = 0;
      let weights = 0;
      for (const hit of hits) {
        const player = poolById.get(hit.player_id)!;
        const pcts = featureIdsOf
          .map((fid) => {
            const value = translatedValue(player, fid);
            const values = poolValues(fid);
            return value != null && values.length >= 10 ? percentileInPool(value, values) : null;
          })
          .filter((value): value is number => value != null);
        if (!pcts.length) continue;
        const weight = Math.max(1, hit.similarity);
        weighted += (pcts.reduce((sum, value) => sum + value, 0) / pcts.length) * weight;
        weights += weight;
      }
      row.score = weights > 0 ? Math.round(weighted / weights) : 50;
      row.display = `~${row.score}`;
    }
  }

  // Radar "Perfil": shares dos arquétipos da família alvo, ponderados pela
  // similaridade dos jogadores mais parecidos da pool.
  const archetypes = FAMILY_ARCHETYPES[targetFamily] ?? [];
  const weightSum = similar.reduce((sum, hit) => sum + Math.max(0, hit.similarity), 0);
  const shareRows = archetypes.map((meta) => {
    const slug = archetypeClusterSlug(meta.archetype);
    const weighted = slug
      ? similar.reduce(
          (sum, hit) => sum + (hit.shares?.[slug] ?? 0) * Math.max(0, hit.similarity),
          0,
        )
      : 0;
    return {
      archetype: meta.archetype,
      tone: meta.tone,
      share: weightSum > 0 ? weighted / weightSum : 0,
    };
  });
  const profileScores: PositionViewScore[] = shareRows
    .sort((a, b) => b.share - a.share)
    .map((row) => ({
      title: row.archetype,
      tone: row.tone,
      score: Math.round(row.share),
      color: profileAccent(row.archetype),
      display: `${Math.round(row.share)}%`,
    }));

  return {
    family: targetFamily,
    poolSize: pool.length,
    coverage: featureIds.length ? covered / featureIds.length : 0,
    estimatedProfile: profileScores[0]?.title ?? similar[0]?.profile ?? null,
    statScores: statScores.map(({ estimated: _estimated, ...row }) => row),
    profileScores,
    sections,
    similar: similar.map(({ shares: _shares, ...hit }) => hit),
  };
}

export function familyLabel(family: PositionFamily): string {
  return FAMILY_LABEL[family] ?? family;
}
