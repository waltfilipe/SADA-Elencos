"use client";

import type { PositionLine } from "@/lib/clubLineup";
import { ratingToLetterGrade } from "@/lib/scoutTheme";
import type { PlayerSearchRow } from "@/lib/types";

type Props = {
  lines: PositionLine[];
  playersById: Map<string, PlayerSearchRow>;
  onSelect?: (playerId: string) => void;
};

const year = new Date().getFullYear();

function avg(nums: number[]): number | null {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

/** Elenco em lista: um bloco por posição, titulares primeiro, com dados gerais. */
export function SquadListView({ lines, playersById, onSelect }: Props) {
  const visible = lines.filter((line) => line.entries.length > 0);
  if (!visible.length) return <p className="shadow-club-prompt">Nenhum atleta escalado nesta escalação.</p>;
  return (
    <div className="squad-list" data-testid="squad-list">
      {visible.map((line) => {
        const rows = line.entries.map((entry) => ({ entry, player: playersById.get(entry.playerId) }));
        const ages = rows.flatMap(({ player }) => (player?.birth_year ? [year - player.birth_year] : []));
        const heights = rows.flatMap(({ player }) => (player?.height ? [player.height] : []));
        const minutes = rows.reduce((sum, { entry }) => sum + (entry.minutes ?? 0), 0);
        const a = avg(ages);
        const h = avg(heights);
        return (
          <section key={line.label} className="squad-list-block">
            <header className="squad-list-head">
              <strong>{line.label}</strong>
              <span>
                {rows.length} atleta{rows.length === 1 ? "" : "s"}
                {a != null ? ` · ${a.toFixed(1).replace(".", ",")} anos` : ""}
                {h != null ? ` · ${(h / 100).toFixed(2).replace(".", ",")} m` : ""}
                {` · ${minutes.toLocaleString("pt-BR")} min`}
              </span>
            </header>
            <table className="squad-list-table">
              <thead>
                <tr>
                  <th>Atleta</th>
                  <th>Função</th>
                  <th>Idade</th>
                  <th>Altura</th>
                  <th>Pé</th>
                  <th>Perfil</th>
                  <th>Min</th>
                  <th>Letra</th>
                  <th>Valor TM</th>
                  <th>Clube</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ entry, player }) => (
                  <tr
                    key={entry.playerId}
                    className={entry.role === "titular" ? "is-starter" : ""}
                    onClick={() => onSelect?.(entry.playerId)}
                  >
                    <td className="squad-list-name">{player?.name ?? entry.name}</td>
                    <td>
                      <span className={`squad-list-role ${entry.role}`}>{entry.role === "titular" ? "Titular" : "Reserva"}</span>
                    </td>
                    <td className="tabular">{player?.birth_year ? year - player.birth_year : "—"}</td>
                    <td className="tabular">{player?.height ? `${player.height}` : "—"}</td>
                    <td>{player?.foot ?? "—"}</td>
                    <td>{player?.profile ?? "—"}</td>
                    <td className="tabular">{(entry.minutes ?? player?.minutes ?? 0).toLocaleString("pt-BR")}</td>
                    <td>{player ? ratingToLetterGrade(player.rating) : "—"}</td>
                    <td className="tabular">{player?.transfermarkt?.market_value ?? "—"}</td>
                    <td>{player?.club ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}
