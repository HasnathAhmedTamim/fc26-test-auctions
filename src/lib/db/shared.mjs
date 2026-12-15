// Plain ESM shared by the custom server (server/*.mjs) and Next.js (TS) code, so both sides
// use one DB name, one ObjectId helper and ONE MongoClient (connection pool) per process.
import { MongoClient, ObjectId, ServerApiVersion } from "mongodb";

export const DB_NAME = "fc26-auction";

const CLIENT_KEY = "__fc26MongoClient";

/** @param {string} value */
export function toObjectId(value) {
  try {
    return new ObjectId(value);
  } catch {
    return null;
  }
}

/**
 * Returns the process-wide MongoClient (cached on globalThis so Next HMR/route bundles and
 * the custom server share it). The client is created lazily and connected by the caller.
 * @param {string} [uri]
 * @returns {MongoClient}
 */
export function getSharedMongoClient(uri = process.env.MONGODB_URI) {
  const store = /** @type {Record<string, MongoClient | undefined>} */ (/** @type {unknown} */ (globalThis));
  if (!store[CLIENT_KEY]) {
    if (!uri) {
      throw new Error("Please add MONGODB_URI to .env.local");
    }
    store[CLIENT_KEY] = new MongoClient(uri, {
      serverApi: { version: ServerApiVersion.v1, strict: false, deprecationErrors: true },
    });
  }
  return /** @type {MongoClient} */ (store[CLIENT_KEY]);
}

/** Connects the shared client and returns `{ client, db }`. */
export async function connectSharedDb(uri = process.env.MONGODB_URI) {
  const client = getSharedMongoClient(uri);
  await client.connect();
  return { client, db: client.db(DB_NAME) };
}

/** Closes and forgets the shared client (graceful shutdown / tests). */
export async function closeSharedMongoClient() {
  const store = /** @type {Record<string, MongoClient | undefined>} */ (/** @type {unknown} */ (globalThis));
  const client = store[CLIENT_KEY];
  store[CLIENT_KEY] = undefined;
  await client?.close();
}
