import type { PositionFamily } from "@/lib/types";

export type FormationSlot = {
  id: string;
  label: string;
  /** 0–100 from left sideline to right. */
  x: number;
  /** 0–100 from attack line (top) to goal line (bottom). */
  y: number;
  families: PositionFamily[];
};

/** Fase do jogo em que o esquema costuma aparecer (filtra as escalações). */
export type FormationPhase = "com" | "sem";

export type Formation = {
  id: string;
  label: string;
  slots: FormationSlot[];
  /** Sem fase = esquema-base, aparece em todas as escalações. */
  phases?: FormationPhase[];
};

const F = {
  zag: ["zagueiros"] as PositionFamily[],
  lat: ["laterais"] as PositionFamily[],
  mc: ["meio-campistas"] as PositionFamily[],
  /** Pontas: extremos primeiro; atacantes abertos e laterais ofensivos também entram. */
  ex: ["extremos", "atacantes", "laterais"] as PositionFamily[],
  at: ["atacantes"] as PositionFamily[],
  wing: ["extremos", "laterais"] as PositionFamily[],
  wide: ["extremos", "laterais", "meio-campistas"] as PositionFamily[],
  mid: ["meio-campistas", "extremos"] as PositionFamily[],
  atk: ["atacantes", "extremos"] as PositionFamily[],
};

