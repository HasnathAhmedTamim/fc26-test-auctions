import {
  buildAtomicBidFilter,
  canPlaceBid,
  getBidCooldownState,
  isBidIdentitySpoofAttempt,
  resolveSocketIdentity,
  validateBidAmount,
} from "../../src/lib/auction-realtime-guards.mjs";
import { createRateLimiter } from "../../src/lib/rate-limit.mjs";
import { hasRoomAccess } from "../../src/lib/auction/room-access.mjs";
import {
  bidPayloadSchema,
  parsePayload,
  roomPayloadSchema,
  setPlayerPayloadSchema,
} from "./validation.mjs";

const DEFAULT_EDITION = "fc24";

function buildCurrentPlayer(doc, basePrice) {
  const num = (value) => Number(value) || undefined;
  return {
    id: String(doc.playerId ?? doc.slug ?? doc.id),
    name: String(doc.name ?? "Unknown"),
    rating: Number(doc.rating) || 0,
    position: String(doc.position || ""),
    altPositions: Array.isArray(doc.altPositions)
      ? doc.altPositions.map((item) => String(item))
      : [],
    club: String(doc.club || ""),
    league: String(doc.league || ""),
    nation: String(doc.nation || ""),
    age: num(doc.age),
    preferredFoot:
      doc.preferredFoot === "Left" || doc.preferredFoot === "Right" ? doc.preferredFoot : undefined,
    weakFoot: num(doc.weakFoot),
    skillMoves: num(doc.skillMoves),
    height: String(doc.height || ""),
    weight: String(doc.weight || ""),
    image: String(doc.image || ""),
    cardImage: String(doc.cardImage || ""),
    basePrice,
    pace: num(doc.pace),
    shooting: num(doc.shooting),
    passing: num(doc.passing),
    dribbling: num(doc.dribbling),
    defending: num(doc.defending),
    physicality: num(doc.physical ?? doc.physicality),
    playstyles: Array.isArray(doc.playstyles)
      ? doc.playstyles
          .filter((item) => item?.name)
          .map((item) => ({
            name: String(item.name),
            description: String(item.description || ""),
            plus: Boolean(item.plus),
          }))
      : [],
  };
}

