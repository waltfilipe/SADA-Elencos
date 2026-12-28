"use client";

import { useState } from "react";

import { useSite } from "@/components/SiteProvider";
import { clubInitials, clubLogoSrc, clubSlug } from "@/lib/clubLogos";
import { LATAM_ORIGIN, type SiteId } from "@/lib/sites";

type Props = {
  club: string;
  size?: number;
  className?: string;
  /** Site dono do escudo; sem isso, o da página. */
  site?: SiteId;
};

export function ClubLogo({ club, size = 18, className = "", site: siteProp }: Props) {
  const [failed, setFailed] = useState(false);
  const pageSite = useSite();
  const site = siteProp ?? pageSite;
  // América Latina: escudos do próprio site latam (nomes coincidem com clubes daqui: Guaraní, Nacional…).
  const src = site === "latam" ? `${LATAM_ORIGIN}/clubs/${clubSlug(club)}.png` : clubLogoSrc(club);

  return (
    <span
      className={`club-logo ${className}`.trim()}
      style={{ width: size, height: size, ["--club-logo-size" as string]: `${size}px` }}
      aria-hidden
    >
      {!failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        <span className="club-logo-fallback">{clubInitials(club)}</span>
      )}
    </span>
  );
}
