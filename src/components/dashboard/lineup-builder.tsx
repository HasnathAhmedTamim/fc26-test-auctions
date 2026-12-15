"use client";

import { useCallback, useEffect, useMemo, useState, type DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { LINEUP_FORMATIONS, type LineupFormation, type LineupStarter } from "@/types/auction";

const PRESET_FORMATIONS = [...LINEUP_FORMATIONS] as string[];

type SlotLayout = {
  slotId: string;
  label: string;
};

type FormationRow = {
  rowId: string;
  slots: SlotLayout[];
};

function parseFormation(value: string) {
  // Accept tactical strings such as 4-3-3 or 4-2-3-1.
  if (!/^\d(?:-\d){1,4}$/.test(value)) return null;
  const lines = value.split("-").map((part) => Number(part));
  const sum = lines.reduce((acc, line) => acc + line, 0);
  // Outfield total must be 10 because goalkeeper is fixed.
  if (sum !== 10) return null;
  return lines;
}

function getFormationRows(formation: string): FormationRow[] {
  // Generate slot layout rows from formation digits plus a fixed goalkeeper row.
  const parsed = parseFormation(formation) ?? [4, 3, 3];
  const rows: FormationRow[] = [];

  parsed.forEach((count, lineIndex) => {
    const row: FormationRow = {
      rowId: `line${lineIndex + 1}`,
      slots: [],
    };

    for (let i = 0; i < count; i += 1) {
      row.slots.push({
        slotId: `line${lineIndex + 1}-p${i + 1}`,
        label: `L${lineIndex + 1}`,
      });
    }

    rows.push(row);
  });

  // Render from forwards to defenders so the pitch visually matches broadcast orientation.
  rows.reverse();

  rows.push({
    rowId: "gk-row",
    slots: [{ slotId: "gk", label: "GK" }],
  });

  return rows;
}

type LineupPlayer = {
  playerId: string;
  playerName: string;
  amount: number;
};

type LineupResponse = {
  roomId: string | null;
  rooms?: Array<{ roomId: string; roomName: string; playersCount: number }>;
  formation: string;
  starters: LineupStarter[];
  availablePlayers: LineupPlayer[];
};

export function LineupBuilder() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [roomId, setRoomId] = useState<string | null>(null);
  const [roomOptions, setRoomOptions] = useState<Array<{ roomId: string; roomName: string; playersCount: number }>>([]);
  const [formation, setFormation] = useState<string>("4-3-3");
  const [formationInput, setFormationInput] = useState("4-3-3");
  const [availablePlayers, setAvailablePlayers] = useState<LineupPlayer[]>([]);
  const [starterMap, setStarterMap] = useState<Record<string, string>>({});
  const [selectedBenchPlayerId, setSelectedBenchPlayerId] = useState<string | null>(null);

  function assignPlayerToSlot(slotId: string, playerId: string, fromSlot?: string) {
    setStarterMap((prev) => {
      const next = { ...prev };
      const targetPlayer = next[slotId];

      for (const slot of Object.keys(next)) {
        if (next[slot] === playerId) delete next[slot];
      }

      next[slotId] = playerId;

      if (fromSlot && fromSlot !== slotId && targetPlayer) {
        next[fromSlot] = targetPlayer;
      }

      return next;
    });
    setSelectedBenchPlayerId(null);
  }

  function handleSlotTap(slotId: string) {
    if (selectedBenchPlayerId) {
      assignPlayerToSlot(slotId, selectedBenchPlayerId);
      return;
    }

    if (starterMap[slotId]) {
      setSelectedBenchPlayerId(null);
      setStarterMap((prev) => {
        const next = { ...prev };
        delete next[slotId];
        return next;
      });
    }
  }

  const loadLineup = useCallback(async (targetRoomId?: string) => {
    setLoading(true);
    setError("");

    const query = targetRoomId ? `?roomId=${encodeURIComponent(targetRoomId)}` : "";
    const res = await fetch(`/api/dashboard/lineup${query}`, { cache: "no-store" });
    const data = (await res.json()) as LineupResponse & { error?: string };
    setLoading(false);

    if (!res.ok) {
      setError(data.error ?? "Failed to load lineup");
      return;
    }

    setRoomOptions(Array.isArray(data.rooms) ? data.rooms : []);
    setRoomId(data.roomId);
    setFormation(data.formation);
    setFormationInput(data.formation);
    setAvailablePlayers(Array.isArray(data.availablePlayers) ? data.availablePlayers : []);

    const nextMap: Record<string, string> = {};
    // Starter map is the canonical local state: slotId -> playerId.
    for (const starter of data.starters ?? []) {
      nextMap[starter.slotId] = starter.playerId;
    }
    setStarterMap(nextMap);
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void loadLineup();
    }, 0);

    return () => window.clearTimeout(timeout);
  }, [loadLineup]);

  const formationRows = useMemo(() => getFormationRows(formation), [formation]);
  const currentSlots = useMemo(() => formationRows.flatMap((row) => row.slots), [formationRows]);

  const usedPlayerIds = useMemo(() => new Set(Object.values(starterMap).filter(Boolean)), [starterMap]);

  const benchPlayers = useMemo(
    () => availablePlayers.filter((player) => !usedPlayerIds.has(player.playerId)),
    [availablePlayers, usedPlayerIds]
  );

  const playersById = useMemo(() => new Map(availablePlayers.map((p) => [p.playerId, p])), [availablePlayers]);

  function onDragStart(event: DragEvent<HTMLElement>, playerId: string, fromSlot?: string) {
    event.dataTransfer.setData("playerId", playerId);
    event.dataTransfer.setData("fromSlot", fromSlot ?? "");
  }

  function allowDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
  }

  function dropToSlot(event: DragEvent<HTMLElement>, slotId: string) {
    event.preventDefault();
    const playerId = event.dataTransfer.getData("playerId");
    const fromSlot = event.dataTransfer.getData("fromSlot");
    if (!playerId) return;
    assignPlayerToSlot(slotId, playerId, fromSlot || undefined);
  }

  function applyFormation() {
    const normalized = formationInput.trim();
    const parsed = parseFormation(normalized);
    if (!parsed) {
      setError("Invalid formation. Use patterns like 4-3-3, 4-2-3-1, or 3-4-3.");
      return;
    }

    const nextSlots = getFormationRows(normalized).flatMap((row) => row.slots.map((slot) => slot.slotId));
    setFormation(normalized);
    setError("");

    setStarterMap((prev) => {
      const used = new Set<string>();
      const next: Record<string, string> = {};

      // Keep existing valid assignments first, then place remaining players into free slots.
      for (const slotId of nextSlots) {
        if (prev[slotId] && !used.has(prev[slotId])) {
          next[slotId] = prev[slotId];
          used.add(prev[slotId]);
        }
      }

      for (const playerId of Object.values(prev)) {
        if (used.has(playerId)) continue;
        const freeSlot = nextSlots.find((slotId) => !next[slotId]);
        if (!freeSlot) break;
        next[freeSlot] = playerId;
        used.add(playerId);
      }

      return next;
    });
  }

  function dropToBench(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    const fromSlot = event.dataTransfer.getData("fromSlot");
    if (!fromSlot) return;

    setStarterMap((prev) => {
      const next = { ...prev };
      delete next[fromSlot];
      return next;
    });
  }

  async function saveLineup() {
    if (!roomId) {
      setError("No room found for your profile yet.");
      return;
    }

    const starters = currentSlots
      .map((slot) => ({ slotId: slot.slotId, playerId: starterMap[slot.slotId] }))
      .filter((entry) => Boolean(entry.playerId));

    // API requires exactly 11 occupied slots, including goalkeeper.
    if (starters.length !== 11) {
      setError("You must set exactly 11 players on the pitch.");
      return;
    }

    setSaving(true);
    setError("");
    setMessage("");

    const res = await fetch("/api/dashboard/lineup", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roomId,
        formation: formation as LineupFormation,
        starters,
      }),
    });

    const data = (await res.json()) as { error?: string; message?: string };
    setSaving(false);

    if (!res.ok) {
      setError(data.error ?? "Failed to save lineup");
      return;
    }

    setMessage(data.message ?? "Lineup saved");
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-2xl border border-white/10 bg-white/5" />
        <div className="h-80 animate-pulse rounded-3xl border border-white/10 bg-white/5" />
      </div>
    );
  }

  if (!roomId) {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/5 p-6">
        <p className="text-slate-300">No purchased players found yet.</p>
        <p className="mt-2 text-sm text-slate-400">
          Buy players in an auction room first, then come back here to build your lineup.
        </p>
      </div>
    );
  }

  const activeRoom = roomOptions.find((room) => room.roomId === roomId);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-black">Main Squad Builder</h2>
            <p className="text-xs text-slate-400">
              Room: {activeRoom?.roomName ?? roomId}
            </p>
          </div>
          <p className="rounded-full border border-emerald-300/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
            Formation {formation}
          </p>
        </div>

        {roomOptions.length > 1 ? (
          <label className="mt-3 block">
            <span className="mb-1 block text-xs uppercase tracking-[0.18em] text-slate-400">
              Squad Room
            </span>
            <select
              aria-label="Select room for lineup"
              value={roomId}
              onChange={(event) => {
                void loadLineup(event.target.value);
              }}
              className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm outline-none focus:border-emerald-400/50 md:max-w-sm"
            >
              {roomOptions.map((room) => (
                <option key={room.roomId} value={room.roomId}>
                  {room.roomName} ({room.playersCount} players)
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-[180px_1fr_auto_auto]">
          <select
            aria-label="Select lineup formation"
            value={formation}
            onChange={(event) => {
              const value = event.target.value;
              setFormationInput(value);
              setFormation(value);
            }}
            className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm"
          >
            {PRESET_FORMATIONS.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
          <input
            aria-label="Custom formation pattern"
            value={formationInput}
            onChange={(event) => setFormationInput(event.target.value)}
            className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm"
            placeholder="Custom formation e.g. 4-2-3-1"
          />
          <Button type="button" onClick={applyFormation} variant="outline">
            Apply
          </Button>
          <Button
            type="button"
            onClick={saveLineup}
            disabled={saving}
>
            {saving ? "Saving..." : "Save"}
          </Button>
        </div>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" aria-live="polite" className="text-sm text-emerald-400">
          {message}
        </p>
      ) : null}
      <p className="text-xs text-slate-400 md:hidden">
        Tap a bench player, then tap an empty pitch slot to assign. Tap a filled slot to remove.
      </p>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="rounded-3xl border border-emerald-400/20 bg-[radial-gradient(circle_at_top,rgba(16,185,129,0.25),transparent_45%),linear-gradient(180deg,#0d1f1b,#070f0d)] p-2 sm:p-3 md:p-4">
        <div className="scroll-hint-x overflow-x-auto pb-1">
        <div className="relative mx-auto aspect-5/3 min-w-[300px] w-full max-w-5xl overflow-hidden rounded-3xl border border-white/20 bg-[linear-gradient(180deg,#0e2c24,#102218)]">
          <div className="absolute inset-0 bg-[repeating-linear-gradient(180deg,rgba(255,255,255,0.04)_0,rgba(255,255,255,0.04)_7%,transparent_7%,transparent_14%)]" />
          <div className="absolute left-1/2 top-1/2 h-26 w-26 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/40" />
          <div className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/70" />
          <div className="absolute left-1/2 top-[86%] h-18 w-42 -translate-x-1/2 border border-white/40" />
          <div className="absolute left-1/2 top-[8%] h-18 w-42 -translate-x-1/2 border border-white/40" />

          <div className="relative z-10 flex h-full flex-col justify-between px-2 py-3 md:px-4 md:py-4">
            {formationRows.map((row) => (
              <div key={row.rowId} className="flex items-center justify-evenly gap-1 sm:gap-2">
                {row.slots.map((slot) => {
                  const playerId = starterMap[slot.slotId];
                  const player = playerId ? playersById.get(playerId) : null;

                  return (
                    // Firefox does not start drags from <button>, so drag lives on a wrapper.
                    <div
                      key={slot.slotId}
                      draggable={Boolean(player)}
                      onDragStart={
                        player ? (event) => onDragStart(event, player.playerId, slot.slotId) : undefined
                      }
                      onDragOver={allowDrop}
                      onDrop={(event) => dropToSlot(event, slot.slotId)}
                    >
                    <button
                      type="button"
                      onClick={() => handleSlotTap(slot.slotId)}
                      aria-label={
                        player
                          ? `${slot.label}: ${player.playerName}. Press to remove from the pitch`
                          : selectedBenchPlayerId
                            ? `${slot.label}: empty. Press to place the selected bench player here`
                            : `${slot.label}: empty`
                      }
                      className="min-h-16 cursor-pointer rounded-full"
                    >
                      {player ? (
                        <span className="block w-12 cursor-move rounded-full border-2 border-emerald-300/90 bg-slate-950/75 p-1.5 text-center shadow-[0_0_0_3px_rgba(16,185,129,0.2)] sm:w-16 sm:p-2 md:w-20 lg:w-24">
                          <span className="block truncate text-xs font-semibold text-white">{slot.label}</span>
                          <span className="block truncate text-xs font-bold text-emerald-200">{player.playerName}</span>
                        </span>
                      ) : (
                        <span className="block w-11 rounded-full border-2 border-dashed border-emerald-300/70 bg-black/35 px-1.5 py-1.5 text-center text-xs font-semibold text-emerald-200 sm:w-14 sm:px-2 sm:py-2 md:w-16 md:py-3">
                          {slot.label}
                        </span>
                      )}
                    </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        </div>
        </div>

        <div
          onDragOver={allowDrop}
          onDrop={dropToBench}
          className="rounded-2xl border border-white/10 bg-white/5 p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold">Bench Squad</h3>
            <span className="rounded-full border border-white/10 bg-black/30 px-2 py-1 text-xs text-slate-300">
              {benchPlayers.length} players
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-400">Drag to pitch, or drop starters here.</p>
          {benchPlayers.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">No bench players available.</p>
          ) : (
            <div className="mt-3 grid max-h-130 gap-2 overflow-auto pr-1">
              {benchPlayers.map((player) => (
                <div
                  key={player.playerId}
                  draggable
                  onDragStart={(event) => onDragStart(event, player.playerId)}
                >
                <button
                  type="button"
                  aria-pressed={selectedBenchPlayerId === player.playerId}
                  aria-label={`${player.playerName}, ${player.amount} coins. ${
                    selectedBenchPlayerId === player.playerId ? "Selected" : "Press to select, then choose a pitch slot"
                  }`}
                  onClick={() =>
                    setSelectedBenchPlayerId((prev) =>
                      prev === player.playerId ? null : player.playerId
                    )
                  }
                  className={`w-full cursor-pointer rounded-xl border px-3 py-2 text-left md:cursor-move ${
                    selectedBenchPlayerId === player.playerId
                      ? "border-emerald-400/60 bg-emerald-500/15"
                      : "border-white/10 bg-slate-900"
                  }`}
                >
                  <p className="text-sm font-semibold text-white">{player.playerName}</p>
                  <p className="text-xs text-slate-400">{player.amount} coins</p>
                </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
