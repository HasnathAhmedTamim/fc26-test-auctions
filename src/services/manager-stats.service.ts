import { Db } from "mongodb";
import { normalizeUserId, userIdMatch } from "@/lib/db/user-id.mjs";
import { notifyRoomLifecycle } from "@/lib/auction/runtime-bridge";
import { findRoomById } from "@/services/auction.service";
import { findPlayerById } from "@/services/player.service";
import { findUserById } from "@/services/user.service";

type ManagerPlayer = {
  playerId: string;
  playerName: string;
  amount: number;
};

async function createAuditEntry(
  db: Db,
  input: {
    roomId: string;
    userId: string;
    userName: string;
    action: "add" | "remove" | "adjust-budget" | "room-end" | "room-reset";
    message: string;
  }
) {
  await db.collection("adminAuditLog").insertOne({
    roomId: input.roomId,
    userId: input.userId,
    userName: input.userName,
    action: input.action,
    message: input.message,
    createdAt: new Date().toISOString(),
  });
}

function isDuplicateKey(error: unknown) {
  return (error as { code?: number })?.code === 11000;
}

// Creates the roster document if missing without touching existing data. All later edits are
// targeted atomic operators, so they cannot clobber concurrent sales ($inc/$push by the socket runtime).
async function ensureStatsDoc(db: Db, roomId: string, userId: string, userName: string) {
  try {
    await db.collection("managerStats").updateOne(
      { roomId, userId: userIdMatch(userId) },
      {
        $setOnInsert: {
          userId: normalizeUserId(userId),
          userName,
          budgetSpent: 0,
          playersBought: [],
          createdAt: new Date(),
        },
      },
      { upsert: true }
    );
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
  }
}

export async function getManagerRoster(db: Db, roomId: string) {
  const [room, users, stats] = await Promise.all([
    findRoomById(db, roomId),
    db.collection("users").find({ role: "manager" }).sort({ name: 1 }).toArray(),
    db.collection("managerStats").find({ roomId }).toArray(),
  ]);

  if (!room) return null;

  const managers = new Map<string, {
    userId: string;
    userName: string;
    email: string;
    budgetSpent: number;
    playersBought: ManagerPlayer[];
  }>();

  for (const user of users) {
    managers.set(String(user._id), {
      userId: String(user._id),
      userName: String(user.name ?? "Unknown Manager"),
      email: String(user.email ?? ""),
      budgetSpent: 0,
      playersBought: [],
    });
  }

  for (const stat of stats) {
    const userId = String(stat.userId ?? "");
    const existing = managers.get(userId);
    const playersBought = Array.isArray(stat.playersBought)
      ? stat.playersBought.map((player: { playerId?: string; playerName?: string; amount?: number }) => ({
          playerId: String(player.playerId ?? ""),
          playerName: String(player.playerName ?? "Unknown Player"),
          amount: Number(player.amount ?? 0),
        }))
      : [];

    managers.set(userId, {
      userId,
      userName: String(stat.userName ?? existing?.userName ?? "Unknown Manager"),
      email: existing?.email ?? "",
      budgetSpent: Number(stat.budgetSpent ?? 0),
      playersBought,
    });
  }

  return {
    room: {
      roomId: room.roomId,
      name: room.name,
      budget: Number(room.budget ?? 0),
      maxPlayers: Number(room.maxPlayers ?? 0),
      status: room.status,
    },
    managers: [...managers.values()].sort((a, b) => a.userName.localeCompare(b.userName)),
  };
}

