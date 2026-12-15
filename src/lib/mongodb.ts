import { DB_NAME, getSharedMongoClient } from "@/lib/db/shared.mjs";

export async function getDb() {
  // One MongoClient per process, shared with the custom Socket.IO server.
  const client = getSharedMongoClient();
  await client.connect();
  return client.db(DB_NAME);
}

export { DB_NAME };
