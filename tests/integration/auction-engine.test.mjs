import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  ROOM_ID,
  bidsOf,
  getRoom,
  seedDb,
  setupLiveRound,
  sleep,
  sold,
  startEngine,
  startMongo,
  stats,
  until,
} from "./harness.mjs";

let mongo;
const engines = [];

beforeAll(async () => {
  mongo = await startMongo();
});
afterAll(async () => {
  await mongo?.stop();
});
afterEach(async () => {
  while (engines.length) await engines.pop().stop().catch(() => {});
});

async function env(opts = {}, settings = {}) {
  const { db, users } = await seedDb(mongo.client, opts);
  const engine = await startEngine(db, settings);
  engines.push(engine);
  const admin = await engine.connect(users.admin);
  await admin.join();
  return { db, users, engine, admin };
}

async function manager(e, key) {
  const c = await e.engine.connect(e.users[key]);
  await c.join();
  return c;
}

const bid = (c, amount, extra = {}) => c.emit("auction:bid", { roomId: ROOM_ID, amount, ...extra });

describe("live auction engine", () => {
  it("1. happy path: sells to highest bidder once, deducts budget once", async () => {
    const e = await env();
    const m1 = await manager(e, "m1");
    const m2 = await manager(e, "m2");
    await setupLiveRound(e.db, e.admin);

    bid(m1, 100);
    await m2.waitFor("auction:bid-updated", (p) => p.currentBid === 100);
    bid(m2, 110);
    await m1.waitFor("auction:bid-updated", (p) => p.currentBid === 110);

    const soldEvt = await m1.waitFor("auction:sold", () => true, 10000);
    expect(soldEvt.winnerId).toBe(e.users.m2.id);
    expect(soldEvt.amount).toBe(110);
    await m2.waitFor("auction:sold");
    await e.admin.waitFor("auction:sold");

    const rows = await sold(e.db);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ playerId: "p1", winnerId: e.users.m2.id, amount: 110 });
    const s2 = await stats(e.db, e.users.m2.id);
    expect(s2.budgetSpent).toBe(110);
    expect(s2.playersBought).toHaveLength(1);
    expect((await stats(e.db, e.users.m1.id)).budgetSpent).toBe(0);
    const room = await getRoom(e.db);
    expect(room.status).toBe("sold");
    expect(room.endsAt).toBeNull();
    expect(await bidsOf(e.db)).toHaveLength(2);
  });

  it("2a. double sold-now concurrently sells exactly once", async () => {
    const e = await env({}, { roundTimeSeconds: 30 });
    const m1 = await manager(e, "m1");
    await setupLiveRound(e.db, e.admin);
    bid(m1, 100);
    await e.admin.waitFor("auction:bid-updated");

    const admin2 = await e.engine.connect(e.users.admin);
    await admin2.join();
    e.admin.emit("auction:sold-now", { roomId: ROOM_ID });
    admin2.emit("auction:sold-now", { roomId: ROOM_ID });
    e.admin.emit("auction:sold-now", { roomId: ROOM_ID });
    await e.admin.waitFor("auction:sold");
    await sleep(500);

    expect(await sold(e.db)).toHaveLength(1);
    expect((await stats(e.db, e.users.m1.id)).budgetSpent).toBe(100);
    expect((await stats(e.db, e.users.m1.id)).playersBought).toHaveLength(1);
    expect(e.admin.count("auction:sold")).toBe(1);
    expect((await getRoom(e.db)).status).toBe("sold");
  });

  it("2b. sold-now racing timer expiry sells exactly once", async () => {
    const e = await env({}, { roundTimeSeconds: 2 });
    const m1 = await manager(e, "m1");
    await setupLiveRound(e.db, e.admin);
    bid(m1, 100);
    await e.admin.waitFor("auction:bid-updated");

    const room = await getRoom(e.db);
    const wait = new Date(room.endsAt).getTime() - Date.now() - 15;
    await sleep(Math.max(0, wait));
    e.admin.emit("auction:sold-now", { roomId: ROOM_ID });
    e.admin.emit("auction:sold-now", { roomId: ROOM_ID });
    await until(async () => (await getRoom(e.db)).status === "sold", { label: "sold" });
    await sleep(1500);

    expect(await sold(e.db)).toHaveLength(1);
    expect((await stats(e.db, e.users.m1.id)).budgetSpent).toBe(100);
    expect(e.admin.count("auction:sold")).toBe(1);
  });

  it("3. late bid after endsAt is rejected; winner is last valid bidder", async () => {
    const e = await env({}, { roundTimeSeconds: 3 });
    const m1 = await manager(e, "m1");
    const m2 = await manager(e, "m2");
    await setupLiveRound(e.db, e.admin);
    bid(m1, 100);
    await m2.waitFor("auction:bid-updated", (p) => p.currentBid === 100);

    await e.db.collection("auctionRooms").updateOne({ roomId: ROOM_ID }, { $set: { endsAt: new Date(Date.now() - 1000) } });
    const err = m2.next("auction:error");
    bid(m2, 110);
    await err;

    const room = await getRoom(e.db);
    expect(room.currentBid).toBe(100);
    expect(room.highestBidderId).toBe(e.users.m1.id);
    expect(await bidsOf(e.db)).toHaveLength(1);

    const soldEvt = await m1.waitFor("auction:sold", () => true, 10000);
    expect(soldEvt.winnerId).toBe(e.users.m1.id);
    const rows = await sold(e.db);
    expect(rows).toHaveLength(1);
    expect(rows[0].amount).toBe(100);
  });

  it("4. concurrent same-amount bids: exactly one accepted", async () => {
    const e = await env({}, { roundTimeSeconds: 30 });
    const m1 = await manager(e, "m1");
    const m2 = await manager(e, "m2");
    await setupLiveRound(e.db, e.admin);

    bid(m1, 100);
    bid(m2, 100);
    await until(async () => (await bidsOf(e.db)).length >= 1);
    await sleep(500);

    const bids = await bidsOf(e.db);
    expect(bids).toHaveLength(1);
    const room = await getRoom(e.db);
    expect(room.currentBid).toBe(100);
    expect(room.highestBidderId).toBe(bids[0].userId);
    const errs = m1.errors().length + m2.errors().length;
    expect(errs).toBe(1);
  });

  describe("5. validation and authorization", () => {
    it("rejects malformed payloads with auction:error and no DB change", async () => {
      const e = await env({}, { roundTimeSeconds: 30 });
      const m1 = await manager(e, "m1");
      await setupLiveRound(e.db, e.admin);
      const before = await getRoom(e.db);
      const baseline = m1.count("auction:error");

      const bad = [
        { roomId: { $gt: "" }, amount: 100 },
        { roomId: ROOM_ID, amount: -10 },
        { roomId: ROOM_ID, amount: 0 },
        { roomId: ROOM_ID, amount: NaN },
        { roomId: ROOM_ID, amount: Infinity },
        { roomId: ROOM_ID, amount: "100" },
        { roomId: ROOM_ID, amount: 105 }, // not on increment ladder
        { roomId: ROOM_ID, amount: 100, userId: "someone-else" },
        { roomId: ROOM_ID, amount: 100, userName: "Admin" },
        null,
        "str",
      ];
      for (const p of bad) m1.emit("auction:bid", p);
      m1.emit("auction:join", { roomId: { $gt: "" } });
      await until(() => m1.count("auction:error") - baseline >= bad.length + 1, { label: "errors" });

      expect(await bidsOf(e.db)).toHaveLength(0);
      const after = await getRoom(e.db);
      expect(after.currentBid).toBe(before.currentBid);
      expect(after.highestBidderId).toBeNull();
      expect(after.status).toBe("live");

      // admin events with object roomId
      const a0 = e.admin.count("auction:error");
      e.admin.emit("auction:sold-now", { roomId: { $ne: null } });
      e.admin.emit("auction:skip", { roomId: { $ne: null } });
      await until(() => e.admin.count("auction:error") - a0 >= 2);
      expect((await getRoom(e.db)).status).toBe("live");
    });

    it("ignores unknown extra fields (stripped), never persists them", async () => {
      const e = await env({}, { roundTimeSeconds: 30 });
      const m1 = await manager(e, "m1");
      await setupLiveRound(e.db, e.admin);
      bid(m1, 100, { currentBid: 99999, status: "sold", role: "admin", $set: { x: 1 } });
      await until(async () => (await bidsOf(e.db)).length === 1);
      const room = await getRoom(e.db);
      expect(room.currentBid).toBe(100);
      expect(room.status).toBe("live");
      const [b] = await bidsOf(e.db);
      expect(Object.keys(b).sort()).toEqual(["_id", "amount", "createdAt", "playerId", "roomId", "userId", "userName"]);
    });

    it("manager without room access cannot join or bid", async () => {
      const e = await env({}, { roundTimeSeconds: 30 });
      await setupLiveRound(e.db, e.admin);
      const m3 = await e.engine.connect(e.users.m3);
      const err = m3.next("auction:error");
      m3.emit("auction:join", { roomId: ROOM_ID });
      expect((await err).message).toMatch(/not allowed/i);
      expect(m3.count("auction:state")).toBe(0);

      bid(m3, 100);
      await until(() => m3.count("auction:error") >= 2);
      expect(await bidsOf(e.db)).toHaveLength(0);
      expect((await getRoom(e.db)).currentBid).toBe(90);
    });

    it("manager cannot emit admin events", async () => {
      const e = await env();
      const m1 = await manager(e, "m1");
      const snap = await getRoom(e.db);
      m1.emit("auction:set-player", { roomId: ROOM_ID, playerId: "p1" });
      m1.emit("auction:start", { roomId: ROOM_ID });
      m1.emit("auction:pause", { roomId: ROOM_ID });
      m1.emit("auction:sold-now", { roomId: ROOM_ID });
      m1.emit("auction:skip", { roomId: ROOM_ID });
      await until(() => m1.errors().filter((m) => /admin/i.test(m)).length >= 5);
      const after = await getRoom(e.db);
      expect(after.status).toBe(snap.status);
      expect(after.currentPlayer).toBeNull();
      expect(await sold(e.db)).toHaveLength(0);
    });
  });

  it("6. bid above remaining budget is rejected", async () => {
    const e = await env({}, { roundTimeSeconds: 30 });
    const m1 = await manager(e, "m1");
    await e.db.collection("managerStats").updateOne({ roomId: ROOM_ID, userId: e.users.m1.id }, { $set: { budgetSpent: 900 } });
    await setupLiveRound(e.db, e.admin);

    const err = m1.next("auction:error");
    bid(m1, 110);
    expect((await err).message).toMatch(/budget/i);
    expect(await bidsOf(e.db)).toHaveLength(0);
    expect((await getRoom(e.db)).currentBid).toBe(90);

    bid(m1, 100); // exactly the remaining budget
    await until(async () => (await bidsOf(e.db)).length === 1);
    expect((await getRoom(e.db)).currentBid).toBe(100);
  });

  it("7a. pause/resume preserves remaining time", async () => {
    const e = await env({}, { roundTimeSeconds: 6 });
    await setupLiveRound(e.db, e.admin);
    await sleep(1500);

    const paused = e.admin.next("auction:paused");
    e.admin.emit("auction:pause", { roomId: ROOM_ID });
    const { timer } = await paused;
    expect(timer).toBeGreaterThanOrEqual(4);
    expect(timer).toBeLessThanOrEqual(5);
    let room = await getRoom(e.db);
    expect(room.status).toBe("paused");
    expect(room.timer).toBe(timer);
    expect(room.endsAt).toBeNull();

    await sleep(1500); // time must not drain while paused
    expect((await getRoom(e.db)).timer).toBe(timer);

    const started = e.admin.next("auction:started");
    e.admin.emit("auction:start", { roomId: ROOM_ID });
    expect((await started).timer).toBe(timer);
    room = await getRoom(e.db);
    expect(room.status).toBe("live");
    const left = new Date(room.endsAt).getTime() - Date.now();
    expect(left).toBeGreaterThan((timer - 1) * 1000);
    expect(left).toBeLessThanOrEqual(timer * 1000);
  });

  it("7b. skip while settling is rejected", async () => {
    const e = await env({}, { roundTimeSeconds: 30 });
    await setupLiveRound(e.db, e.admin);
    await e.db.collection("auctionRooms").updateOne({ roomId: ROOM_ID }, { $set: { status: "settling" } });

    const err = e.admin.next("auction:error");
    e.admin.emit("auction:skip", { roomId: ROOM_ID });
    expect((await err).message).toMatch(/settled/i);
    const room = await getRoom(e.db);
    expect(room.status).toBe("settling");
    expect(room.currentPlayer).not.toBeNull();
  });

  describe("8. restart recovery", () => {
    it("live room with future endsAt is re-armed and settles", async () => {
      const e1 = await env({}, { roundTimeSeconds: 4 });
      const m1 = await manager(e1, "m1");
      await setupLiveRound(e1.db, e1.admin);
      bid(m1, 100);
      await e1.admin.waitFor("auction:bid-updated");
      e1.engine.crash();
      await sleep(200);
      expect(await sold(e1.db)).toHaveLength(0);
      expect((await getRoom(e1.db)).status).toBe("live");

      const engine2 = await startEngine(e1.db, { roundTimeSeconds: 4 });
      engines.push(engine2);
      await engine2.runtime.recoverRooms();
      expect(engine2.runtime.roomTimers.has(ROOM_ID)).toBe(true);
      expect((await getRoom(e1.db)).status).toBe("live");

      await until(async () => (await getRoom(e1.db)).status === "sold", { timeout: 10000, label: "sold" });
      const rows = await sold(e1.db);
      expect(rows).toHaveLength(1);
      expect(rows[0].winnerId).toBe(e1.users.m1.id);
      expect((await stats(e1.db, e1.users.m1.id)).budgetSpent).toBe(100);
    });

    it("live room with past endsAt is paused, nothing sold", async () => {
      const e1 = await env({}, { roundTimeSeconds: 30 });
      const m1 = await manager(e1, "m1");
      await setupLiveRound(e1.db, e1.admin);
      bid(m1, 100);
      await e1.admin.waitFor("auction:bid-updated");
      e1.engine.crash();
      await e1.db.collection("auctionRooms").updateOne({ roomId: ROOM_ID }, { $set: { endsAt: new Date(Date.now() - 5000) } });

      const engine2 = await startEngine(e1.db, { roundTimeSeconds: 30 });
      engines.push(engine2);
      await engine2.runtime.recoverRooms();

      const room = await getRoom(e1.db);
      expect(room.status).toBe("paused");
      expect(room.timer).toBe(0);
      expect(room.endsAt).toBeNull();
      expect(room.highestBidderId).toBe(e1.users.m1.id);
      expect(engine2.runtime.roomTimers.size).toBe(0);
      expect(await sold(e1.db)).toHaveLength(0);
    });

    it("room left settling is paused (not sold) or marked sold if the sale row exists", async () => {
      const e1 = await env({}, { roundTimeSeconds: 30 });
      await setupLiveRound(e1.db, e1.admin);
      e1.engine.crash();
      await e1.db.collection("auctionRooms").updateOne({ roomId: ROOM_ID }, { $set: { status: "settling" } });
      const engine2 = await startEngine(e1.db);
      engines.push(engine2);
      await engine2.runtime.recoverRooms();
      expect((await getRoom(e1.db)).status).toBe("paused");
    });
  });
});
