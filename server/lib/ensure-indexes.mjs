// Idempotent index bootstrap. Unique indexes can fail on legacy duplicate data
// (userId may still be stored as both string and ObjectId; run scripts/migrate-user-ids.mjs); that logs a warning, never crashes.

const INDEXES = [
  { collection: "users", keys: { email: 1 }, options: { unique: true, name: "users_email_unique" } },
  { collection: "auctionRooms", keys: { roomId: 1 }, options: { unique: true, name: "auctionRooms_roomId_unique" } },
  { collection: "managerStats", keys: { userId: 1, roomId: 1 }, options: { name: "managerStats_user_room" } },
  // Unique after `node scripts/migrate-user-ids.mjs --apply` normalizes userId types and merges duplicates.
  { collection: "managerStats", keys: { roomId: 1, userId: 1 }, options: { unique: true, name: "managerStats_room_user_unique" } },
  { collection: "roomAccess", keys: { roomId: 1, userId: 1 }, options: { unique: true, name: "roomAccess_room_user_unique" } },
  { collection: "lineups", keys: { userId: 1, roomId: 1 }, options: { unique: true, name: "lineups_user_room_unique" } },
  { collection: "adminAuditLog", keys: { roomId: 1, createdAt: -1 }, options: { name: "adminAuditLog_room_createdAt" } },
  { collection: "userAchievements", keys: { userId: 1 }, options: { name: "userAchievements_user" } },
  { collection: "soldPlayers", keys: { roomId: 1, playerId: 1 }, options: { unique: true, name: "soldPlayers_room_player_unique" } },
  { collection: "bids", keys: { roomId: 1, createdAt: -1 }, options: { name: "bids_room_createdAt" } },
];

export async function ensureIndexes(db, logger = console) {
  for (const { collection, keys, options } of INDEXES) {
    try {
      await db.collection(collection).createIndex(keys, options);
    } catch (error) {
      if (error?.code === 11000 || /duplicate key|E11000/i.test(String(error?.message))) {
        logger.warn(
          `[indexes] Could not create unique index ${options.name} on ${collection}: duplicate data exists. Deduplicate and re-run \`npm run db:indexes\`.`
        );
      } else {
        logger.warn(`[indexes] Failed to create index ${options.name} on ${collection}:`, error?.message ?? error);
      }
    }
  }
}
