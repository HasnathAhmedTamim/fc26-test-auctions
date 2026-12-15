import { describe, expect, it } from "vitest";
import {
  bidPayloadSchema,
  parsePayload,
  roomPayloadSchema,
  setPlayerPayloadSchema,
} from "../../../server/socket/validation.mjs";

const socket = { emit: () => {} };

describe("socket payload schemas", () => {
  it("rejects operator objects and oversized roomIds", () => {
    expect(roomPayloadSchema.safeParse({ roomId: { $gt: "" } }).success).toBe(false);
    expect(roomPayloadSchema.safeParse({ roomId: "x".repeat(65) }).success).toBe(false);
    expect(roomPayloadSchema.safeParse({ roomId: "abc123" }).success).toBe(true);
    expect(parsePayload(roomPayloadSchema, null, socket).ok).toBe(false);
  });

  it("validates bid amounts", () => {
    expect(bidPayloadSchema.safeParse({ roomId: "r", amount: 120 }).success).toBe(true);
    expect(bidPayloadSchema.safeParse({ roomId: "r", amount: -1 }).success).toBe(false);
    expect(bidPayloadSchema.safeParse({ roomId: "r", amount: "120" }).success).toBe(false);
    expect(bidPayloadSchema.safeParse({ roomId: "r", amount: Infinity }).success).toBe(false);
  });

  it("requires a player id for set-player", () => {
    expect(setPlayerPayloadSchema.safeParse({ roomId: "r", playerId: "p1" }).success).toBe(true);
    expect(
      setPlayerPayloadSchema.safeParse({ roomId: "r", player: { id: "p1", basePrice: 9999 } }).success
    ).toBe(true);
    expect(setPlayerPayloadSchema.safeParse({ roomId: "r" }).success).toBe(false);
    expect(setPlayerPayloadSchema.safeParse({ roomId: "r", player: { id: { $ne: 1 } } }).success).toBe(false);
  });
});
