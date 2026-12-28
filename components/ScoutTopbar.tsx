"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { SiteLogo } from "@/components/SiteLogo";
import { useLeagueOptional } from "@/components/LeagueProvider";
import { useSite } from "@/components/SiteProvider";
import { SITE_LABEL, sitePath, type SiteId } from "@/lib/sites";
import { SALTO_LEAGUES } from "@/lib/saltos";

/**
 * Dois ambientes:
 * - Elencos: o trabalho do dia a dia da comissão (elenco atual + time sombra).
 * - LAB: estudo — elencos de temporadas anteriores, saltos de divisão e valores.
 */
export type ScoutEnvironment = "elencos" | "lab";

const NAV = {
  elencos: [
    { key: "elenco", path: "/elenco", label: "Elenco", icon: "fa-shirt", neutral: true },
    { key: "time-sombra", path: "/time-sombra", label: "Time Sombra", icon: "fa-chess-board", neutral: true },
    { key: "big-board", path: "/big-board", label: "Big Board", icon: "fa-list-ol", neutral: true },
  ],
  lab: [
    { key: "elencos-previos", path: "/lab/elencos-previos", label: "Elencos Prévios", icon: "fa-clock-rotate-left", neutral: true },
    // Análises por competição: a liga faz parte do recorte, link mantém contexto.
    { key: "saltos", path: "/saltos", label: "Saltos", icon: "fa-arrow-trend-up", neutral: false },
    { key: "valores", path: "/valores", label: "Valores", icon: "fa-tag", neutral: false },
  ],
} as const;

const ENV_HOME: Record<ScoutEnvironment, { path: string; label: string; icon: string; hint: string }> = {
  elencos: { path: "/elenco", label: "Elencos", icon: "fa-people-group", hint: "Elenco próprio, time sombra e big board" },
  lab: { path: "/lab", label: "LAB", icon: "fa-flask", hint: "Estudo: elencos prévios, saltos e valores" },
};

export type ScoutSection =
  | (typeof NAV)["elencos"][number]["key"]
  | (typeof NAV)["lab"][number]["key"]
  | "lab"
  | "inicio"
  | "posicoes"
  | "filtros"
  | "comparar"
  | "scatter";

export function environmentOf(section: ScoutSection): ScoutEnvironment {
  return section === "lab" || NAV.lab.some((item) => item.key === section) ? "lab" : "elencos";
}

type Props = {
  active: ScoutSection;
  subnav?: ReactNode;
  hubMode?: boolean;
};

/** Seções que existem nos dois sites (Brasil e América Latina). */
const SITE_SECTIONS: Partial<Record<ScoutSection, string>> = { elenco: "/elenco", "time-sombra": "/time-sombra" };

export function ScoutTopbar({ active, subnav }: Props) {
  const league = useLeagueOptional();
  const site = useSite();
  const env = environmentOf(active);
  // LAB (prévios, saltos, valores) é estudo do Brasil: na América Latina só Elencos.
  const envs = (Object.keys(ENV_HOME) as ScoutEnvironment[]).filter((key) => site === "br" || key === "elencos");

  return (
    <div className="scout-topbar-wrap">
      <header className={`scout-topbar scout-topbar-compact env-${env}`}>
        <div className="scout-topbar-left">
          <Link href={sitePath(site, "/elenco")} className="scout-brand" aria-label="SADA | Elencos — início">
            <SiteLogo variant="stacked" className="scout-header-logo scout-header-logo-stacked" height={40} />
            <span className="scout-brand-app">Elencos</span>
          </Link>

          <nav className="env-switch" aria-label="Ambiente">
            {envs.map((key) => {
              const item = ENV_HOME[key];
              const isActive = key === env;
              return (
                <Link
                  key={key}
                  href={sitePath(site, item.path)}
                  className={`env-switch-item env-${key}${isActive ? " active" : ""}`}
                  aria-current={isActive ? "true" : undefined}
                  title={item.hint}
                >
                  <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <nav className="env-switch site-switch" aria-label="Site">
            {(["br", "latam"] as SiteId[]).map((key) => {
              const isActive = key === site;
              return (
                <Link
                  key={key}
                  href={sitePath(key, SITE_SECTIONS[active] ?? "/elenco")}
                  className={`env-switch-item${isActive ? " active" : ""}`}
                  aria-current={isActive ? "true" : undefined}
                  title={key === "latam" ? "Ligas da América Latina" : "Brasileirão e estaduais"}
                >
                  <i className={`fa-solid ${key === "latam" ? "fa-earth-americas" : "fa-flag"}`} aria-hidden="true" />
                  <span>{SITE_LABEL[key]}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <nav className="topbar-links topbar-links-squad" aria-label={env === "lab" ? "Seções do LAB" : "Seções de elenco"}>
          {NAV[env]
            // Big Board: por enquanto só para clubes das Séries A, B e C.
            .filter((item) => item.key !== "big-board" || site === "br")
            .filter(
              (item) =>
                item.key !== "saltos" ||
                league == null ||
                (SALTO_LEAGUES as readonly string[]).includes(league.leagueId),
            )
            .map((item) => {
              const isActive = item.key === active;
              return (
                <Link
                  key={item.key}
                  href={site === "latam" ? sitePath(site, item.path) : item.neutral || !league ? item.path : league.href(item.path)}
                  className={isActive ? "active" : undefined}
                  aria-current={isActive ? "page" : undefined}
                >
                  <i className={`fa-solid ${item.icon}`} aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
        </nav>
      </header>

      {subnav ? <div className="scout-subnav">{subnav}</div> : null}
    </div>
  );
}
