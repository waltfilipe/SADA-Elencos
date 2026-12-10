"use client";

import { useMemo, useState } from "react";
import { PlayerPhoto } from "@/components/PlayerPhoto";
import { ShadowPlayerChip } from "@/components/shadow/ShadowPlayerChip";
import { ShadowPlayerTooltip } from "@/components/shadow/ShadowPlayerMiniReport";
import { parseShadowDrag, writeShadowDrag } from "@/components/shadow/drag";
import { fieldSlots, formationById, type FormationSlot } from "@/lib/formations";
import { playerShortName } from "@/lib/clubLineup";
import { gradeTier, playerInitials, ratingToLetterGrade, tierVars } from "@/lib/scoutTheme";
import type { PlayerSearchRow } from "@/lib/types";

export { writeShadowDrag };

function PitchToken({ player }: { player: PlayerSearchRow }) {
  const initials = <span className="shadow-pitch-token-initials">{playerInitials(player.name)}</span>;
  const letter = ratingToLetterGrade(player.rating);
  return (
    <div className="shadow-pitch-token" data-player-id={player.player_id}>
      <span className="shadow-pitch-token-photo">
        <PlayerPhoto src={player.transfermarkt?.photo} alt="" loading="lazy" fallback={initials} />
        <span className="shadow-pitch-token-grade tabular" style={tierVars(gradeTier(letter))}>
          {letter}
        </span>
      </span>
      <span className="shadow-pitch-token-name" title={player.name}>
        {playerShortName(player.name)}
      </span>
    </div>
  );
}

const RESERVES_SHOWN = 3;

