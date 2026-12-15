import dotenv from "dotenv";
import { configureMongoDns } from "../server/lib/dns-bootstrap.mjs";
import { connectDb } from "../server/lib/db.mjs";
import { ensureIndexes } from "../server/lib/ensure-indexes.mjs";

dotenv.config({ path: ".env.local" });
dotenv.config();
configureMongoDns();

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is missing.");
  process.exit(1);
}

const { client, db } = await connectDb(uri);
try {
  await ensureIndexes(db);
  console.log("Index bootstrap finished.");
} finally {
  await client.close();
}
