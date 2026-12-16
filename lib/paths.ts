/**
 * O app roda no domínio próprio, sem basePath. O helper fica centralizado
 * para o caso de um dia ser montado sob um prefixo de novo.
 */
export const BASE_PATH = "";

export function appPath(path: string): string {
  return `${BASE_PATH}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * App de scouting (dossiês de atleta, posições, filtros) — vive no domínio
 * próprio. Links de perfil no Elencos apontam para lá em nova aba, espelho
 * do botão "Elencos" que o sada-test expõe na direção contrária.
 */
export const SCOUT_APP_URL = "https://sada-test-v2.vercel.app";

/** Origem do site latam (ligas da América Latina) — espelho de lib/sites.ts, sem import circular. */
const LATAM_SCOUT_URL = (
  process.env.NEXT_PUBLIC_SADA_LATAM_ORIGIN ?? "https://sada-latinoamerica.vercel.app"
).replace(/\/+$/, "");

const LATAM_PREFIXES = /^\/(arg|uru|chi|col|ecu|per|ven|par|bol)-[a-z0-9-]+(\/|\?|$)/;

/** Ficha no app de scouting do site da liga (Brasil → sada-test; América Latina → latam). */
export function scoutPath(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const origin = LATAM_PREFIXES.test(normalized) ? LATAM_SCOUT_URL : SCOUT_APP_URL;
  return `${origin}${normalized}`;
}
