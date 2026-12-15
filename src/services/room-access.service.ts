import { Db } from "mongodb";
import { normalizeUserId, userIdMatch } from "@/lib/db/user-id.mjs";
import { notifyRoomAccessRevoked } from "@/lib/auction/runtime-bridge";
import { findUserById } from "@/services/user.service";

export async function getRoomAccessManagers(db: Db, roomId: string) {
  const [users, permissions] = await Promise.all([
    db.collection("users").find({ role: "manager" }).sort({ name: 1 }).toArray(),
    db.collection("roomAccess").find({ roomId }).sort({ updatedAt: -1 }).toArray(),
  ]);

  const allowMap = new Map<string, boolean>();
  for (const permission of permissions) {
    const key = String(permission.userId ?? "");
    if (allowMap.has(key)) continue;
    allowMap.set(key, Boolean(permission.canJoin));
  }

  return users.map((user) => ({
    userId: String(user._id),
    userName: String(user.name ?? "Unknown Manager"),
    email: String(user.email ?? ""),
    canJoin: allowMap.get(String(user._id)) ?? false,
  }));
}

export async function bulkSetRoomAccess(
  db: Db,
  roomId: string,
  action: "grant-all" | "revoke-all",
  adminUserId: string
) {
  const nextCanJoin = action === "grant-all";
  const users = await db.collection("users").find({ role: "manager" }).toArray();

  if (users.length === 0) {
    return { message: "No managers found" };
  }

  const now = new Date();
  // One round trip. Legacy ObjectId-typed rows are matched (and normalized to string) by the filter.
  await db.collection("roomAccess").bulkWrite(
    users.map((user) => {
      const stringUserId = normalizeUserId(user._id);
      return {
        updateMany: {
          filter: { roomId, userId: userIdMatch(stringUserId) },
          update: {
            $set: { canJoin: nextCanJoin, updatedAt: now },
            $setOnInsert: { roomId, userId: stringUserId, createdAt: now },
          },
          // Only create a canonical string row when granting and nothing matched.
          upsert: nextCanJoin,
        },
      };
    }),
    { ordered: false }
  );
  if (!nextCanJoin) {
    await notifyRoomAccessRevoked(
      roomId,
      users.map((user) => normalizeUserId(user._id))
    );
  }

  await db.collection("adminAuditLog").insertOne({
    roomId,
    userId: adminUserId,
    userName: "Room Access",
    action: "room-access-bulk",
    message: nextCanJoin
      ? "Admin granted room access to all managers."
      : "Admin revoked room access from all managers.",
    createdAt: new Date().toISOString(),
  });

  return {
    message: nextCanJoin ? "Access granted for all managers" : "Access revoked for all managers",
  };
}

export async function setRoomAccess(
  db: Db,
  roomId: string,
  userId: string,
  canJoin: boolean
) {
  userId = normalizeUserId(userId);
  const user = await findUserById(db, userId);

  if (!user || user.role !== "manager") {
    return { ok: false as const, status: 404, error: "Manager not found" };
  }

  // Update every matching row (string or legacy ObjectId userId); upsert only when granting.
  await db.collection("roomAccess").updateMany(
    { roomId, userId: userIdMatch(userId) },
    {
      $set: { canJoin, updatedAt: new Date() },
      $setOnInsert: { roomId, userId, createdAt: new Date() },
    },
    { upsert: canJoin }
  );

  if (!canJoin) {
    await notifyRoomAccessRevoked(roomId, [userId]);
  }

  await db.collection("adminAuditLog").insertOne({
    roomId,
    userId,
    userName: String(user.name ?? "Unknown Manager"),
    action: "room-access",
    message: canJoin
      ? `Admin granted room access for ${String(user.name ?? "manager")}.`
      : `Admin revoked room access for ${String(user.name ?? "manager")}.`,
    createdAt: new Date().toISOString(),
  });

  return {
    ok: true as const,
    message: canJoin ? "Access granted" : "Access revoked",
  };
}
