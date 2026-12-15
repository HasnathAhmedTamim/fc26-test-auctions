// Single definition of "may this user join/bid in this room" shared by REST, pages and sockets.
import { normalizeUserId, userIdMatch } from "../db/user-id.mjs";

/** Query for an active access grant. Omit roomId to match every room the user can join. */
export function buildRoomAccessQuery(userId, roomId) {
  const query = { userId: userIdMatch(userId), canJoin: true };
  if (roomId !== undefined) query.roomId = roomId;
  return query;
}

/** Admins always have access; managers need an explicit canJoin grant. */
export async function hasRoomAccess(db, { roomId, userId, role }) {
  if (role === "admin") return true;
  if (!normalizeUserId(userId)) return false;
  const access = await db.collection("roomAccess").findOne(buildRoomAccessQuery(userId, roomId));
  return Boolean(access);
}

export async function listAccessibleRoomIds(db, userId) {
  const rows = await db.collection("roomAccess").find(buildRoomAccessQuery(userId)).toArray();
  return [...new Set(rows.map((row) => String(row.roomId)))];
}