export async function mutateManagerStats(
  db: Db,
  input: {
    roomId: string;
    userId: string;
    action: "add" | "remove" | "adjust-budget";
    playerId?: string;
    amount?: number;
    adjustment?: number;
  }
) {
  const room = await findRoomById(db, input.roomId);
  if (!room) {
    return { ok: false as const, status: 404, error: "Room not found" };
  }

  const userId = normalizeUserId(input.userId);
  const statsCollection = db.collection("managerStats");
  const existingStat = await statsCollection.findOne({
    roomId: input.roomId,
    userId: userIdMatch(userId),
  });
  const user = await findUserById(db, userId);
  const userName = String(existingStat?.userName ?? user?.name ?? "Unknown Manager");

  if (input.action === "add") {
    const playerId = String(input.playerId ?? "");
    const player = await findPlayerById(db, playerId);
    if (!player) {
      return { ok: false as const, status: 404, error: "Player not found" };
    }

    const alreadyOwned = existingStat?.playersBought?.some(
      (owned: { playerId?: string }) => String(owned.playerId ?? "") === playerId
    );
    if (alreadyOwned) {
      return { ok: false as const, status: 409, error: `${userName} already has ${player.name}` };
    }

    const amount = Number.isFinite(input.amount) && (input.amount ?? 0) >= 0
      ? Number(input.amount)
      : Number(player.price ?? 0);
    const budgetLimit = Number(room.budget ?? 0);
    const maxPlayers = Number(room.maxPlayers ?? 0);
    const currentPlayersBought = Array.isArray(existingStat?.playersBought)
      ? existingStat.playersBought.length
      : 0;

    if (maxPlayers > 0 && currentPlayersBought >= maxPlayers) {
      return {
        ok: false as const,
        status: 409,
        error: `${userName} already reached the room squad limit (${maxPlayers}).`,
      };
    }

    const nextBudgetSpent = Number(existingStat?.budgetSpent ?? 0) + amount;
    if (budgetLimit > 0 && nextBudgetSpent > budgetLimit) {
      return {
        ok: false as const,
        status: 409,
        error: `Cannot add ${player.name}. ${userName} would exceed room budget (${budgetLimit}).`,
      };
    }

    const current = room.currentPlayer as { id?: unknown } | null | undefined;
    if (
      current &&
      String(current.id ?? "") === playerId &&
      ["live", "paused", "settling"].includes(String(room.status))
    ) {
      return {
        ok: false as const,
        status: 409,
        error: `${player.name} is currently being auctioned in this room.`,
      };
    }

    // 1) Claim the player in soldPlayers so the auction can never sell them again.
    const soldPlayers = db.collection("soldPlayers");
    if (await soldPlayers.findOne({ roomId: input.roomId, playerId })) {
      return { ok: false as const, status: 409, error: `${player.name} is already sold in this room.` };
    }
    try {
      await soldPlayers.insertOne({
        roomId: input.roomId,
        playerId,
        playerName: String(player.name ?? "Unknown Player"),
        winnerId: userId,
        winnerName: userName,
        amount,
        source: "admin",
        createdAt: new Date().toISOString(),
      });
    } catch (error) {
      if (isDuplicateKey(error)) {
        return { ok: false as const, status: 409, error: `${player.name} is already sold in this room.` };
      }
      throw error;
    }

    try {
      // 2) Atomic, guarded push + inc. Guards are re-evaluated by MongoDB against the live
      // document, so a sale that landed since our read is respected instead of overwritten.
      await ensureStatsDoc(db, input.roomId, userId, userName);
      const guards: Record<string, unknown>[] = [];
      if (budgetLimit > 0) {
        guards.push({ $lte: [{ $add: [{ $ifNull: ["$budgetSpent", 0] }, amount] }, budgetLimit] });
      }
      if (maxPlayers > 0) {
        guards.push({ $lt: [{ $size: { $ifNull: ["$playersBought", []] } }, maxPlayers] });
      }
      const pushResult = await statsCollection.updateOne(
        {
          roomId: input.roomId,
          userId: userIdMatch(userId),
          "playersBought.playerId": { $ne: playerId },
          ...(guards.length ? { $expr: { $and: guards } } : {}),
        },
        {
          $push: {
            playersBought: { playerId, playerName: String(player.name ?? "Unknown Player"), amount },
          },
          $inc: { budgetSpent: amount },
          $set: { userId, updatedAt: new Date() },
        } as never
      );

      if (!pushResult.matchedCount) {
        // Guard failed: release the claim and explain why from the current document.
        await soldPlayers.deleteOne({ roomId: input.roomId, playerId, winnerId: userId });
        const fresh = await statsCollection.findOne({
          roomId: input.roomId,
          userId: userIdMatch(userId),
        });
        const freshBought = Array.isArray(fresh?.playersBought) ? fresh.playersBought : [];
        if (freshBought.some((owned: { playerId?: string }) => String(owned.playerId ?? "") === playerId)) {
          return { ok: false as const, status: 409, error: `${userName} already has ${player.name}` };
        }
        if (maxPlayers > 0 && freshBought.length >= maxPlayers) {
          return {
            ok: false as const,
            status: 409,
            error: `${userName} already reached the room squad limit (${maxPlayers}).`,
          };
        }
        return {
          ok: false as const,
          status: 409,
          error: `Cannot add ${player.name}. ${userName} would exceed room budget (${budgetLimit}).`,
        };
      }
    } catch (error) {
      await soldPlayers
        .deleteOne({ roomId: input.roomId, playerId, winnerId: userId })
        .catch(() => undefined);
      throw error;
    }

    await createAuditEntry(db, {
      roomId: input.roomId,
      userId,
      userName,
      action: "add",
      message: `Admin added ${player.name} to your squad for ${amount} coins.`,
    });

    return { ok: true as const, message: `${player.name} added to ${userName}` };
  }

  if (input.action === "adjust-budget") {
    const adjustment = Number(input.adjustment ?? 0);
    if (!Number.isFinite(adjustment)) {
      return { ok: false as const, status: 400, error: "Invalid adjustment value" };
    }

    const currentSpent = Number(existingStat?.budgetSpent ?? 0);
    const budgetLimit = Number(room.budget ?? 0);
    const newBudgetSpent = Math.max(0, currentSpent + adjustment);

    if (adjustment > 0 && budgetLimit > 0 && newBudgetSpent > budgetLimit) {
      return {
        ok: false as const,
        status: 409,
        error: `Adjusted spent budget cannot exceed room budget (${budgetLimit}).`,
      };
    }

    // Atomic pipeline update relative to the live value (floored at 0, capped by the room budget).
    await ensureStatsDoc(db, input.roomId, userId, userName);
    const adjusted = await statsCollection.findOneAndUpdate(
      {
        roomId: input.roomId,
        userId: userIdMatch(userId),
        ...(adjustment > 0 && budgetLimit > 0
          ? { $expr: { $lte: [{ $add: [{ $ifNull: ["$budgetSpent", 0] }, adjustment] }, budgetLimit] } }
          : {}),
      },
      [
        {
          $set: {
            userId,
            budgetSpent: { $max: [0, { $add: [{ $ifNull: ["$budgetSpent", 0] }, adjustment] }] },
            updatedAt: new Date(),
          },
        },
      ],
      { returnDocument: "after" }
    );
    if (!adjusted) {
      return {
        ok: false as const,
        status: 409,
        error: `Adjusted spent budget cannot exceed room budget (${budgetLimit}).`,
      };
    }
    const settledBudgetSpent = Number(adjusted.budgetSpent ?? newBudgetSpent);

    const direction = adjustment >= 0 ? `+${adjustment}` : String(adjustment);
    await createAuditEntry(db, {
      roomId: input.roomId,
      userId,
      userName,
      action: "adjust-budget",
      message: `Admin adjusted your spent budget by ${direction} coins. New spent total: ${settledBudgetSpent}.`,
    });

    return {
      ok: true as const,
      message: `Budget adjusted (${direction}) → ${settledBudgetSpent} spent for ${userName}`,
    };
  }

  if (!existingStat) {
    return { ok: false as const, status: 404, error: "Manager roster not found" };
  }

  const playerId = String(input.playerId ?? "");
  const playersBought: ManagerPlayer[] = Array.isArray(existingStat.playersBought)
    ? [...existingStat.playersBought]
    : [];
  const playerIndex = playersBought.findIndex(
    (owned) => String(owned.playerId ?? "") === playerId
  );

  if (playerIndex === -1) {
    return { ok: false as const, status: 404, error: "Player not found in roster" };
  }

  const removedPlayer = playersBought[playerIndex];
  const removedAmount = Number(removedPlayer?.amount ?? 0);
  const matching = playersBought.filter(
    (owned) =>
      String(owned.playerId ?? "") === playerId && Number(owned.amount ?? 0) === removedAmount
  ).length;

  // Atomic pull + refund. The $expr asserts the roster still holds exactly what we read;
  // otherwise a concurrent change happened and we report a conflict instead of guessing.
  const pulled = await statsCollection.updateOne(
    {
      roomId: input.roomId,
      userId: userIdMatch(userId),
      $expr: {
        $eq: [
          {
            $size: {
              $filter: {
                input: { $ifNull: ["$playersBought", []] },
                cond: {
                  $and: [
                    { $eq: [{ $toString: "$$this.playerId" }, playerId] },
                    { $eq: ["$$this.amount", removedAmount] },
                  ],
                },
              },
            },
          },
          matching,
        ],
      },
    },
    {
      $pull: { playersBought: { playerId, amount: removedAmount } },
      $inc: { budgetSpent: -(removedAmount * matching) },
      $set: { userId, updatedAt: new Date() },
    } as never
  );
  if (!pulled.matchedCount) {
    return {
      ok: false as const,
      status: 409,
      error: "Roster changed while removing the player. Refresh and try again.",
    };
  }
  // Never leave a negative budget behind if legacy data was inconsistent.
  await statsCollection.updateOne(
    { roomId: input.roomId, userId: userIdMatch(userId), budgetSpent: { $lt: 0 } },
    { $set: { budgetSpent: 0 } }
  );
  // Free the player so the auction can sell them again.
  await db.collection("soldPlayers").deleteOne({ roomId: input.roomId, playerId });

  await createAuditEntry(db, {
    roomId: input.roomId,
    userId,
    userName,
    action: "remove",
    message: `Admin removed ${removedPlayer.playerName} from your squad and refunded ${removedAmount * matching} coins from spent budget.`,
  });

  return {
    ok: true as const,
    message: `${removedPlayer.playerName} removed from ${userName}`,
  };
}

