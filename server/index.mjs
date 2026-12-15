import dotenv from "dotenv";
import { createServer } from "node:http";
import next from "next";
import { Server } from "socket.io";
import { fetchAuctionRuntimeSettings } from "../src/lib/auction/runtime-settings.mjs";
import { validateServerEnv } from "../src/lib/env.mjs";
import { configureMongoDns } from "./lib/dns-bootstrap.mjs";
import { connectDb } from "./lib/db.mjs";
import { ensureIndexes } from "./lib/ensure-indexes.mjs";
import { createSocketAuthMiddleware } from "./socket/auth.mjs";
import { createRoomRuntime } from "./socket/room-runtime.mjs";
import { registerAuctionHandlers } from "./socket/handlers.mjs";

dotenv.config({ path: ".env.local" });
dotenv.config();

configureMongoDns();

function resolveAppUrl() {
  return (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.AUTH_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    process.env.RAILWAY_STATIC_URL ||
    "http://localhost:3000"
  )
    .trim()
    .replace(/\/$/, "");
}

function resolveAllowedOrigins() {
  return [
    resolveAppUrl(),
    process.env.RENDER_EXTERNAL_URL,
    process.env.AUTH_URL,
    process.env.NEXT_PUBLIC_APP_URL,
  ]
    .filter(Boolean)
    .map((value) => String(value).trim().replace(/\/$/, ""));
}

function createCorsOriginChecker() {
  const allowed = new Set(resolveAllowedOrigins());

  return (origin, callback) => {
    if (!origin) {
      callback(null, true);
      return;
    }

    const normalized = origin.replace(/\/$/, "");
    if (allowed.has(normalized)) {
      callback(null, true);
      return;
    }

    callback(new Error(`Socket.IO CORS blocked origin: ${origin}`));
  };
}

const dev = process.env.NODE_ENV !== "production";
// Do not use process.env.HOSTNAME — Render/Linux containers set it to the pod name,
// which breaks load balancer routing (502). Always bind all interfaces in production.
const bindHost = process.env.BIND_HOST || "0.0.0.0";
const port = Number(process.env.PORT) || 3000;
const appUrl = resolveAppUrl();
const mongoUri = process.env.MONGODB_URI;

const app = next({ dev });
let nextHandler = null;
let bootError = null;
let isReady = false;
let ioServer = null;
let roomRuntime = null;
let mongoClient = null;
let shuttingDown = false;

function writeResponse(res, statusCode, body) {
  res.writeHead(statusCode, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(body);
}

const httpServer = createServer((req, res) => {
  const path = req.url?.split("?")[0] ?? "/";

  if (path === "/health") {
    if (bootError) {
      writeResponse(res, 503, `error: ${bootError.message}`);
      return;
    }
    writeResponse(res, isReady ? 200 : 200, isReady ? "ok" : "starting");
    return;
  }

  if (bootError) {
    writeResponse(res, 503, `Server failed to start: ${bootError.message}`);
    return;
  }

  if (!isReady || !nextHandler) {
    writeResponse(res, 503, "Server is starting, please retry in a few seconds.");
    return;
  }

  nextHandler(req, res);
});

httpServer.listen(port, bindHost, () => {
  console.log(`> Listening on ${bindHost}:${port}`);
  void bootstrap();
});

async function bootstrap() {
  const envCheck = validateServerEnv(process.env);
  if (!envCheck.ok) {
    bootError = new Error(envCheck.message);
    console.error(envCheck.message);
    return;
  }
  for (const warning of envCheck.warnings) console.warn(`> Warning: ${warning}`);

  try {
    console.log("> Preparing Next.js...");
    await app.prepare();
    nextHandler = app.getRequestHandler();

    console.log("> Connecting to MongoDB...");
    const { client, db } = await connectDb(mongoUri);
    mongoClient = client;
    await ensureIndexes(db);

    const runtimeSettingsCache = { value: null, fetchedAt: 0 };

    async function getAuctionSettings() {
      return fetchAuctionRuntimeSettings(db, runtimeSettingsCache);
    }

    const io = new Server(httpServer, {
      cors: {
        origin: createCorsOriginChecker(),
        methods: ["GET", "POST"],
        credentials: true,
      },
    });

    const runtime = createRoomRuntime({ db, io, getAuctionSettings });

    ioServer = io;
    roomRuntime = runtime;

    io.use(createSocketAuthMiddleware());
    registerAuctionHandlers(io, { db, getAuctionSettings, runtime });

    // REST routes run in this same process; let them stop timers and notify clients.
    globalThis.__auctionRuntime = {
      handleRoomLifecycle: (roomId, action) => runtime.handleRoomLifecycle(roomId, action),
      revokeUserFromRoom: (roomId, userId) => runtime.revokeUserFromRoom(roomId, userId),
    };

    // Re-arm or pause rooms left live by a previous process.
    await runtime.recoverRooms();

    isReady = true;
    console.log(`> Ready at ${appUrl}`);
    console.log("> Socket.IO enabled for live auction.");
  } catch (error) {
    bootError = error instanceof Error ? error : new Error(String(error));
    console.error("Failed to start application:", bootError);
  }
}

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection:", reason);
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error);
  process.exit(1);
});

async function gracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`> ${signal} received, shutting down...`);

  const forceExit = setTimeout(() => process.exit(1), 10_000);
  forceExit.unref();

  try {
    roomRuntime?.shutdown();
    if (ioServer) await new Promise((resolve) => ioServer.close(() => resolve()));
    if (httpServer.listening) await new Promise((resolve) => httpServer.close(() => resolve()));
    await mongoClient?.close();
  } catch (error) {
    console.error("Error during shutdown:", error);
  }
  process.exit(0);
}

process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => void gracefulShutdown("SIGINT"));