export const FORMATIONS: Formation[] = [
  {
    id: "4-3-3",
    label: "4-3-3",
    phases: ["com", "sem"],
    slots: [
      { id: "ld", label: "LD", x: 86, y: 72, families: F.lat },
      { id: "zag-e", label: "ZAG", x: 36, y: 74, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 64, y: 74, families: F.zag },
      { id: "le", label: "LE", x: 14, y: 72, families: F.lat },
      { id: "mc-e", label: "MC", x: 28, y: 52, families: F.mid },
      { id: "vol", label: "VOL", x: 50, y: 56, families: F.mc },
      { id: "mc-d", label: "MC", x: 72, y: 52, families: F.mid },
      { id: "pe", label: "PE", x: 16, y: 26, families: F.ex },
      { id: "at", label: "AT", x: 50, y: 14, families: F.atk },
      { id: "pd", label: "PD", x: 84, y: 26, families: F.ex },
    ],
  },
  {
    id: "4-4-2",
    label: "4-4-2",
    phases: ["sem"],
    slots: [
      { id: "ld", label: "LD", x: 86, y: 72, families: F.lat },
      { id: "zag-e", label: "ZAG", x: 36, y: 74, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 64, y: 74, families: F.zag },
      { id: "le", label: "LE", x: 14, y: 72, families: F.lat },
      { id: "md-e", label: "ME", x: 18, y: 48, families: F.wide },
      { id: "mc-e", label: "MC", x: 38, y: 52, families: F.mid },
      { id: "mc-d", label: "MC", x: 62, y: 52, families: F.mid },
      { id: "md-d", label: "MD", x: 82, y: 48, families: F.wide },
      { id: "at-e", label: "AT", x: 38, y: 18, families: F.atk },
      { id: "at-d", label: "AT", x: 62, y: 18, families: F.atk },
    ],
  },
  {
    id: "4-2-3-1",
    label: "4-2-3-1",
    phases: ["com", "sem"],
    slots: [
      { id: "ld", label: "LD", x: 86, y: 72, families: F.lat },
      { id: "zag-e", label: "ZAG", x: 36, y: 74, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 64, y: 74, families: F.zag },
      { id: "le", label: "LE", x: 14, y: 72, families: F.lat },
      { id: "vol-e", label: "VOL", x: 38, y: 56, families: F.mc },
      { id: "vol-d", label: "VOL", x: 62, y: 56, families: F.mc },
      { id: "meia-e", label: "MEI", x: 20, y: 36, families: F.ex },
      { id: "meia", label: "MEI", x: 50, y: 32, families: F.ex },
      { id: "meia-d", label: "MEI", x: 80, y: 36, families: F.ex },
      { id: "at", label: "AT", x: 50, y: 14, families: F.atk },
    ],
  },
  {
    id: "3-5-2",
    label: "3-5-2",
    phases: ["sem"],
    slots: [
      { id: "zag-e", label: "ZAG", x: 26, y: 74, families: F.zag },
      { id: "zag", label: "ZAG", x: 50, y: 76, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 74, y: 74, families: F.zag },
      { id: "ala-e", label: "ALA", x: 10, y: 50, families: F.wing },
      { id: "mc-e", label: "MC", x: 32, y: 54, families: F.mid },
      { id: "vol", label: "VOL", x: 50, y: 58, families: F.mc },
      { id: "mc-d", label: "MC", x: 68, y: 54, families: F.mid },
      { id: "ala-d", label: "ALA", x: 90, y: 50, families: F.wing },
      { id: "at-e", label: "AT", x: 38, y: 18, families: F.atk },
      { id: "at-d", label: "AT", x: 62, y: 18, families: F.atk },
    ],
  },
  {
    id: "3-4-3",
    label: "3-4-3",
    phases: ["com"],
    slots: [
      { id: "zag-e", label: "ZAG", x: 26, y: 74, families: F.zag },
      { id: "zag", label: "ZAG", x: 50, y: 76, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 74, y: 74, families: F.zag },
      { id: "ala-e", label: "ALA", x: 14, y: 50, families: F.wing },
      { id: "mc-e", label: "MC", x: 38, y: 54, families: F.mid },
      { id: "mc-d", label: "MC", x: 62, y: 54, families: F.mid },
      { id: "ala-d", label: "ALA", x: 86, y: 50, families: F.wing },
      { id: "pe", label: "PE", x: 20, y: 24, families: F.ex },
      { id: "at", label: "AT", x: 50, y: 14, families: F.atk },
      { id: "pd", label: "PD", x: 80, y: 24, families: F.ex },
    ],
  },
  {
    id: "5-3-2",
    label: "5-3-2",
    phases: ["sem"],
    slots: [
      { id: "ala-e", label: "ALA", x: 8, y: 66, families: F.wing },
      { id: "zag-e", label: "ZAG", x: 28, y: 74, families: F.zag },
      { id: "zag", label: "ZAG", x: 50, y: 76, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 72, y: 74, families: F.zag },
      { id: "ala-d", label: "ALA", x: 92, y: 66, families: F.wing },
      { id: "mc-e", label: "MC", x: 30, y: 50, families: F.mid },
      { id: "vol", label: "VOL", x: 50, y: 54, families: F.mc },
      { id: "mc-d", label: "MC", x: 70, y: 50, families: F.mid },
      { id: "at-e", label: "AT", x: 38, y: 18, families: F.atk },
      { id: "at-d", label: "AT", x: 62, y: 18, families: F.atk },
    ],
  },
  // ── Com bola ──
  {
    id: "3-2-5",
    label: "3-2-5",
    phases: ["com"],
    slots: [
      { id: "zag-e", label: "ZAG", x: 26, y: 74, families: F.zag },
      { id: "zag", label: "ZAG", x: 50, y: 76, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 74, y: 74, families: F.zag },
      { id: "vol-e", label: "VOL", x: 38, y: 56, families: F.mc },
      { id: "vol-d", label: "VOL", x: 62, y: 56, families: F.mc },
      { id: "pe", label: "PE", x: 10, y: 26, families: F.ex },
      { id: "meia-e", label: "MEI", x: 31, y: 32, families: F.ex },
      { id: "at", label: "AT", x: 50, y: 14, families: F.atk },
      { id: "meia-d", label: "MEI", x: 69, y: 32, families: F.ex },
      { id: "pd", label: "PD", x: 90, y: 26, families: F.ex },
    ],
  },
  {
    id: "3-1-6",
    label: "3-1-6",
    phases: ["com"],
    slots: [
      { id: "zag-e", label: "ZAG", x: 26, y: 74, families: F.zag },
      { id: "zag", label: "ZAG", x: 50, y: 76, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 74, y: 74, families: F.zag },
      { id: "vol", label: "VOL", x: 50, y: 58, families: F.mc },
      { id: "ala-e", label: "ALA", x: 8, y: 32, families: F.wing },
      { id: "meia-e", label: "MEI", x: 30, y: 36, families: F.ex },
      { id: "meia-d", label: "MEI", x: 70, y: 36, families: F.ex },
      { id: "ala-d", label: "ALA", x: 92, y: 32, families: F.wing },
      { id: "at-e", label: "AT", x: 38, y: 15, families: F.atk },
      { id: "at-d", label: "AT", x: 62, y: 15, families: F.atk },
    ],
  },
  {
    id: "4-1-5",
    label: "4-1-5",
    phases: ["com"],
    slots: [
      { id: "ld", label: "LD", x: 86, y: 72, families: F.lat },
      { id: "zag-e", label: "ZAG", x: 36, y: 74, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 64, y: 74, families: F.zag },
      { id: "le", label: "LE", x: 14, y: 72, families: F.lat },
      { id: "vol", label: "VOL", x: 50, y: 56, families: F.mc },
      { id: "pe", label: "PE", x: 10, y: 26, families: F.ex },
      { id: "meia-e", label: "MEI", x: 31, y: 32, families: F.ex },
      { id: "at", label: "AT", x: 50, y: 14, families: F.atk },
      { id: "meia-d", label: "MEI", x: 69, y: 32, families: F.ex },
      { id: "pd", label: "PD", x: 90, y: 26, families: F.ex },
    ],
  },
  {
    id: "3-1-3-3",
    label: "3-1-3-3",
    phases: ["com"],
    slots: [
      { id: "zag-e", label: "ZAG", x: 26, y: 74, families: F.zag },
      { id: "zag", label: "ZAG", x: 50, y: 76, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 74, y: 74, families: F.zag },
      { id: "vol", label: "VOL", x: 50, y: 60, families: F.mc },
      { id: "mc-e", label: "MC", x: 28, y: 42, families: F.mid },
      { id: "meia", label: "MEI", x: 50, y: 38, families: F.ex },
      { id: "mc-d", label: "MC", x: 72, y: 42, families: F.mid },
      { id: "pe", label: "PE", x: 14, y: 20, families: F.ex },
      { id: "at", label: "AT", x: 50, y: 14, families: F.atk },
      { id: "pd", label: "PD", x: 86, y: 20, families: F.ex },
    ],
  },
  {
    id: "2-3-5",
    label: "2-3-5",
    phases: ["com"],
    slots: [
      { id: "zag-e", label: "ZAG", x: 36, y: 76, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 64, y: 76, families: F.zag },
      { id: "vol", label: "VOL", x: 50, y: 58, families: F.mc },
      { id: "ld", label: "LD", x: 86, y: 54, families: F.lat },
      { id: "le", label: "LE", x: 14, y: 54, families: F.lat },
      { id: "pe", label: "PE", x: 10, y: 24, families: F.ex },
      { id: "meia-e", label: "MEI", x: 31, y: 32, families: F.ex },
      { id: "at", label: "AT", x: 50, y: 14, families: F.atk },
      { id: "meia-d", label: "MEI", x: 69, y: 32, families: F.ex },
      { id: "pd", label: "PD", x: 90, y: 24, families: F.ex },
    ],
  },
  {
    id: "3-2-2-3",
    label: "3-2-2-3",
    phases: ["com"],
    slots: [
      { id: "zag-e", label: "ZAG", x: 26, y: 74, families: F.zag },
      { id: "zag", label: "ZAG", x: 50, y: 76, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 74, y: 74, families: F.zag },
      { id: "vol-e", label: "VOL", x: 38, y: 58, families: F.mc },
      { id: "vol-d", label: "VOL", x: 62, y: 58, families: F.mc },
      { id: "meia-e", label: "MEI", x: 36, y: 36, families: F.ex },
      { id: "meia-d", label: "MEI", x: 64, y: 36, families: F.ex },
      { id: "pe", label: "PE", x: 12, y: 20, families: F.ex },
      { id: "at", label: "AT", x: 50, y: 14, families: F.atk },
      { id: "pd", label: "PD", x: 88, y: 20, families: F.ex },
    ],
  },
  {
    id: "4-2-4",
    label: "4-2-4",
    phases: ["com"],
    slots: [
      { id: "ld", label: "LD", x: 86, y: 72, families: F.lat },
      { id: "zag-e", label: "ZAG", x: 36, y: 74, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 64, y: 74, families: F.zag },
      { id: "le", label: "LE", x: 14, y: 72, families: F.lat },
      { id: "vol-e", label: "VOL", x: 38, y: 52, families: F.mc },
      { id: "vol-d", label: "VOL", x: 62, y: 52, families: F.mc },
      { id: "pe", label: "PE", x: 12, y: 24, families: F.ex },
      { id: "at-e", label: "AT", x: 38, y: 15, families: F.atk },
      { id: "at-d", label: "AT", x: 62, y: 15, families: F.atk },
      { id: "pd", label: "PD", x: 88, y: 24, families: F.ex },
    ],
  },
  {
    id: "4-2-2-2",
    label: "4-2-2-2",
    phases: ["com"],
    slots: [
      { id: "ld", label: "LD", x: 86, y: 72, families: F.lat },
      { id: "zag-e", label: "ZAG", x: 36, y: 74, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 64, y: 74, families: F.zag },
      { id: "le", label: "LE", x: 14, y: 72, families: F.lat },
      { id: "vol-e", label: "VOL", x: 38, y: 56, families: F.mc },
      { id: "vol-d", label: "VOL", x: 62, y: 56, families: F.mc },
      { id: "meia-e", label: "MEI", x: 28, y: 34, families: F.ex },
      { id: "meia-d", label: "MEI", x: 72, y: 34, families: F.ex },
      { id: "at-e", label: "AT", x: 40, y: 15, families: F.atk },
      { id: "at-d", label: "AT", x: 60, y: 15, families: F.atk },
    ],
  },
  // ── Sem bola ──
  {
    id: "4-1-4-1",
    label: "4-1-4-1",
    phases: ["sem"],
    slots: [
      { id: "ld", label: "LD", x: 86, y: 72, families: F.lat },
      { id: "zag-e", label: "ZAG", x: 36, y: 74, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 64, y: 74, families: F.zag },
      { id: "le", label: "LE", x: 14, y: 72, families: F.lat },
      { id: "vol", label: "VOL", x: 50, y: 60, families: F.mc },
      { id: "md-e", label: "ME", x: 16, y: 44, families: F.wide },
      { id: "mc-e", label: "MC", x: 38, y: 46, families: F.mid },
      { id: "mc-d", label: "MC", x: 62, y: 46, families: F.mid },
      { id: "md-d", label: "MD", x: 84, y: 44, families: F.wide },
      { id: "at", label: "AT", x: 50, y: 18, families: F.atk },
    ],
  },
  {
    id: "4-4-1-1",
    label: "4-4-1-1",
    phases: ["sem"],
    slots: [
      { id: "ld", label: "LD", x: 86, y: 72, families: F.lat },
      { id: "zag-e", label: "ZAG", x: 36, y: 74, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 64, y: 74, families: F.zag },
      { id: "le", label: "LE", x: 14, y: 72, families: F.lat },
      { id: "md-e", label: "ME", x: 16, y: 48, families: F.wide },
      { id: "mc-e", label: "MC", x: 38, y: 52, families: F.mid },
      { id: "mc-d", label: "MC", x: 62, y: 52, families: F.mid },
      { id: "md-d", label: "MD", x: 84, y: 48, families: F.wide },
      { id: "meia", label: "MEI", x: 50, y: 32, families: F.ex },
      { id: "at", label: "AT", x: 50, y: 15, families: F.atk },
    ],
  },
  {
    id: "4-5-1",
    label: "4-5-1",
    phases: ["sem"],
    slots: [
      { id: "ld", label: "LD", x: 86, y: 72, families: F.lat },
      { id: "zag-e", label: "ZAG", x: 36, y: 74, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 64, y: 74, families: F.zag },
      { id: "le", label: "LE", x: 14, y: 72, families: F.lat },
      { id: "md-e", label: "ME", x: 14, y: 44, families: F.wide },
      { id: "mc-e", label: "MC", x: 34, y: 48, families: F.mid },
      { id: "vol", label: "VOL", x: 50, y: 56, families: F.mc },
      { id: "mc-d", label: "MC", x: 66, y: 48, families: F.mid },
      { id: "md-d", label: "MD", x: 86, y: 44, families: F.wide },
      { id: "at", label: "AT", x: 50, y: 17, families: F.atk },
    ],
  },
  {
    id: "5-4-1",
    label: "5-4-1",
    phases: ["sem"],
    slots: [
      { id: "ala-e", label: "ALA", x: 8, y: 66, families: F.wing },
      { id: "zag-e", label: "ZAG", x: 28, y: 74, families: F.zag },
      { id: "zag", label: "ZAG", x: 50, y: 76, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 72, y: 74, families: F.zag },
      { id: "ala-d", label: "ALA", x: 92, y: 66, families: F.wing },
      { id: "md-e", label: "ME", x: 16, y: 46, families: F.wide },
      { id: "mc-e", label: "MC", x: 38, y: 50, families: F.mid },
      { id: "mc-d", label: "MC", x: 62, y: 50, families: F.mid },
      { id: "md-d", label: "MD", x: 84, y: 46, families: F.wide },
      { id: "at", label: "AT", x: 50, y: 18, families: F.atk },
    ],
  },
  {
    id: "5-2-3",
    label: "5-2-3",
    phases: ["sem"],
    slots: [
      { id: "ala-e", label: "ALA", x: 8, y: 64, families: F.wing },
      { id: "zag-e", label: "ZAG", x: 26, y: 74, families: F.zag },
      { id: "zag", label: "ZAG", x: 50, y: 76, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 74, y: 74, families: F.zag },
      { id: "ala-d", label: "ALA", x: 92, y: 64, families: F.wing },
      { id: "mc-e", label: "MC", x: 38, y: 50, families: F.mid },
      { id: "mc-d", label: "MC", x: 62, y: 50, families: F.mid },
      { id: "pe", label: "PE", x: 16, y: 24, families: F.ex },
      { id: "at", label: "AT", x: 50, y: 16, families: F.atk },
      { id: "pd", label: "PD", x: 84, y: 24, families: F.ex },
    ],
  },
  {
    id: "4-3-1-2",
    label: "4-3-1-2",
    phases: ["sem"],
    slots: [
      { id: "ld", label: "LD", x: 86, y: 72, families: F.lat },
      { id: "zag-e", label: "ZAG", x: 36, y: 74, families: F.zag },
      { id: "zag-d", label: "ZAG", x: 64, y: 74, families: F.zag },
      { id: "le", label: "LE", x: 14, y: 72, families: F.lat },
      { id: "mc-e", label: "MC", x: 30, y: 50, families: F.mid },
      { id: "vol", label: "VOL", x: 50, y: 56, families: F.mc },
      { id: "mc-d", label: "MC", x: 70, y: 50, families: F.mid },
      { id: "meia", label: "MEI", x: 50, y: 34, families: F.ex },
      { id: "at-e", label: "AT", x: 40, y: 16, families: F.atk },
      { id: "at-d", label: "AT", x: 60, y: 16, families: F.atk },
    ],
  },
];

