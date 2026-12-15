// Thin wrapper: all DB plumbing lives in src/lib/db/shared.mjs (shared with Next.js code).
import { DB_NAME, connectSharedDb, toObjectId } from "../../src/lib/db/shared.mjs";

export { DB_NAME, toObjectId };

export async function connectDb(mongoUri) {
  return connectSharedDb(mongoUri);
}
