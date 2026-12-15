import { userIdMatch } from "@/lib/db/user-id.mjs";

/** Tolerant filter matching both canonical string and legacy ObjectId userId values. */
export function buildUserIdQuery(userId: string) {
  const match = userIdMatch(userId);
  if (typeof match === "string") {
    return { userId: match };
  }
  return { $or: (match as { $in: unknown[] }).$in.map((value: unknown) => ({ userId: value })) };
}