/** Reservas da posição, empilhados logo abaixo do titular. */
function SlotReserves({
  ids,
  playersById,
  editable,
  selectedId,
  onSelect,
}: {
  ids: string[];
  playersById: Map<string, PlayerSearchRow>;
  editable: boolean;
  selectedId: string | null;
  onSelect?: (playerId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const players = ids
    .map((id) => playersById.get(id))
    .filter((player): player is PlayerSearchRow => Boolean(player));
  if (!players.length) return null;
  const visible = open ? players : players.slice(0, RESERVES_SHOWN);
  const hidden = players.length - visible.length;
  return (
    <ul className="shadow-slot-reserve-list" aria-label="Reservas da posição">
      {visible.map((player) => (
        <li key={player.player_id}>
          <button
            type="button"
            className={`shadow-slot-reserve${selectedId === player.player_id ? " selected" : ""}`}
            data-player-id={player.player_id}
            draggable={editable}
            onDragStart={(event) => {
              event.stopPropagation();
              writeShadowDrag(event.dataTransfer, player.player_id, null);
            }}
            onClick={(event) => {
              event.stopPropagation();
              onSelect?.(player.player_id);
            }}
            title={`${player.name} · reserva`}
          >
            <span className="shadow-slot-reserve-photo">
              <PlayerPhoto
                src={player.transfermarkt?.photo}
                alt=""
                loading="lazy"
                fallback={<span>{playerInitials(player.name)}</span>}
              />
            </span>
            <span className="shadow-slot-reserve-name">{playerShortName(player.name)}</span>
          </button>
        </li>
      ))}
      {hidden > 0 || open ? (
        <li>
          <button
            type="button"
            className="shadow-slot-reserve-more"
            onClick={(event) => {
              event.stopPropagation();
              setOpen((value) => !value);
            }}
          >
            {open ? "menos" : `+${hidden} reserva${hidden > 1 ? "s" : ""}`}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

type Props = {
  formationId: string;
  assignments: Record<string, string | null>;
  /** Titulares do time sombra, para mini comparação no time próprio. */
  compareAssignments?: Record<string, string | null> | null;
  playersById: Map<string, PlayerSearchRow>;
  /** Reservas por vaga — listados embaixo do titular, no próprio campo. */
  reservesBySlot?: Record<string, string[]>;
  /** Reserva destacado (card de detalhe aberto). */
  selectedReserveId?: string | null;
  onSelectReserve?: (playerId: string, slotId: string) => void;
  /** Temporada dos dossiês (prévios) — radares buscam o ano certo. */
  profileSeason?: string;
  selectedSlotId: string | null;
  placementPlayerId: string | null;
  /** Time sombra monta na mão. Elenco atual só consulta o time já escalado. */
  editable?: boolean;
  onSelectSlot: (slotId: string | null) => void;
  onAssign: (slotId: string, playerId: string | null) => void;
  onDrop: (sourceSlotId: string | null, targetSlotId: string, playerId: string) => void;
  onAddReserve: (slot: FormationSlot) => void;
};

export function PitchView({
  formationId,
  assignments,
  playersById,
  profileSeason,
  selectedSlotId,
  placementPlayerId,
  onSelectSlot,
  onAssign,
  onDrop,
  compareAssignments,
  onAddReserve,
  reservesBySlot,
  selectedReserveId = null,
  onSelectReserve,
  editable = true,
}: Props) {
  const formation = useMemo(() => formationById(formationId), [formationId]);
  const slots = useMemo(() => fieldSlots(formation), [formation]);
  const [dragOverSlotId, setDragOverSlotId] = useState<string | null>(null);

  function handleSlotClick(slot: FormationSlot) {
    if (editable && placementPlayerId) {
      onDrop(null, slot.id, placementPlayerId);
      return;
    }
    onSelectSlot(selectedSlotId === slot.id ? null : slot.id);
  }

  function handleDragStart(e: React.DragEvent, playerId: string, sourceSlotId: string | null) {
    if (!editable) return;
    writeShadowDrag(e.dataTransfer, playerId, sourceSlotId);
  }

  function handleDragOver(e: React.DragEvent, slotId: string) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragOverSlotId(slotId);
  }

  function handleDrop(e: React.DragEvent, slot: FormationSlot) {
    e.preventDefault();
    setDragOverSlotId(null);
    if (!editable) return;
    const payload = parseShadowDrag(e.dataTransfer);
    if (!payload) return;
    onDrop(payload.sourceSlotId, slot.id, payload.playerId);
  }

  return (
    <div className="shadow-pitch-wrap">
      <p className="shadow-pitch-axis">
        <span>Ataque</span>
        <span>Direita do time à direita · esquerda à esquerda</span>
        <span>Defesa</span>
      </p>
      <div className="shadow-pitch" aria-label="Campo tático, ataque para cima">
        <div className="shadow-pitch-lines" aria-hidden="true">
          <span className="shadow-pitch-mid" />
          <span className="shadow-pitch-circle" />
          <span className="shadow-pitch-box shadow-pitch-box-top" />
          <span className="shadow-pitch-box shadow-pitch-box-bottom" />
        </div>

        {slots.map((slot) => {
          const playerId = assignments[slot.id];
          const player = playerId ? playersById.get(playerId) : undefined;
          const isSelected = selectedSlotId === slot.id;
          const isDragOver = dragOverSlotId === slot.id;
          const isPlacementTarget = Boolean(placementPlayerId);
          const compareId = compareAssignments?.[slot.id];
          const comparePlayer = compareId ? playersById.get(compareId) ?? null : compareAssignments ? null : undefined;

          return (
            <div
              key={slot.id}
              className={`shadow-pitch-slot${isSelected ? " selected" : ""}${isDragOver ? " drag-over" : ""}${isPlacementTarget ? " placement-mode" : ""}${player ? " filled" : " empty"}`}
              style={{
                left: `${slot.x}%`,
                top: `${slot.y}%`,
                zIndex: isSelected || isDragOver ? 40 : Math.round(slot.y),
              }}
              onDragOver={(e) => handleDragOver(e, slot.id)}
              onDragLeave={() => setDragOverSlotId((id) => (id === slot.id ? null : id))}
              onDrop={(e) => handleDrop(e, slot)}
            >
              <span className="shadow-slot-label">{slot.label}</span>
              {player ? (
                <div
                  className="shadow-slot-draggable"
                  draggable={editable}
                  onDragStart={(e) => handleDragStart(e, player.player_id, slot.id)}
                  onClick={() => handleSlotClick(slot)}
                >
                  <ShadowPlayerTooltip
                    player={player}
                    compareWith={comparePlayer}
                    profileLeague={player.sourceLeague}
                    profileSeason={profileSeason}
                    viewAs={slot.families[0]}
                    viewAsLabel={slot.label}
                    block
                  >
                    <PitchToken player={player} />
                  </ShadowPlayerTooltip>
                </div>
              ) : (
                <button
                  type="button"
                  className="shadow-slot-hit"
                  aria-label={editable ? `Escalar titular em ${slot.label}` : slot.label}
                  onClick={() => handleSlotClick(slot)}
                >
                  <span className="shadow-slot-empty" />
                </button>
              )}
              {editable ? (
                <button
                  type="button"
                  className="shadow-slot-plus"
                  aria-label={player ? `Adicionar reserva em ${slot.label}` : `Escalar titular em ${slot.label}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onAddReserve(slot);
                  }}
                >
                  <i className="fa-solid fa-plus" aria-hidden="true" />
                </button>
              ) : null}
              <SlotReserves
                ids={reservesBySlot?.[slot.id] ?? []}
                playersById={playersById}
                editable={editable}
                selectedId={selectedReserveId}
                onSelect={(playerId) => onSelectReserve?.(playerId, slot.id)}
              />
              {editable && player && isSelected ? (
                <button
                  type="button"
                  className="shadow-slot-clear"
                  aria-label={`Remover ${player.name} da posição`}
                  onClick={() => onAssign(slot.id, null)}
                >
                  <i className="fa-solid fa-xmark" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      {editable && placementPlayerId ? (
        <p className="shadow-pitch-hint">
          <i className="fa-solid fa-location-dot" aria-hidden="true" /> Clique na posição para escalar o reserva
        </p>
      ) : editable ? (
        <p className="shadow-pitch-hint">
          Arraste entre posições · + escala titular ou adiciona reserva · reservas listados sob cada titular
        </p>
      ) : (
        <p className="shadow-pitch-hint">
          Titulares pelos minutos em cada posição · reservas no banco
        </p>
      )}
    </div>
  );
}

export function BenchStrip({
  playerIds,
  playersById,
  placementPlayerId,
  profileSeason,
  onPlace,
  onRemove,
  onDropStart,
}: {
  playerIds: string[];
  playersById: Map<string, PlayerSearchRow>;
  placementPlayerId: string | null;
  profileSeason?: string;
  onPlace: (playerId: string | null) => void;
  onRemove: (playerId: string) => void;
  onDropStart?: (playerId: string) => void;
}) {
  if (!playerIds.length) {
    return <p className="shadow-bench-empty">Nenhum reserva — adicione atletas pelo botão + no perfil.</p>;
  }

  return (
    <ul className="shadow-bench-list">
      {playerIds.map((id) => {
        const player = playersById.get(id);
        if (!player) return null;
        const placing = placementPlayerId === id;
        return (
          <li key={id}>
            <div
              className="shadow-bench-draggable"
              draggable
              onDragStart={(e) => {
                writeShadowDrag(e.dataTransfer, id, null);
                onDropStart?.(id);
              }}
            >
              <ShadowPlayerTooltip player={player} profileLeague={player.sourceLeague} profileSeason={profileSeason} block>
                <ShadowPlayerChip
                  player={player}
                  size="md"
                  selected={placing}
                  onClick={() => onPlace(placing ? null : id)}
                  onRemove={() => onRemove(id)}
                />
              </ShadowPlayerTooltip>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
