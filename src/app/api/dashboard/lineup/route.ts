import { normalizeUserId, userIdMatch } from "@/lib/db/user-id.mjs";
import { readJsonBody } from "@/lib/api/read-json";
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { getDb } from "@/lib/mongodb";
import { saveLineupSchema } from "@/lib/validations";
import type { LineupFormation, LineupSlotId } from "@/types/auction";
import {
  listUserLineupRooms,
  resolveUserRosterForRoom,
  type BoughtPlayer,
} from "@/services/dashboard.service";

const DEFAULT_FORMATION = "4-3-3";

function getFormationSlots(formationInput: string): LineupSlotId[] {
  const isValidPattern = /^\d(?:-\d){1,4}$/.test(formationInput);
  const parsedLines = isValidPattern
    ? formationInput.split("-").map((part) => Number(part))
    : [];
  const totalOutfieldPlayers = parsedLines.reduce((sum, line) => sum + line, 0);
  const isValid = isValidPattern && totalOutfieldPlayers === 10;
  // Fallback keeps API resilient if stale or custom invalid formations are stored.
  const formation = isValid ? formationInput : DEFAULT_FORMATION;
  const lines = formation.split("-").map((part) => Number(part));
  const slots: LineupSlotId[] = ["gk"];

  lines.forEach((count, lineIndex) => {
    for (let playerIndex = 1; playerIndex <= count; playerIndex += 1) {
      slots.push(`line${lineIndex + 1}-p${playerIndex}`);
    }
  });

  return slots;
}

type BoughtPlayerLocal = BoughtPlayer;

const DEFENCE_POSITIONS = new Set(["CB", "LB", "RB", "LWB", "RWB"]);
const MIDFIELD_POSITIONS = new Set(["CDM", "CM", "CAM", "LM", "RM"]);
const ATTACK_POSITIONS = new Set(["ST", "CF", "LW", "RW"]);

async function loadPositions(db: Awaited<ReturnType<typeof getDb>>, playerIds: string[]) {
  const map = new Map<string, string>();
  if (!playerIds.length) return map;
  const docs = await db
    .collection("players")
    .find({ playerId: { $in: playerIds } })
    .project({ playerId: 1, position: 1 })
    .toArray();
  for (const doc of docs) {
    if (doc.playerId && doc.position && !map.has(String(doc.playerId))) {
      map.set(String(doc.playerId), String(doc.position).trim().toUpperCase());
    }
  }
  return map;
}

