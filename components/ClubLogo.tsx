"use client";

import { useState } from "react";

import { useSite } from "@/components/SiteProvider";
import { clubInitials, clubLogoSrc, clubSlug } from "@/lib/clubLogos";
import { LATAM_ORIGIN } from "@/lib/sites";

type Props = {
  club: string;
  size?: number;
  className?: string;
};

export function ClubLogo({ club, size = 18, className = "" }: Props) {
  const [failed, setFailed] = useState(false);
  const site = useSite();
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
