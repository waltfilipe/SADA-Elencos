import "server-only";

import { LATAM_ORIGIN } from "./sites";
import type { LeagueId } from "./leagues";
import type { PlayerSearchRow } from "./types";

/**
 * Ligas da América Latina: as linhas vêm do site latam (mesmo formato de
 * /api/search-rows daqui), sem cópia dos dados neste repositório. Caminhos
 * relativos (foto SofaScore em /photos/…) viram URL absoluta do site latam.
 */

const REVALIDATE_SECONDS = 6 * 3600;

/** Cabeçalho de cache na borda da Vercel para as respostas que repassam o latam. */
export const LATAM_CACHE_HEADERS: HeadersInit = {
  "Cache-Control": "public, max-age=300, s-maxage=21600, stale-while-revalidate=86400",
};

function absolute(value: unknown): unknown {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//")
    ? `${LATAM_ORIGIN}${value}`
    : value;
}

function absolutizeRow(row: PlayerSearchRow): PlayerSearchRow {
  const out = { ...row } as PlayerSearchRow & { photo?: unknown };
  if ("photo" in out) out.photo = absolute(out.photo);
  if (row.transfermarkt) {
    out.transfermarkt = { ...row.transfermarkt, photo: absolute(row.transfermarkt.photo) as string | null };
  }
  return out;
}

async function latamJson<T>(path: string): Promise<T> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetch(`${LATAM_ORIGIN}${path}`, { next: { revalidate: REVALIDATE_SECONDS } });
      if (!res.ok) throw new Error(`latam ${res.status}`);
      return (await res.json()) as T;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

export async function fetchLatamSquadRows(league: LeagueId): Promise<PlayerSearchRow[]> {
  const data = await latamJson<{ players?: PlayerSearchRow[] }>(
    `/api/search-rows?league=${encodeURIComponent(league)}&slim=1`,
  );
  return (data.players ?? []).map(absolutizeRow);
}

export type ClubIndexEntry = { leagueId: LeagueId; club: string; count: number };

export async function fetchLatamClubIndex(): Promise<ClubIndexEntry[]> {
  try {
    const data = await latamJson<{ clubs?: ClubIndexEntry[] }>("/api/club-index");
    return data.clubs ?? [];
  } catch {
    return [];
  }
}