function pickAutoSlot(
  position: string | undefined,
  slots: LineupSlotId[],
  taken: Set<string>,
  lineCount: number
): string | null {
  const isFree = (slotId: string) => !taken.has(slotId);

  if (position === "GK") {
    return isFree("gk") ? "gk" : null;
  }

  const lineSlots = (line: number) =>
    slots.filter((s) => s.startsWith(`line${line}-`) && isFree(s));
  const range = (from: number, to: number) =>
    Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

  let preferredLines: number[] = [];
  if (position && DEFENCE_POSITIONS.has(position)) preferredLines = [1];
  else if (position && ATTACK_POSITIONS.has(position)) preferredLines = [lineCount];
  else if (position && MIDFIELD_POSITIONS.has(position)) {
    const mids = range(2, lineCount - 1);
    preferredLines = position === "CAM" ? [...mids].reverse() : mids;
  }

  for (const line of preferredLines) {
    const free = lineSlots(line);
    if (free.length) return free[0];
  }

  // Fallback: any free outfield slot (never the GK slot).
  return slots.find((s) => s !== "gk" && isFree(s)) ?? null;
}

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();
  const requestedRoomId = request.nextUrl.searchParams.get("roomId")?.trim() || undefined;
  const rooms = await listUserLineupRooms(db, session.user.id);
  const { roomId, playersBought } = await resolveUserRosterForRoom(
    db,
    session.user.id,
    requestedRoomId ?? rooms[0]?.roomId
  );

  if (!roomId) {
    return NextResponse.json({
      roomId: null,
      rooms,
      formation: DEFAULT_FORMATION,
      starters: [],
      bench: [],
      availablePlayers: [],
      updatedAt: null,
    });
  }
  const lineupsCollection = db.collection("lineups");
  const existing = await lineupsCollection.findOne({ userId: userIdMatch(session.user.id), roomId });

  const formation = (existing?.formation as LineupFormation | undefined) ?? DEFAULT_FORMATION;
  const slots = getFormationSlots(formation);

  const ownedSet = new Set(playersBought.map((p) => p.playerId));
  const persistedStarters = Array.isArray(existing?.starters)
    // Keep only starters that are valid for the chosen formation and still owned by the manager.
    ? existing.starters.filter(
        (entry: { slotId?: string; playerId?: string }) =>
          entry.slotId &&
          entry.playerId &&
          slots.includes(entry.slotId as LineupSlotId) &&
          ownedSet.has(String(entry.playerId))
      )
    : [];

  const seen = new Set<string>();
  const normalizedStarters: Array<{ slotId: LineupSlotId; playerId: string }> = [];

  for (const slotId of slots) {
    const existingForSlot = persistedStarters.find(
      (entry: { slotId?: string; playerId?: string }) => entry.slotId === slotId
    );

    if (existingForSlot && !seen.has(String(existingForSlot.playerId))) {
      normalizedStarters.push({ slotId, playerId: String(existingForSlot.playerId) });
      seen.add(String(existingForSlot.playerId));
    }
  }

  if (normalizedStarters.length < 11) {
    // Auto-fill missing slots from purchased players to keep a complete initial XI.
    // Placement is position-aware: GK only in the GK slot, outfielders in their matching line.
    const positionById = await loadPositions(db, playersBought.map((p) => p.playerId));
    const taken = new Set<string>(normalizedStarters.map((s) => s.slotId));
    const lineCount = slots.reduce((max, s) => {
      const m = /^line(\d+)-/.exec(s);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 0);

    for (const player of playersBought) {
      if (normalizedStarters.length >= 11) break;
      if (seen.has(player.playerId)) continue;
      const slotId = pickAutoSlot(positionById.get(player.playerId), slots, taken, lineCount);
      if (!slotId) continue; // stays on the bench
      taken.add(slotId);
      normalizedStarters.push({ slotId, playerId: player.playerId });
      seen.add(player.playerId);
    }
  }

  return NextResponse.json({
    roomId,
    rooms,
    formation,
    starters: normalizedStarters,
    bench: toBench(playersBought, normalizedStarters.map((s) => s.playerId)),
    availablePlayers: playersBought,
    updatedAt: existing?.updatedAt ? new Date(existing.updatedAt).toISOString() : null,
  });
}

function toBench(playersBought: BoughtPlayerLocal[], starterPlayerIds: string[]) {
  const starterSet = new Set(starterPlayerIds);
  return playersBought.filter((player) => !starterSet.has(player.playerId));
}

export async function PUT(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsedBody = await readJsonBody(request);

  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const parsed = saveLineupSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
      { status: 400 }
    );
  }

  const { roomId, formation, starters } = parsed.data;
  const slots = getFormationSlots(formation);

  const slotSet = new Set(starters.map((entry) => entry.slotId));
  // Reject duplicate slots and slots that do not belong to this formation.
  if (slotSet.size !== starters.length || starters.some((entry) => !slots.includes(entry.slotId as LineupSlotId))) {
    return NextResponse.json(
      { error: "Starter slots do not match selected formation" },
      { status: 400 }
    );
  }

  const starterPlayerIds = starters.map((entry) => entry.playerId);
  // Duplicate players across slots are not allowed, even with valid slot IDs.
  if (new Set(starterPlayerIds).size !== starterPlayerIds.length) {
    return NextResponse.json({ error: "Duplicate starter players are not allowed" }, { status: 400 });
  }

  const db = await getDb();
  const stats = await db.collection("managerStats").findOne({ userId: userIdMatch(session.user.id), roomId });
  const playersBought = Array.isArray(stats?.playersBought) ? (stats.playersBought as BoughtPlayer[]) : [];

  const ownedSet = new Set(playersBought.map((player) => player.playerId));
  // Server-side ownership guard prevents forged lineup payloads.
  const hasForeignPlayer = starterPlayerIds.some((playerId) => !ownedSet.has(playerId));
  if (hasForeignPlayer) {
    return NextResponse.json({ error: "Lineup contains players not owned by you" }, { status: 400 });
  }

  await db.collection("lineups").updateOne(
    { userId: userIdMatch(session.user.id), roomId },
    {
      $set: {
        userId: normalizeUserId(session.user.id),
        roomId,
        formation,
        starters,
        updatedAt: new Date(),
      },
      $setOnInsert: {
        createdAt: new Date(),
      },
    },
    { upsert: true }
  );

  return NextResponse.json({
    ok: true,
    message: "Lineup saved",
    bench: toBench(playersBought, starterPlayerIds),
  });
}