export async function mutateRoomLifecycle(
  db: Db,
  roomId: string,
  action: "end" | "reset"
) {
  const room = await findRoomById(db, roomId);
  if (!room) {
    return { ok: false as const, status: 404, error: "Room not found" };
  }

  if (action === "end") {
    await db.collection("auctionRooms").updateOne(
      { roomId },
      { $set: { status: "ended", endsAt: null, updatedAt: new Date() } }
    );
    await notifyRoomLifecycle(roomId, "end");
    await createAuditEntry(db, {
      roomId,
      userId: "room",
      userName: "Room",
      action: "room-end",
      message: `Admin ended room ${room.name ?? roomId}.`,
    });
    return { ok: true as const, message: "Room ended" };
  }

  await db.collection("auctionRooms").updateOne(
    { roomId },
    {
      $set: {
        status: "waiting",
        currentPlayer: null,
        currentBid: 0,
        highestBidderId: null,
        highestBidderName: null,
        endsAt: null,
        updatedAt: new Date(),
      },
    }
  );
  await notifyRoomLifecycle(roomId, "reset");
  await createAuditEntry(db, {
    roomId,
    userId: "room",
    userName: "Room",
    action: "room-reset",
    message: `Admin reset room ${room.name ?? roomId} back to waiting.`,
  });

  return { ok: true as const, message: "Room reset to waiting" };
}

export async function getManagerRoomState(db: Db, roomId: string, userId: string) {
  const room = await findRoomById(db, roomId);
  if (!room) return null;

  const stats = await db.collection("managerStats").findOne({ roomId, userId: userIdMatch(userId) });
  const auditEntries = await db
    .collection("adminAuditLog")
    .find({ roomId, $or: [{ userId }, { userId: "room" }] })
    .sort({ createdAt: -1 })
    .limit(10)
    .toArray();

  const playersBought = Array.isArray(stats?.playersBought) ? stats.playersBought : [];
  const budgetLimit = Number(room.budget ?? 2000);
  const budgetSpent = Number(stats?.budgetSpent ?? 0);
  const maxPlayers = Number(room.maxPlayers ?? 24);

  return {
    budgetLimit,
    budgetSpent,
    budgetLeft: Math.max(0, budgetLimit - budgetSpent),
    maxPlayers,
    playersBought: playersBought.length,
    squadSlotsLeft: Math.max(0, maxPlayers - playersBought.length),
    auditEntries: auditEntries.map((entry) => ({
      id: String(entry._id),
      message: String(entry.message ?? "Admin updated this room."),
      timestamp: String(entry.createdAt ?? new Date().toISOString()),
    })),
  };
}
