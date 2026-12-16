import { TimeSombraClient } from "@/app/time-sombra/TimeSombraClient";
import { LatamLeagueProvider } from "@/components/LatamLeagueProvider";
import { fetchLatamClubIndex } from "@/lib/latamRemote.server";

// Índice de clubes vem do site latam; atualiza a cada 6 h (ISR).
export const revalidate = 21600;

export default async function LatamTimeSombraPage() {
  const clubIndex = await fetchLatamClubIndex();
  return (
    <LatamLeagueProvider>
      <TimeSombraClient playersByLeague={{}} clubIndex={clubIndex} board="sombra" site="latam" />
    </LatamLeagueProvider>
  );
}
