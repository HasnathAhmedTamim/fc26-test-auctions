// Normalizes every user reference to the canonical STRING form of users._id.
//
//   node scripts/migrate-user-ids.mjs            # DRY RUN (default, read-only): prints the plan
//   node scripts/migrate-user-ids.mjs --apply    # performs the writes
//
// Steps (apply): 1) merge rows that collide once userId is stringified, 2) convert ObjectId
// userId values to strings, 3) create unique indexes. The canonical form is the string because
// every write path (sockets, services, routes) already writes strings; only legacy rows hold ObjectIds.
import dotenv from "dotenv";
import { configureMongoDns } from "../server/lib/dns-bootstrap.mjs";
import { connectDb } from "../server/lib/db.mjs";

dotenv.config({ path: ".env.local" });
dotenv.config();
configureMongoDns();

const APPLY = process.argv.includes("--apply");
const log = (...args) => console.log(...args);

// field = the user reference; dedupeKey = other fields that make a row unique with it.
const COLLECTIONS = [
  { name: "managerStats", field: "userId", dedupeKey: ["roomId"], merge: "managerStats" },
  { name: "roomAccess", field: "userId", dedupeKey: ["roomId"], merge: "newest" },
  { name: "lineups", field: "userId", dedupeKey: ["roomId"], merge: "newest" },
  { name: "userAchievements", field: "userId", dedupeKey: ["tournamentId", "badgeType"], merge: "oldest" },
  { name: "bids", field: "userId" },
  { name: "soldPlayers", field: "winnerId" },
  { name: "adminAuditLog", field: "userId" },
];

const UNIQUE_INDEXES = [
  { collection: "managerStats", keys: { roomId: 1, userId: 1 }, name: "managerStats_room_user_unique" },
  { collection: "roomAccess", keys: { roomId: 1, userId: 1 }, name: "roomAccess_room_user_unique" },
  { collection: "lineups", keys: { userId: 1, roomId: 1 }, name: "lineups_user_room_unique" },
];

const ts = (doc) => new Date(doc.updatedAt ?? doc.createdAt ?? 0).getTime() || 0;

function mergeManagerStats(docs) {
  const sorted = [...docs].sort((a, b) => ts(b) - ts(a));
  const survivor = sorted[0];
  const byPlayer = new Map();
  for (const doc of sorted) {
    for (const p of Array.isArray(doc.playersBought) ? doc.playersBought : []) {
      const id = String(p?.playerId ?? "");
      if (id && !byPlayer.has(id)) byPlayer.set(id, p);
    }
  }
  const playersBought = [...byPlayer.values()];
  const sumPlayers = playersBought.reduce((n, p) => n + Number(p.amount ?? 0), 0);
  const maxSpent = Math.max(...docs.map((d) => Number(d.budgetSpent ?? 0)));
  return { survivor, set: { playersBought, budgetSpent: Math.max(sumPlayers, maxSpent) } };
}

function pickSurvivor(docs, mode) {
  const sorted = [...docs].sort((a, b) => ts(b) - ts(a));
  return { survivor: mode === "oldest" ? sorted[sorted.length - 1] : sorted[0], set: {} };
}

const typeOf = (value) => (value && typeof value === "object" && value._bsontype === "ObjectId" ? "objectId" : typeof value);

