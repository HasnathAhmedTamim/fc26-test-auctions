import { isAdminUser } from "../../src/lib/auction-realtime-guards.mjs";
import { hasRoomAccess } from "../../src/lib/auction/room-access.mjs";
import { normalizeUserId, userIdMatch } from "../../src/lib/db/user-id.mjs";
import { toObjectId } from "../lib/db.mjs";

export function createRoomRuntime({ db, io, getAuctionSettings }) {
  // Per-room countdown timers
  const roomTimers = new Map();
  // In-memory remaining time for live rooms (for users joining mid-round)
  const roomTimeLeft = new Map();
  // Absolute deadline (epoch ms) for live rooms; the DB copy lives in auctionRooms.endsAt
  const roomEndsAt = new Map();
  // Users who opted out for the current player in each room
  const roomOptOuts = new Map();
  // Per-room last bid timestamps: roomId -> Map<userId, epochMs>
  const roomBidCooldowns = new Map();

  // Connected managers per room: roomId -> Map<userId, { role, userName, socketId }>
  const roomConnectedManagers = new Map();

  function getSocketUser(socket) {
    return socket.data?.user ?? null;
  }

  async function requireSocketAdmin(socket) {
    const user = getSocketUser(socket);
    if (!isAdminUser(user)) {
      socket.emit("auction:error", { message: "Admin permissions required." });
      return false;
    }

    // Re-check the role in the DB: the connect-time role may be stale (demoted/deleted users).
    try {
      const userObjectId = toObjectId(user.id);
      const persisted = userObjectId
        ? await db.collection("users").findOne({ _id: userObjectId }, { projection: { role: 1 } })
        : null;
      if (persisted?.role !== "admin") {
        socket.data.user = { ...user, role: persisted ? "manager" : "none" };
        socket.emit("auction:error", { message: "Admin permissions required." });
        if (!persisted) socket.disconnect(true);
        return false;
      }
    } catch (error) {
      console.error("Admin role re-check failed:", error);
      socket.emit("auction:error", { message: "Could not verify admin permissions." });
      return false;
    }

    return true;
  }

  function ensureSocketJoinedRoom(socket, roomId) {
    if (!socket.rooms.has(roomId)) {
      socket.emit("auction:error", {
        message: "Join the room before performing this action.",
      });
      return false;
    }

    return true;
  }

  async function ensureSocketRoomAccess(socket, roomId) {
    const socketUser = getSocketUser(socket);
    if (!socketUser) {
      socket.emit("auction:error", { message: "Unauthorized socket connection." });
      socket.disconnect(true);
      return false;
    }

    if (!ensureSocketJoinedRoom(socket, roomId)) {
      return false;
    }

    if (socketUser.role === "admin") {
      return true;
    }

    // Managers must have explicit per-room access grants.
    const roomAccess = await hasRoomAccess(db, {
      roomId,
      userId: socketUser.id,
      role: socketUser.role,
    });
    if (!roomAccess) {
      socket.emit("auction:error", {
        message: "You are not allowed to access this room.",
      });
      return false;
    }

    return true;
  }

  function clearRoomTimer(roomId) {
    if (roomTimers.has(roomId)) {
      clearInterval(roomTimers.get(roomId));
      roomTimers.delete(roomId);
    }
    roomTimeLeft.delete(roomId);
    roomEndsAt.delete(roomId);
  }

  function getRemainingSeconds(roomId, room) {
    const endsAtMs = roomEndsAt.get(roomId);
    if (endsAtMs) return Math.max(0, Math.ceil((endsAtMs - Date.now()) / 1000));
    if (roomTimeLeft.has(roomId)) return roomTimeLeft.get(roomId);
    if (room?.endsAt) {
      return Math.max(0, Math.ceil((new Date(room.endsAt).getTime() - Date.now()) / 1000));
    }
    return Math.max(0, Number(room?.timer ?? 0));
  }

  function clearRoomOptOuts(roomId) {
    roomOptOuts.delete(roomId);
  }

  function clearRoomBidCooldowns(roomId) {
    roomBidCooldowns.delete(roomId);
  }

  function addManagerToRoom(roomId, userId, userName, role, socketId) {
    if (!roomConnectedManagers.has(roomId)) {
      roomConnectedManagers.set(roomId, new Map());
    }
    // Presence is tracked per socket: one user may have several tabs open in a room.
    const managers = roomConnectedManagers.get(roomId);
    const existing = managers.get(userId);
    const sockets = existing?.sockets ?? new Set();
    sockets.add(socketId);
    managers.set(userId, { role, userName, socketId, sockets });
  }

  function removeSocketFromRooms(socketId) {
    const affectedRooms = [];
    for (const [roomId, managers] of roomConnectedManagers.entries()) {
      for (const [userId, info] of managers.entries()) {
        const sockets = info.sockets ?? new Set([info.socketId]);
        if (!sockets.delete(socketId)) continue;
        // The user only leaves the room when their last socket is gone.
        if (sockets.size === 0) {
          managers.delete(userId);
          affectedRooms.push(roomId);
        } else {
          info.socketId = [...sockets][sockets.size - 1];
        }
      }
      if (managers.size === 0) roomConnectedManagers.delete(roomId);
    }
    return affectedRooms;
  }

  async function getManagerRoomSnapshot(roomId, userId) {
    const stats = await db.collection("managerStats").findOne({ userId: userIdMatch(userId), roomId });
    const playersBought = Array.isArray(stats?.playersBought) ? stats.playersBought : [];

    return {
      budgetSpent: Number(stats?.budgetSpent ?? 0),
      playersBoughtCount: playersBought.length,
    };
  }

  async function validateManagerEligibility(room, userId, amount) {
    if (!room?.roomId || !userId) {
      return { ok: false, message: "Missing room or bidder information." };
    }

    const budgetLimit = Number(room.budget ?? 2000);
    const maxPlayers = Number(room.maxPlayers ?? 24);
    const { budgetSpent, playersBoughtCount } = await getManagerRoomSnapshot(room.roomId, userId);
    const remainingBudget = Math.max(0, budgetLimit - budgetSpent);
    const squadSlotsLeft = Math.max(0, maxPlayers - playersBoughtCount);

    // Hard room constraints are re-checked server-side before accepting bids/sales.
    if (playersBoughtCount >= maxPlayers) {
      return {
        ok: false,
        message: `Squad limit reached. You already have ${playersBoughtCount}/${maxPlayers} players in this room.`,
      };
    }

    if (Number(amount) > remainingBudget) {
      return {
        ok: false,
        message: `Bid exceeds your remaining budget. You have ${remainingBudget} coins left in this room.`,
      };
    }

    return {
      ok: true,
      remainingBudget,
      squadSlotsLeft,
    };
  }

  function isTransactionUnsupported(error) {
    const message = String(error?.message ?? "");
    return (
      error?.code === 20 ||
      /Transaction numbers are only allowed|replica set|does not support transactions/i.test(message)
    );
  }

  // Writes the sale (sold record, budget/roster, room status). Uses a transaction when the
  // deployment supports it; otherwise falls back to sequential writes guarded by the claim.
  async function writeSale({ room, player, winnerId, winnerName, amount }) {
    const roomId = room.roomId;
    const run = async (session) => {
      const opts = session ? { session } : {};
      await db.collection("soldPlayers").insertOne(
        {
          roomId,
          playerId: player.id,
          playerName: player.name,
          winnerId: normalizeUserId(winnerId),
          winnerName,
          amount,
          createdAt: new Date().toISOString(),
        },
        opts
      );
      await db.collection("managerStats").updateOne(
        { userId: userIdMatch(winnerId), roomId },
        {
          $set: { userId: normalizeUserId(winnerId), updatedAt: new Date() },
          $inc: { budgetSpent: amount },
          $push: { playersBought: { playerId: player.id, playerName: player.name, amount } },
          $setOnInsert: { userName: winnerName },
        },
        { upsert: true, ...opts }
      );
      await db.collection("auctionRooms").updateOne(
        { roomId, status: "settling" },
        { $set: { status: "sold", endsAt: null, updatedAt: new Date() } },
        opts
      );
    };

    const client = db.client;
    if (client?.startSession) {
      const session = client.startSession();
      try {
        await session.withTransaction(async () => {
          await run(session);
        });
        return;
      } catch (error) {
        if (!isTransactionUnsupported(error)) throw error;
        console.warn("Transactions unavailable, using guarded sequential writes.");
      } finally {
        await session.endSession();
      }
    }

    await run(null);
  }

  async function revertSettling(roomId, patch) {
    await db
      .collection("auctionRooms")
      .updateOne({ roomId, status: "settling" }, { $set: { ...patch, endsAt: null, updatedAt: new Date() } });
  }

  async function revertToPaused(roomId, timer, message) {
    await revertSettling(roomId, { status: "paused", timer });
    io.to(roomId).emit("auction:paused", { status: "paused", timer });
    io.to(roomId).emit("auction:error", { message });
  }

  async function resetToWaiting(roomId) {
    const settings = await getAuctionSettings();
    await revertSettling(roomId, {
      status: "waiting",
      currentPlayer: null,
      currentBid: 0,
      highestBidderId: null,
      highestBidderName: null,
      timer: settings.roundTimeSeconds,
    });
  }

  // Atomically claims the right to settle the current player. Only one caller can win:
  // the claim flips the room to "settling", which also makes every bid filter fail.
  async function claimRoomForSettlement(roomId, { statuses, requireBidder }) {
    const filter = {
      roomId,
      status: { $in: statuses },
      currentPlayer: { $ne: null },
    };
    if (requireBidder) filter.highestBidderId = { $ne: null };

    return db.collection("auctionRooms").findOneAndUpdate(
      filter,
      { $set: { status: "settling", endsAt: null, updatedAt: new Date() } },
      { returnDocument: "before" }
    );
  }

  // Settles a room document obtained from a successful claim.
  async function settleClaimedRoom(claimed, remainingSeconds) {
    const roomId = claimed.roomId;
    clearRoomOptOuts(roomId);

    if (!claimed.highestBidderId) {
      await resetToWaiting(roomId);
      io.to(roomId).emit("auction:no-bid", { message: "No bids placed. Player skipped." });
      return false;
    }

    const winnerId = claimed.highestBidderId;
    const winnerName = claimed.highestBidderName ?? "Unknown";
    const amount = Number(claimed.currentBid ?? 0);
    const player = claimed.currentPlayer;

    const saleCheck = await validateManagerEligibility(claimed, winnerId, amount);
    if (!saleCheck.ok) {
      await revertToPaused(
        roomId,
        remainingSeconds,
        `Auto-sell blocked. ${saleCheck.message} Admin action is required.`
      );
      return false;
    }

    const existingWinnerStats = await db.collection("managerStats").findOne({
      userId: userIdMatch(winnerId),
      roomId,
    });
    const alreadyOwned = Array.isArray(existingWinnerStats?.playersBought)
      ? existingWinnerStats.playersBought.some(
          (item) => String(item?.playerId ?? "") === String(player.id)
        )
      : false;

    if (alreadyOwned) {
      // Never leave a sold player as the current player: clear the slot instead.
      await resetToWaiting(roomId);
      io.to(roomId).emit("auction:error", {
        message: `Auto-sell blocked. ${winnerName} already owns ${player.name} in this room.`,
      });
      io.to(roomId).emit("auction:skipped", {});
      return false;
    }

    try {
      await writeSale({ room: claimed, player, winnerId, winnerName, amount });
    } catch (error) {
      if (error?.code === 11000) {
        // soldPlayers unique index: this player was already sold in the room.
        await resetToWaiting(roomId);
        io.to(roomId).emit("auction:error", { message: `${player.name} has already been sold in this room.` });
        io.to(roomId).emit("auction:skipped", {});
        return false;
      }
      console.error("Sale settlement failed:", error);
      await revertToPaused(roomId, remainingSeconds, "Sale failed. Auction paused; admin action is required.");
      return false;
    }

    io.to(roomId).emit("auction:sold", { player, winnerId, winnerName, amount });
    return true;
  }

  async function checkAllOptedOut(roomId) {
    const room = await db.collection("auctionRooms").findOne({ roomId });
    if (!room || room.status !== "live" || !room.highestBidderId) return;

    const managers = roomConnectedManagers.get(roomId) ?? new Map();
    const optedOut = roomOptOuts.get(roomId) ?? new Set();
    const highestBidderId = room.highestBidderId;

    // All connected non-admin managers who are NOT the current highest bidder
    const eligibleManagers = [...managers.entries()].filter(
      ([userId, info]) => info.role !== "admin" && userId !== highestBidderId
    );

    // Need at least one other active non-highest-bidder manager for auto-pause to trigger
    if (eligibleManagers.length === 0) return;

    const allOtherOptedOut = eligibleManagers.every(([userId]) => optedOut.has(userId));
    if (!allOtherOptedOut) return;

    // Auto-pause: freeze the timer
    const remaining = getRemainingSeconds(roomId, room);
    clearRoomTimer(roomId);

    const paused = await db.collection("auctionRooms").updateOne(
      { roomId, status: "live" },
      { $set: { status: "paused", timer: remaining, endsAt: null, updatedAt: new Date() } }
    );
    if (!paused.modifiedCount) return;

    io.to(roomId).emit("auction:auto-paused", {
      status: "paused",
      timer: remaining,
      leadingBidder: room.highestBidderName,
      amount: room.currentBid,
    });
  }

  async function expireRoomTimer(roomId) {
    clearRoomTimer(roomId);
    let claimed = null;
    try {
      claimed = await claimRoomForSettlement(roomId, { statuses: ["live"], requireBidder: false });
      if (!claimed) return; // paused/ended/settled by another path
      await settleClaimedRoom(claimed, 0);
    } catch (error) {
      console.error(`Timer expiry failed for room ${roomId}:`, error);
      try {
        await db.collection("auctionRooms").updateOne(
          { roomId, status: { $in: ["live", "settling"] } },
          { $set: { status: "paused", timer: 0, endsAt: null, updatedAt: new Date() } }
        );
        io.to(roomId).emit("auction:paused", { status: "paused", timer: 0 });
        io.to(roomId).emit("auction:error", {
          message: "Round settlement failed. Auction paused; admin action is required.",
        });
      } catch (innerError) {
        console.error(`Could not pause room ${roomId} after expiry failure:`, innerError);
      }
    }
  }

  // endsAtOverride (Date | ms) lets recovery re-arm a timer with its original deadline.
  async function startRoomTimer(roomId, initialTime, endsAtOverride) {
    let seconds = Number(initialTime);
    if (!(seconds > 0) && !endsAtOverride) {
      seconds = (await getAuctionSettings()).roundTimeSeconds;
    }

    // No awaits between here and setInterval so a concurrent pause cannot leave an orphan interval.
    clearRoomTimer(roomId);
    const endsAtMs = endsAtOverride
      ? new Date(endsAtOverride).getTime()
      : Date.now() + Math.max(1, seconds) * 1000;
    roomEndsAt.set(roomId, endsAtMs);
    roomTimeLeft.set(roomId, Math.max(0, Math.ceil((endsAtMs - Date.now()) / 1000)));

    const interval = setInterval(() => {
      // The deadline is absolute, so ticks never drift and restarts can recover the exact time left.
      const timeLeft = Math.max(0, Math.ceil((endsAtMs - Date.now()) / 1000));
      roomTimeLeft.set(roomId, timeLeft);
      io.to(roomId).emit("auction:timer-tick", { timer: timeLeft });

      if (timeLeft <= 0) {
        void expireRoomTimer(roomId);
      }
    }, 1000);

    roomTimers.set(roomId, interval);
    return new Date(endsAtMs);
  }

  async function finalizeCurrentPlayerAsSold(roomId, sourceSocket) {
    const room = await db.collection("auctionRooms").findOne({ roomId });

    if (!room) {
      sourceSocket.emit("auction:error", { message: "Room not found" });
      return;
    }

    if (!room.currentPlayer || !["live", "paused"].includes(room.status)) {
      sourceSocket.emit("auction:error", {
        message: room.currentPlayer ? "This player is already settled." : "No active player",
      });
      return;
    }

    if (!room.highestBidderId) {
      sourceSocket.emit("auction:error", { message: "No bids yet to mark as sold" });
      return;
    }

    const saleCheck = await validateManagerEligibility(
      room,
      room.highestBidderId,
      Number(room.currentBid ?? 0)
    );

    if (!saleCheck.ok) {
      sourceSocket.emit("auction:error", { message: saleCheck.message });
      return;
    }

    // Stop the interval before awaiting anything else, then race for the exclusive claim.
    const remaining = getRemainingSeconds(roomId, room);
    clearRoomTimer(roomId);

    const claimed = await claimRoomForSettlement(roomId, {
      statuses: ["live", "paused"],
      requireBidder: true,
    });
    if (!claimed) {
      sourceSocket.emit("auction:error", { message: "This player was already settled." });
      return;
    }

    try {
      await settleClaimedRoom(claimed, remaining);
    } catch (error) {
      console.error(`Sold-now failed for room ${roomId}:`, error);
      await revertToPaused(roomId, remaining, "Sale failed. Auction paused; admin action is required.");
    }
  }

  // Re-arms or pauses rooms left "live"/"settling" by a previous process.
  async function recoverRooms() {
    const rooms = await db
      .collection("auctionRooms")
      .find({ status: { $in: ["live", "settling"] } })
      .toArray();

    for (const room of rooms) {
      const roomId = room.roomId;
      try {
        if (room.status === "settling") {
          const sold = room.currentPlayer
            ? await db
                .collection("soldPlayers")
                .findOne({ roomId, playerId: String(room.currentPlayer.id) })
            : null;
          await db.collection("auctionRooms").updateOne(
            { roomId, status: "settling" },
            {
              $set: sold
                ? { status: "sold", endsAt: null, updatedAt: new Date() }
                : { status: "paused", timer: 0, endsAt: null, updatedAt: new Date() },
            }
          );
          console.warn(`> Recovered room ${roomId} from settling -> ${sold ? "sold" : "paused"}`);
          continue;
        }

        const endsAtMs = room.endsAt ? new Date(room.endsAt).getTime() : NaN;
        if (Number.isFinite(endsAtMs) && endsAtMs > Date.now()) {
          await startRoomTimer(roomId, 0, endsAtMs);
          console.log(`> Re-armed timer for room ${roomId}`);
        } else {
          // Deadline passed (or legacy room): pause and let the admin decide.
          await db.collection("auctionRooms").updateOne(
            { roomId, status: "live" },
            {
              $set: {
                status: "paused",
                timer: Number.isFinite(endsAtMs) ? 0 : Number(room.timer ?? 0),
                endsAt: null,
                updatedAt: new Date(),
              },
            }
          );
          console.warn(`> Paused stale live room ${roomId} on startup`);
        }
      } catch (error) {
        console.error(`Failed to recover room ${roomId}:`, error);
      }
    }
  }

  // Called (through globalThis.__auctionRuntime) after REST end/reset/delete mutations.
  async function handleRoomLifecycle(roomId, action) {
    clearRoomTimer(roomId);
    clearRoomOptOuts(roomId);
    clearRoomBidCooldowns(roomId);

    if (action === "delete") {
      io.to(roomId).emit("auction:error", { message: "This room was deleted by an admin." });
      io.in(roomId).socketsLeave(roomId);
      roomConnectedManagers.delete(roomId);
      return;
    }

    const room = await db.collection("auctionRooms").findOne({ roomId });
    if (!room) return;
    const settings = await getAuctionSettings();

    io.to(roomId).emit("auction:state", {
      roomId,
      status: room.status,
      timer: Math.max(0, Number(room.timer ?? settings.roundTimeSeconds)),
      currentPlayer: room.currentPlayer ?? null,
      currentBid: room.currentBid ?? 0,
      highestBidderId: room.highestBidderId ?? null,
      highestBidderName: room.highestBidderName ?? null,
      bidHistory: [],
    });
  }

  // Called (through globalThis.__auctionRuntime) after an admin revokes a manager's room access:
  // the user's sockets stop receiving room broadcasts and are dropped from presence.
  async function revokeUserFromRoom(roomId, userId) {
    const target = normalizeUserId(userId);
    const sockets = await io.in(roomId).fetchSockets();
    for (const remote of sockets) {
      if (normalizeUserId(remote.data?.user?.id) !== target) continue;
      remote.emit("auction:error", { message: "Your access to this room was revoked." });
      remote.leave(roomId);
    }
    const managers = roomConnectedManagers.get(roomId);
    if (managers) {
      managers.delete(target);
      if (managers.size === 0) roomConnectedManagers.delete(roomId);
    }
    roomOptOuts.get(roomId)?.delete(target);
    await checkAllOptedOut(roomId);
  }

  function shutdown() {
    for (const roomId of [...roomTimers.keys()]) clearRoomTimer(roomId);
  }

  return {
    roomTimers,
    roomTimeLeft,
    roomEndsAt,
    roomOptOuts,
    roomBidCooldowns,
    roomConnectedManagers,
    getSocketUser,
    requireSocketAdmin,
    ensureSocketJoinedRoom,
    ensureSocketRoomAccess,
    clearRoomTimer,
    clearRoomOptOuts,
    clearRoomBidCooldowns,
    addManagerToRoom,
    removeSocketFromRooms,
    validateManagerEligibility,
    checkAllOptedOut,
    startRoomTimer,
    finalizeCurrentPlayerAsSold,
    getRemainingSeconds,
    recoverRooms,
    handleRoomLifecycle,
    revokeUserFromRoom,
    shutdown,
  };
}