export const DEFAULT_FORMATION_ID = "4-3-3";

export function fieldSlots(formation: Formation): FormationSlot[] {
  return formation.slots.filter((s) => s.families.length > 0);
}

export function formationById(id: string): Formation {
  return FORMATIONS.find((f) => f.id === id) ?? FORMATIONS[0];
}

/** Pick the best empty slot for a player given their position family. */
export function suggestSlotId(formation: Formation, family: PositionFamily, taken: Set<string>): string | null {
  const empty = fieldSlots(formation).filter((s) => !taken.has(s.id));
  const exact = empty.find((s) => s.families.includes(family));
  if (exact) return exact.id;
  const loose = empty.find((s) => s.families.length > 1);
  return loose?.id ?? empty[0]?.id ?? null;
}

/** When switching formation, remap assignments by slot label then family. */
export function remapAssignments(
  from: Formation,
  to: Formation,
  assignments: Record<string, string | null>,
): Record<string, string | null> {
  const next: Record<string, string | null> = {};
  for (const slot of fieldSlots(to)) next[slot.id] = null;

  const players: { playerId: string; label: string }[] = [];
  for (const slot of fieldSlots(from)) {
    const pid = assignments[slot.id];
    if (pid) players.push({ playerId: pid, label: slot.label });
  }

  const used = new Set<string>();
  for (const entry of players) {
    const byLabel = fieldSlots(to).find((s) => s.label === entry.label && !next[s.id] && !used.has(s.id));
    if (byLabel) {
      next[byLabel.id] = entry.playerId;
      used.add(byLabel.id);
      continue;
    }
    const open = fieldSlots(to).find((s) => !next[s.id] && !used.has(s.id));
    if (open) {
      next[open.id] = entry.playerId;
      used.add(open.id);
    }
  }

  return next;
}

/** Group slots into lines for the profile map (attack → defense). */
export function slotLines(formation: Formation): FormationSlot[][] {
  const slots = [...fieldSlots(formation)].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines: FormationSlot[][] = [];
  let current: FormationSlot[] = [];
  let lastY = -1;

  for (const slot of slots) {
    if (current.length && Math.abs(slot.y - lastY) > 8) {
      lines.push(current);
      current = [];
    }
    current.push(slot);
    lastY = slot.y;
  }
  if (current.length) lines.push(current);
  return lines;
}