export function registerAuctionHandlers(io, { db, getAuctionSettings, runtime }) {
  const {
    roomOptOuts,
    roomBidCooldowns,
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
  } = runtime;

  // Max 30 bid attempts per socket per 10s, on top of the per-user bid cooldown.
  const bidLimiter = createRateLimiter({ limit: 30, windowMs: 10_000 });

  io.on("connection", (socket) => {
    // Wrap handlers so a thrown DB error never becomes an unhandled rejection.
    const on = (event, handler) => {
      socket.on(event, async (...args) => {
        try {
          await handler(...args);
        } catch (error) {
          console.error(`Socket handler ${event} failed:`, error);
          socket.emit("auction:error", { message: "Something went wrong. Please try again." });
        }
      });
    };

    on("auction:join", async (payload) => {
      const parsed = parsePayload(roomPayloadSchema, payload, socket);
      if (!parsed.ok) return;
      const { roomId } = parsed.data;

      const socketUser = getSocketUser(socket);
      if (!socketUser) {
        socket.emit("auction:error", { message: "Unauthorized socket connection." });
        socket.disconnect(true);
        return;
      }

      if (
        !(await hasRoomAccess(db, { roomId, userId: socketUser.id, role: socketUser.role }))
      ) {
        socket.emit("auction:error", {
          message: "You are not allowed to join this room. Ask admin for access.",
        });
        return;
      }
      socket.join(roomId);

      if (socketUser.id) {
        addManagerToRoom(
          roomId,
          socketUser.id,
          socketUser.name ?? "Unknown",
          socketUser.role ?? "manager",
          socket.id
        );
      }

      const room = await db.collection("auctionRooms").findOne({ roomId });
      if (!room) {
        socket.emit("auction:error", { message: "Room not found" });
        return;
      }

      const recentBids = await db
        .collection("bids")
        .find({ roomId })
        .sort({ createdAt: -1 })
        .limit(10)
        .toArray();

      const settings = await getAuctionSettings();
      const persistedTimer = Math.max(0, Number(room?.timer ?? settings.roundTimeSeconds));
      const timerForClient =
        room?.status === "live" ? getRemainingSeconds(roomId, room) : persistedTimer;

      socket.emit("auction:state", {
        roomId,
        status: room?.status ?? "waiting",
        timer: timerForClient,
        currentPlayer: room?.currentPlayer ?? null,
        currentBid: room?.currentBid ?? 0,
        highestBidderId: room?.highestBidderId ?? null,
        highestBidderName: room?.highestBidderName ?? null,
        bidHistory: recentBids.reverse().map((bid) => ({
          userId: bid.userId,
          userName: bid.userName,
          amount: bid.amount,
          timestamp: bid.createdAt,
        })),
      });

      io.to(roomId).emit("auction:user-joined", {
        userName: socketUser.name ?? "Unknown",
      });
    });

    on("auction:bid", async (rawPayload) => {
      const parsed = parsePayload(bidPayloadSchema, rawPayload, socket);
      if (!parsed.ok) return;
      const payload = parsed.data;

      if (!bidLimiter.check(socket.id).ok) {
        socket.emit("auction:error", { message: "Too many bids. Slow down." });
        return;
      }

      const socketUser = getSocketUser(socket);
      if (!socketUser) {
        socket.emit("auction:error", { message: "Unauthorized socket connection." });
        socket.disconnect(true);
        return;
      }

      if (!canPlaceBid(socketUser)) {
        socket.emit("auction:error", { message: "Only managers can place bids." });
        return;
      }

      if (!(await ensureSocketRoomAccess(socket, payload.roomId))) {
        return;
      }

      if (isBidIdentitySpoofAttempt(socketUser, payload)) {
        socket.emit("auction:error", { message: "Identity mismatch detected in bid payload." });
        return;
      }

      const { roomId, amount } = payload;
      const identity = resolveSocketIdentity(socketUser);
      if (!identity) {
        socket.emit("auction:error", { message: "Unauthorized socket identity." });
        return;
      }

      const userId = identity.userId;
      const userName = identity.userName;
      const settings = await getAuctionSettings();

      const roomCooldowns = roomBidCooldowns.get(roomId) ?? new Map();
      const cooldownState = getBidCooldownState(
        roomCooldowns.get(userId),
        Date.now(),
        settings.bidCooldownMs
      );
      if (cooldownState.limited) {
        socket.emit("auction:error", {
          message: `Bid rate limited. Try again in ${Math.ceil(cooldownState.retryAfterMs / 1000)}s.`,
        });
        return;
      }

      const optedOutUsers = roomOptOuts.get(roomId);
      if (optedOutUsers?.has(userId)) {
        socket.emit("auction:error", {
          message: "You opted out for this player. Wait for the next player.",
        });
        return;
      }

      const room = await db.collection("auctionRooms").findOne({ roomId });

      if (!room) {
        socket.emit("auction:error", { message: "Room not found" });
        return;
      }

      if (room.status !== "live") {
        socket.emit("auction:error", { message: "Auction is not live" });
        return;
      }

      const bidAmountCheck = validateBidAmount(amount, room.currentBid, settings.bidIncrement);
      if (!bidAmountCheck.ok) {
        socket.emit("auction:error", { message: bidAmountCheck.message });
        return;
      }
      const expectedCurrentBid = bidAmountCheck.expectedCurrentBid;

      const bidCheck = await validateManagerEligibility(room, userId, amount);
      if (!bidCheck.ok) {
        socket.emit("auction:error", { message: bidCheck.message });
        return;
      }

      const roomUpdateResult = await db.collection("auctionRooms").updateOne(
        buildAtomicBidFilter(roomId, expectedCurrentBid),
        {
          $set: {
            currentBid: amount,
            highestBidderId: userId,
            highestBidderName: userName,
            updatedAt: new Date(),
          },
        }
      );

      if (!roomUpdateResult.modifiedCount) {
        socket.emit("auction:error", {
          message: "Bid rejected because auction state changed. Please bid again.",
        });
        return;
      }

      const bidDoc = {
        roomId,
        userId,
        userName,
        playerId: room.currentPlayer?.id ?? null,
        amount,
        createdAt: new Date().toISOString(),
      };

      await db.collection("bids").insertOne(bidDoc);

      roomCooldowns.set(userId, Date.now());
      roomBidCooldowns.set(roomId, roomCooldowns);

      io.to(roomId).emit("auction:new-bid", {
        userId,
        userName,
        amount,
        timestamp: bidDoc.createdAt,
      });

      io.to(roomId).emit("auction:bid-updated", {
        currentBid: amount,
        highestBidderId: userId,
        highestBidderName: userName,
      });
    });

    on("auction:start", async (payload) => {
      if (!(await requireSocketAdmin(socket))) return;

      const parsed = parsePayload(roomPayloadSchema, payload, socket);
      if (!parsed.ok) return;
      const { roomId } = parsed.data;

      if (!ensureSocketJoinedRoom(socket, roomId)) return;

      const settings = await getAuctionSettings();

      const room = await db.collection("auctionRooms").findOne({ roomId });
      if (!room) {
        socket.emit("auction:error", { message: "Room not found" });
        return;
      }

      if (!room?.currentPlayer) {
        socket.emit("auction:error", { message: "Set a player before starting the auction" });
        return;
      }

      if (room.status !== "waiting" && room.status !== "paused") {
        socket.emit("auction:error", {
          message:
            room.status === "live"
              ? "Auction is already live"
              : "Set next player before starting",
        });
        return;
      }

      const startTime =
        room.status === "paused"
          ? Math.max(1, Number(room.timer) || settings.roundTimeSeconds)
          : settings.roundTimeSeconds;
      const endsAt = new Date(Date.now() + startTime * 1000);

      // Atomic transition: only one start wins, and the deadline is stored with the status.
      const started = await db.collection("auctionRooms").updateOne(
        { roomId, status: room.status, currentPlayer: { $ne: null } },
        { $set: { status: "live", timer: startTime, endsAt, updatedAt: new Date() } }
      );
      if (!started.modifiedCount) {
        socket.emit("auction:error", { message: "Auction state changed. Please try again." });
        return;
      }

      io.to(roomId).emit("auction:started", { status: "live", timer: startTime });
      await startRoomTimer(roomId, startTime, endsAt);
    });

    on("auction:pause", async (payload) => {
      if (!(await requireSocketAdmin(socket))) return;

      const parsed = parsePayload(roomPayloadSchema, payload, socket);
      if (!parsed.ok) return;
      const { roomId } = parsed.data;

      if (!ensureSocketJoinedRoom(socket, roomId)) return;

      const room = await db.collection("auctionRooms").findOne({ roomId });
      if (!room || room.status !== "live") {
        socket.emit("auction:error", { message: "Auction is not live" });
        return;
      }

      // Freeze the remaining time from the absolute deadline, then stop the interval.
      const remaining = getRemainingSeconds(roomId, room);
      clearRoomTimer(roomId);

      const paused = await db.collection("auctionRooms").updateOne(
        { roomId, status: "live" },
        { $set: { status: "paused", timer: remaining, endsAt: null, updatedAt: new Date() } }
      );
      if (!paused.modifiedCount) {
        socket.emit("auction:error", { message: "Auction is not live" });
        return;
      }

      io.to(roomId).emit("auction:paused", { status: "paused", timer: remaining });
    });

    on("auction:sold-now", async (payload) => {
      if (!(await requireSocketAdmin(socket))) return;

      const parsed = parsePayload(roomPayloadSchema, payload, socket);
      if (!parsed.ok) return;
      const { roomId } = parsed.data;

      if (!ensureSocketJoinedRoom(socket, roomId)) return;

      const room = await db.collection("auctionRooms").findOne({ roomId });
      if (!room) {
        socket.emit("auction:error", { message: "Room not found" });
        return;
      }

      if (room.status === "ended") {
        socket.emit("auction:error", { message: "Room has ended. Reset room before selling." });
        return;
      }

      await finalizeCurrentPlayerAsSold(roomId, socket);
    });

    on("auction:set-player", async (payload) => {
      if (!(await requireSocketAdmin(socket))) return;

      const parsed = parsePayload(setPlayerPayloadSchema, payload, socket);
      if (!parsed.ok) return;
      const { roomId } = parsed.data;
      const requestedPlayerId = String(parsed.data.playerId ?? parsed.data.player?.id);

      if (!ensureSocketJoinedRoom(socket, roomId)) return;

      const settings = await getAuctionSettings();

      const room = await db.collection("auctionRooms").findOne({ roomId });
      if (!room) {
        socket.emit("auction:error", { message: "Room not found" });
        return;
      }

      if (room.status === "ended") {
        socket.emit("auction:error", { message: "Room has ended. Reset room before setting player." });
        return;
      }

      if (room.status === "live" || room.status === "settling") {
        socket.emit("auction:error", { message: "Pause the auction before changing player." });
        return;
      }

      // Never trust client-supplied player data: load it from the active edition.
      const editionDoc = await db.collection("settings").findOne({ key: "activePlayerEdition" });
      const edition = typeof editionDoc?.value === "string" && editionDoc.value ? editionDoc.value : DEFAULT_EDITION;
      const playerDoc = await db.collection("players").findOne({
        edition,
        $or: [{ playerId: requestedPlayerId }, { slug: requestedPlayerId }, { id: requestedPlayerId }],
      });
      if (!playerDoc) {
        socket.emit("auction:error", { message: "Player not found in the active edition." });
        return;
      }

      const basePrice = Number(playerDoc.basePrice ?? playerDoc.price) || settings.bidIncrement;
      const currentPlayer = buildCurrentPlayer(playerDoc, basePrice);

      const alreadySold = await db.collection("soldPlayers").findOne({
        roomId,
        playerId: currentPlayer.id,
      });

      if (alreadySold) {
        socket.emit("auction:error", {
          message: `${currentPlayer.name} has already been sold in this room.`,
        });
        return;
      }

      clearRoomTimer(roomId);
      clearRoomOptOuts(roomId);
      clearRoomBidCooldowns(roomId);

      const startingBid = Math.max(0, basePrice - settings.bidIncrement);

      const updated = await db.collection("auctionRooms").updateOne(
        { roomId, status: { $in: ["waiting", "paused", "sold"] } },
        {
          $set: {
            currentPlayer,
            currentBid: startingBid,
            status: "waiting",
            highestBidderId: null,
            highestBidderName: null,
            timer: settings.roundTimeSeconds,
            endsAt: null,
            updatedAt: new Date(),
          },
        }
      );
      if (!updated.modifiedCount) {
        socket.emit("auction:error", { message: "Auction state changed. Please try again." });
        return;
      }

      io.to(roomId).emit("auction:player-set", {
        player: currentPlayer,
        currentBid: startingBid,
      });
    });

    on("auction:opt-out", async (payload) => {
      const parsed = parsePayload(roomPayloadSchema, payload, socket);
      if (!parsed.ok) return;
      const { roomId } = parsed.data;

      const socketUser = getSocketUser(socket);
      if (!socketUser) return;

      if (!canPlaceBid(socketUser)) {
        socket.emit("auction:error", { message: "Only managers can opt out." });
        return;
      }

      if (!(await ensureSocketRoomAccess(socket, roomId))) {
        return;
      }

      const roomForOptOut = await db
        .collection("auctionRooms")
        .findOne({ roomId }, { projection: { status: 1 } });
      if (roomForOptOut?.status !== "live") {
        socket.emit("auction:error", { message: "You can only opt out while the auction is live." });
        return;
      }

      const userId = socketUser.id;
      const userName = socketUser.name ?? "Unknown";

      const optedOutUsers = roomOptOuts.get(roomId) ?? new Set();
      optedOutUsers.add(userId);
      roomOptOuts.set(roomId, optedOutUsers);

      socket.emit("auction:you-opted-out", {});
      io.to(roomId).emit("auction:user-opted-out", {
        userId,
        userName: userName ?? "Unknown",
      });

      await checkAllOptedOut(roomId);
    });

    socket.on("disconnect", () => {
      const affectedRooms = removeSocketFromRooms(socket.id);
      for (const roomId of affectedRooms) {
        checkAllOptedOut(roomId).catch((error) => {
          console.error(`checkAllOptedOut failed for room ${roomId}:`, error);
        });
      }
    });

    on("auction:skip", async (payload) => {
      if (!(await requireSocketAdmin(socket))) return;

      const parsed = parsePayload(roomPayloadSchema, payload, socket);
      if (!parsed.ok) return;
      const { roomId } = parsed.data;

      if (!ensureSocketJoinedRoom(socket, roomId)) return;

      const room = await db.collection("auctionRooms").findOne({ roomId });
      const settings = await getAuctionSettings();
      if (!room) {
        socket.emit("auction:error", { message: "Room not found" });
        return;
      }

      if (room.status === "ended") {
        socket.emit("auction:error", { message: "Room has ended. Reset room before skipping." });
        return;
      }

      if (!room.currentPlayer) {
        socket.emit("auction:error", { message: "No active player to skip." });
        return;
      }

      if (room.status === "settling") {
        socket.emit("auction:error", { message: "Player is being settled." });
        return;
      }

      clearRoomTimer(roomId);
      clearRoomOptOuts(roomId);
      clearRoomBidCooldowns(roomId);

      const skipResult = await db.collection("auctionRooms").updateOne(
        { roomId, status: { $nin: ["settling", "ended"] }, currentPlayer: { $ne: null } },
        {
          $set: {
            status: "waiting",
            currentPlayer: null,
            currentBid: 0,
            highestBidderId: null,
            highestBidderName: null,
            timer: settings.roundTimeSeconds,
            endsAt: null,
            updatedAt: new Date(),
          },
        }
      );

      if (skipResult.modifiedCount === 0) {
        socket.emit("auction:error", { message: "Could not skip: the room state changed. Try again." });
        return;
      }

      io.to(roomId).emit("auction:skipped", {});
    });
  });
}
