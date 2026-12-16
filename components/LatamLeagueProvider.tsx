"use client";

import { LeagueProvider, type LeagueContextValue } from "@/components/LeagueProvider";
import { SiteProvider } from "@/components/SiteProvider";
import { getLeague, leaguePath } from "@/lib/leagues";
import { CURRENT_SEASON } from "@/lib/seasons";

/**
 * Quadros da América Latina (/latam/*): Liga Profesional como liga padrão
 * (payload, defaults de busca) e links de perfil com a liga no caminho —
 * `scoutPath` manda esses para o site latam.
 */
export function LatamLeagueProvider({ children }: { children: React.ReactNode }) {
  const info = getLeague("arg-primera")!;
  const value: LeagueContextValue = {
    leagueId: "arg-primera",
    href: (path: string) => leaguePath("arg-primera", path),
    heatmaps: false,
    name: info.name,
    season: CURRENT_SEASON,
    brand: info.brand,
    isCurrentSeason: true,
  };
  return (
    <SiteProvider site="latam">
      <LeagueProvider leagueId="arg-primera" value={value}>
        {children}
      </LeagueProvider>
    </SiteProvider>
  );
}
