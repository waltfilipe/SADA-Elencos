import { NeutralLeagueProvider } from "@/components/NeutralLeagueProvider";
import { BigBoardClient } from "./BigBoardClient";

export const dynamic = "force-static";

export default function BigBoardPage() {
  return (
    <NeutralLeagueProvider>
      <BigBoardClient />
    </NeutralLeagueProvider>
  );
}
