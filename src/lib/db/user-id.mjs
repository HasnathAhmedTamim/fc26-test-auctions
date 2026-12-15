// Canonical form of a user reference stored in documents (managerStats, roomAccess, bids,
// lineups, userAchievements, ...) is the STRING form of users._id. Legacy rows may still hold
// an ObjectId until `scripts/migrate-user-ids.mjs --apply` has run, so reads stay tolerant.
import { toObjectId } from "./shared.mjs";

const OBJECT_ID_HEX = /^[a-f0-9]{24}$/i;

/** The one helper every write path uses to produce a userId value. */
export function normalizeUserId(value) {
  return String(value ?? "").trim();
}

/** All stored representations of a user id: canonical string first, ObjectId variant second. */
export function userIdVariants(userId) {
  const canonical = normalizeUserId(userId);
  if (!OBJECT_ID_HEX.test(canonical)) return [canonical];
  const objectId = toObjectId(canonical);
  return objectId ? [canonical, objectId] : [canonical];
}

/** Value for `{ userId: <value> }` that matches both string and legacy ObjectId rows. */
export function userIdMatch(userId) {
  const variants = userIdVariants(userId);
  return variants.length === 1 ? variants[0] : { $in: variants };
}
