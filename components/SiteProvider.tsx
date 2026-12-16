"use client";

import { createContext, useContext } from "react";
import type { SiteId } from "@/lib/sites";

const SiteContext = createContext<SiteId>("br");

/** Site SADA da página (Brasil ou América Latina) — escudos, links e escopos. */
export function SiteProvider({ site, children }: { site: SiteId; children: React.ReactNode }) {
  return <SiteContext.Provider value={site}>{children}</SiteContext.Provider>;
}

export function useSite(): SiteId {
  return useContext(SiteContext);
}
