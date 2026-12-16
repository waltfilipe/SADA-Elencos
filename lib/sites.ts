/**
 * Dois sites SADA usam este app: o Brasil (sada-test — Séries A–D e
 * estaduais, dados em `data/`) e a América Latina (sada-latinoamerica —
 * ligas de Argentina, Uruguai, Chile...). As ligas da América Latina não
 * vivem aqui: as linhas chegam do próprio site latam por `/api/search-rows`
 * e `/api/club-index` (proxy em app/api), escudos e logos vêm de lá também.
 *
 * Rotas: `/elenco`, `/time-sombra` = Brasil; `/latam/elenco`,
 * `/latam/time-sombra` = América Latina.
 */
export type SiteId = "br" | "latam";

export const LATAM_ORIGIN = (
  process.env.NEXT_PUBLIC_SADA_LATAM_ORIGIN ?? "https://sada-latinoamerica.vercel.app"
).replace(/\/+$/, "");

export const SITE_LABEL: Record<SiteId, string> = { br: "Brasil", latam: "América Latina" };

/** Prefixo de rota do site (`/latam` para a América Latina). */
export function sitePath(site: SiteId, path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return site === "latam" ? `/latam${normalized}` : normalized;
}

export function siteFromPathname(pathname: string | null | undefined): SiteId {
  return pathname === "/latam" || pathname?.startsWith("/latam/") ? "latam" : "br";
}

/**
 * Escopo do time sombra na nuvem: "todas" do Brasil segue "todas" (chave
 * antiga); o da América Latina é "latam-todas". Ligas têm ids próprios.
 */
export function shadowAllScope(site: SiteId): "todas" | "latam-todas" {
  return site === "latam" ? "latam-todas" : "todas";
}