async function planCollection(db, spec) {
  const col = db.collection(spec.name);
  const total = await col.countDocuments({});
  const objectIdRows = await col.countDocuments({ [spec.field]: { $type: "objectId" } });
  const stringRows = await col.countDocuments({ [spec.field]: { $type: "string" } });
  const otherRows = total - objectIdRows - stringRows;
  const merges = [];

  if (spec.merge) {
    const groups = new Map();
    const projection = { [spec.field]: 1, updatedAt: 1, createdAt: 1, playersBought: 1, budgetSpent: 1 };
    for (const key of spec.dedupeKey) projection[key] = 1;
    for await (const doc of col.find({}, { projection })) {
      const groupKey = [String(doc[spec.field] ?? ""), ...spec.dedupeKey.map((k) => String(doc[k] ?? ""))].join("|");
      if (!groups.has(groupKey)) groups.set(groupKey, []);
      groups.get(groupKey).push(doc);
    }
    for (const [groupKey, docs] of groups) {
      if (docs.length < 2) continue;
      const plan = spec.merge === "managerStats" ? mergeManagerStats(docs) : pickSurvivor(docs, spec.merge);
      merges.push({
        groupKey,
        keep: plan.survivor._id,
        remove: docs.filter((d) => String(d._id) !== String(plan.survivor._id)).map((d) => d._id),
        set: plan.set,
        types: docs.map((d) => typeOf(d[spec.field])),
      });
    }
  }
  return { spec, total, objectIdRows, stringRows, otherRows, merges };
}

async function applyPlan(db, plan) {
  const col = db.collection(plan.spec.name);
  for (const merge of plan.merges) {
    if (Object.keys(merge.set).length) {
      await col.updateOne({ _id: merge.keep }, { $set: { ...merge.set, updatedAt: new Date() } });
    }
    await col.deleteMany({ _id: { $in: merge.remove } });
  }
  if (plan.objectIdRows > 0) {
    const field = plan.spec.field;
    const res = await col.updateMany({ [field]: { $type: "objectId" } }, [{ $set: { [field]: { $toString: `$${field}` } } }]);
    log(`    converted ${res.modifiedCount} ${plan.spec.name}.${field} values to string`);
  }
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is missing (.env.local).");
    process.exit(1);
  }
  log(APPLY ? "MODE: APPLY (writes enabled)" : "MODE: DRY RUN (read-only). Pass --apply to write.");
  const { client, db } = await connectDb(uri);
  try {
    const plans = [];
    for (const spec of COLLECTIONS) plans.push(await planCollection(db, spec));

    log("\nCollection summary (canonical userId = string):");
    for (const p of plans) {
      log(
        `  ${p.spec.name}.${p.spec.field}: total=${p.total} string=${p.stringRows} objectId=${p.objectIdRows} other=${p.otherRows} collisions=${p.merges.length}`
      );
    }

    const allMerges = plans.flatMap((p) => p.merges.map((m) => ({ collection: p.spec.name, ...m })));
    if (allMerges.length) {
      log("\nPlanned merges (rows colliding after normalization):");
      for (const m of allMerges) {
        log(`  ${m.collection} [${m.groupKey}] keep=${m.keep} remove=${m.remove.join(",")} types=${m.types.join("/")}`);
        if (m.set.playersBought) {
          log(`    merged roster: ${m.set.playersBought.length} players, budgetSpent=${m.set.budgetSpent}`);
        }
      }
    } else {
      log("\nNo colliding rows.");
    }

    log("\nPlanned unique indexes:");
    for (const idx of UNIQUE_INDEXES) log(`  ${idx.collection} ${JSON.stringify(idx.keys)} (${idx.name})`);

    if (!APPLY) {
      const objectIds = plans.reduce((n, p) => n + p.objectIdRows, 0);
      log(`\nDry run complete: ${objectIds} ObjectId value(s) to convert, ${allMerges.length} merge group(s). No changes made.`);
      return;
    }

    for (const plan of plans) {
      log(`  applying ${plan.spec.name}...`);
      await applyPlan(db, plan);
    }
    for (const idx of UNIQUE_INDEXES) {
      try {
        await db.collection(idx.collection).createIndex(idx.keys, { unique: true, name: idx.name });
        log(`  index ${idx.name} ensured`);
      } catch (error) {
        console.error(`  index ${idx.name} FAILED: ${error?.message ?? error}`);
      }
    }
    log("\nMigration applied.");
  } finally {
    await client.close();
  }
}

await main();
