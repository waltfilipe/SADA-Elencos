"use client";

import { ratingToLetterGrade } from "@/lib/scoutTheme";
import type { PlayerSearchRow, PositionFamily } from "@/lib/types";

type Props = {
  players: PlayerSearchRow[];
  onSelect?: (playerId: string) => void;
};

const GROUPS: { family: PositionFamily; label: string }[] = [
  { family: "zagueiros", label: "Zagueiros" },
  { family: "laterais", label: "Laterais / Alas" },
  { family: "meio-campistas", label: "Meio-campistas" },
  { family: "extremos", label: "Meias-ofensivos / Extremos" },
  { family: "atacantes", label: "Atacantes" },
];

const year = new Date().getFullYear();
const avg = (nums: number[]) => (nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null);

const LABEL_FAMILY: Record<string, PositionFamily> = {
  ZAG: "zagueiros", LD: "laterais", LE: "laterais", ALA: "laterais",
  VOL: "meio-campistas", MC: "meio-campistas", ME: "meio-campistas", MD: "meio-campistas",
  MEI: "extremos", PE: "extremos", PD: "extremos", EXT: "extremos",
  AT: "atacantes", CA: "atacantes",
};
/** Família da posição; sem ela, deduz pelo rótulo (senão cai no meio). */
function familyOf(p: PlayerSearchRow): PositionFamily {
  if (p.position_family && GROUPS.some((g) => g.family === p.position_family)) return p.position_family;
  return LABEL_FAMILY[(p.label ?? "").toUpperCase()] ?? "meio-campistas";
}

/** Elenco em lista: só agrupa por posição (não depende de formação), por minutos. */
export function SquadListView({ players, onSelect }: Props) {
  if (!players.length) return <p className="shadow-club-prompt">Nenhum atleta no elenco.</p>;
  return (
    <div className="squad-list" data-testid="squad-list">
      {GROUPS.map(({ family, label }) => {
        const rows = players.filter((p) => familyOf(p) === family).sort((a, b) => b.minutes - a.minutes);
        if (!rows.length) return null;
        const a = avg(rows.flatMap((p) => (p.birth_year ? [year - p.birth_year] : [])));
        const h = avg(rows.flatMap((p) => (p.height && p.height > 100 ? [p.height] : [])));
        const minutes = rows.reduce((sum, p) => sum + (p.minutes ?? 0), 0);
        return (
          <section key={family} className="squad-list-block">
            <header className="squad-list-head">
              <strong>{label}</strong>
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
                  <th>Posição</th>
                  <th>Idade</th>
                  <th>Altura</th>
                  <th>Pé</th>
                  <th>Perfil</th>
                  <th>Min</th>
                  <th>Letra</th>
                  <th>Valor TM</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.player_id} onClick={() => onSelect?.(p.player_id)}>
                    <td className="squad-list-name">{p.name}</td>
                    <td>{p.position || p.label}</td>
                    <td className="tabular">{p.birth_year ? year - p.birth_year : "—"}</td>
                    <td className="tabular">{p.height && p.height > 100 ? p.height : "—"}</td>
                    <td>{p.foot ?? "—"}</td>
                    <td>{p.profile ?? "—"}</td>
                    <td className="tabular">{(p.minutes ?? 0).toLocaleString("pt-BR")}</td>
                    <td>{ratingToLetterGrade(p.rating)}</td>
                    <td className="tabular">{p.transfermarkt?.market_value ?? "—"}</td>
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
