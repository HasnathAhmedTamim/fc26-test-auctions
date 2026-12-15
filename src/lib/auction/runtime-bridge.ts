type AuctionRuntimeBridge = {
  handleRoomLifecycle: (roomId: string, action: "end" | "reset" | "delete") => Promise<void>;
  revokeUserFromRoom?: (roomId: string, userId: string) => Promise<void>;
};

// The custom server (server/index.mjs) registers the Socket.IO runtime on globalThis.
// It is absent in plain `next dev`/serverless, in which case these calls are no-ops.
export async function notifyRoomLifecycle(roomId: string, action: "end" | "reset" | "delete") {
  const bridge = (globalThis as { __auctionRuntime?: AuctionRuntimeBridge }).__auctionRuntime;
  if (!bridge) return;

  try {
    await bridge.handleRoomLifecycle(roomId, action);
  } catch (error) {
    console.error(`Failed to notify auction runtime (${action} ${roomId}):`, error);
  }
}

// Makes the revoked manager's live sockets leave the room so they stop receiving broadcasts.
export async function notifyRoomAccessRevoked(roomId: string, userIds: string[]) {
  const bridge = (globalThis as { __auctionRuntime?: AuctionRuntimeBridge }).__auctionRuntime;
  if (!bridge?.revokeUserFromRoom) return;
  for (const userId of userIds) {
    try {
      await bridge.revokeUserFromRoom(roomId, userId);
    } catch (error) {
      console.error(`Failed to revoke socket access (${roomId}/${userId}):`, error);
    }
  }
}
