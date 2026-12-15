// Test harness: in-memory replica set + real Socket.IO server wired like server/index.mjs,
// with NextAuth cookie auth replaced by handshake.auth.user.
import { createServer } from "node:http";
import { MongoClient, ObjectId } from "mongodb";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { Server } from "socket.io";
import { io as ioClient } from "socket.io-client";
import { ensureIndexes } from "../../server/lib/ensure-indexes.mjs";
import { createRoomRuntime } from "../../server/socket/room-runtime.mjs";
import { registerAuctionHandlers } from "../../server/socket/handlers.mjs";

export const ROOM_ID = "room1";
export const EDITION = "ed-test";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function until(fn, { timeout = 8000, interval = 25, label = "condition" } = {}) {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - start > timeout) throw new Error(`Timed out waiting for ${label}`);
    await sleep(interval);
  }
}

export async function startMongo() {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" } });
  const client = new MongoClient(replSet.getUri());
  await client.connect();
  return {
    client,
    async stop() {
      await client.close();
      await replSet.stop();
    },
  };
}

let dbCounter = 0;

// Creates an isolated database with users/room/access/stats/players/settings.
export async function seedDb(client, { roomOverrides = {}, managerSpent = {} } = {}) {
  const db = client.db(`fc26_it_${Date.now()}_${dbCounter++}`);
  await ensureIndexes(db, { warn() {} });

  const ids = {
    admin: new ObjectId(),
    m1: new ObjectId(),
    m2: new ObjectId(),
    m3: new ObjectId(), // no room access
  };
  const users = {
    admin: { id: ids.admin.toHexString(), role: "admin", name: "Admin" },
    m1: { id: ids.m1.toHexString(), role: "manager", name: "Manager One" },
    m2: { id: ids.m2.toHexString(), role: "manager", name: "Manager Two" },
    m3: { id: ids.m3.toHexString(), role: "manager", name: "Manager Three" },
  };

  await db.collection("users").insertMany([
    { _id: ids.admin, email: "admin@t.io", name: "Admin", role: "admin" },
    { _id: ids.m1, email: "m1@t.io", name: "Manager One", role: "manager" },
    { _id: ids.m2, email: "m2@t.io", name: "Manager Two", role: "manager" },
    { _id: ids.m3, email: "m3@t.io", name: "Manager Three", role: "manager" },
  ]);

  await db.collection("auctionRooms").insertOne({
    roomId: ROOM_ID,
    name: "Test Room",
    status: "waiting",
    currentPlayer: null,
    currentBid: 0,
    highestBidderId: null,
    highestBidderName: null,
    timer: 2,
    endsAt: null,
    budget: 1000,
    maxPlayers: 5,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...roomOverrides,
  });

  await db.collection("roomAccess").insertMany(
    ["m1", "m2"].map((k) => ({ roomId: ROOM_ID, userId: users[k].id, canJoin: true }))
  );

  await db.collection("managerStats").insertMany(
    ["m1", "m2"].map((k) => ({
      roomId: ROOM_ID,
      userId: users[k].id,
      userName: users[k].name,
      budgetSpent: managerSpent[k] ?? 0,
      playersBought: [],
    }))
  );

  await db.collection("settings").insertOne({ key: "activePlayerEdition", value: EDITION });
  await db.collection("players").insertMany(
    [1, 2, 3].map((n) => ({
      edition: EDITION,
      playerId: `p${n}`,
      name: `Player ${n}`,
      rating: 80 + n,
      position: "ST",
      basePrice: 100,
    }))
  );

  return { db, users };
}

// Wires an io server + runtime + handlers on an ephemeral port. `settings` is a mutable object.
export async function startEngine(db, settings = {}) {
  const auctionSettings = { roundTimeSeconds: 2, bidIncrement: 10, bidCooldownMs: 0, ...settings };
  const getAuctionSettings = async () => ({ ...auctionSettings });

  const httpServer = createServer();
  const io = new Server(httpServer, { cors: { origin: true } });
  const runtime = createRoomRuntime({ db, io, getAuctionSettings });
  io.use((socket, next) => {
    const user = socket.handshake.auth?.user;
    socket.data.user = user ?? null;
    next();
  });
  registerAuctionHandlers(io, { db, getAuctionSettings, runtime });

  await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const { port } = httpServer.address();
  const clients = [];

  return {
    io,
    runtime,
    settings: auctionSettings,
    port,
    async connect(user) {
      const client = await connectClient(port, user);
      clients.push(client);
      return client;
    },
    // Simulates a crash: timers die, nothing is settled, DB untouched.
    crash() {
      runtime.shutdown();
      for (const c of clients) c.socket.disconnect();
      io.close();
    },
    async stop() {
      runtime.shutdown();
      for (const c of clients) c.socket.disconnect();
      await new Promise((resolve) => io.close(() => resolve()));
    },
  };
}

export function connectClient(port, user) {
  const socket = ioClient(`http://127.0.0.1:${port}`, {
    auth: { user },
    transports: ["websocket"],
    forceNew: true,
    reconnection: false,
  });
  const events = [];
  const waiters = [];
  socket.onAny((name, payload) => {
    const entry = { name, payload };
    events.push(entry);
    for (const w of [...waiters]) {
      if (w.name === name && w.pred(payload)) {
        waiters.splice(waiters.indexOf(w), 1);
        w.resolve(payload);
      }
    }
  });

  const client = {
    socket,
    user,
    events,
    emit: (name, payload) => socket.emit(name, payload),
    count: (name) => events.filter((e) => e.name === name).length,
    all: (name) => events.filter((e) => e.name === name).map((e) => e.payload),
    errors: () => events.filter((e) => e.name === "auction:error").map((e) => e.payload.message),
    waitFor(name, pred = () => true, timeout = 8000) {
      const existing = events.find((e) => e.name === name && pred(e.payload));
      if (existing) return Promise.resolve(existing.payload);
      return new Promise((resolve, reject) => {
        const w = { name, pred, resolve };
        waiters.push(w);
        setTimeout(() => {
          const i = waiters.indexOf(w);
          if (i >= 0) {
            waiters.splice(i, 1);
            reject(new Error(`Timed out waiting for ${name}`));
          }
        }, timeout);
      });
    },
    // Waits for the next event with this name emitted after now.
    next(name, pred = () => true, timeout = 8000) {
      const from = events.length;
      const existing = () => events.slice(from).find((e) => e.name === name && pred(e.payload));
      return until(existing, { timeout, label: name }).then((e) => e.payload);
    },
    async join(roomId = ROOM_ID) {
      const p = client.next("auction:state");
      socket.emit("auction:join", { roomId });
      return p;
    },
  };

  return new Promise((resolve, reject) => {
    socket.on("connect", () => resolve(client));
    socket.on("connect_error", reject);
  });
}

// Room helpers
export const getRoom = (db) => db.collection("auctionRooms").findOne({ roomId: ROOM_ID });
export const sold = (db) => db.collection("soldPlayers").find({ roomId: ROOM_ID }).toArray();
export const stats = (db, userId) => db.collection("managerStats").findOne({ roomId: ROOM_ID, userId });
export const bidsOf = (db) => db.collection("bids").find({ roomId: ROOM_ID }).toArray();

// Admin sets player p1 and starts the round; returns once the room is live.
export async function setupLiveRound(db, admin, playerId = "p1") {
  const setP = admin.next("auction:player-set");
  admin.emit("auction:set-player", { roomId: ROOM_ID, playerId });
  await setP;
  const started = admin.next("auction:started");
  admin.emit("auction:start", { roomId: ROOM_ID });
  await started;
}
