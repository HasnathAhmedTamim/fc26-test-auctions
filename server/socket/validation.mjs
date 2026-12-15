import { z } from "zod";

const roomIdSchema = z.string().trim().min(1).max(64);
const idSchema = z.union([z.string().trim().min(1).max(128), z.number().finite()]);

export const roomPayloadSchema = z.object({ roomId: roomIdSchema });

export const bidPayloadSchema = z.object({
  roomId: roomIdSchema,
  amount: z.number().finite().positive().max(1_000_000_000),
  // Identity fields are never trusted; they are only compared against the socket user.
  userId: z.union([z.string().max(128), z.number()]).optional(),
  userName: z.string().max(200).optional(),
});

export const setPlayerPayloadSchema = z
  .object({
    roomId: roomIdSchema,
    playerId: idSchema.optional(),
    player: z.object({ id: idSchema }).loose().optional(),
  })
  .refine((value) => value.playerId !== undefined || value.player?.id !== undefined, {
    message: "playerId is required",
  });

// Returns { ok: true, data } or { ok: false, message } and notifies the socket on failure.
export function parsePayload(schema, payload, socket) {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const issue = result.error.issues[0];
    const message = issue?.path?.length ? `Invalid ${issue.path.join(".")}` : "Invalid request payload";
    socket?.emit?.("auction:error", { message });
    return { ok: false, message };
  }
  return { ok: true, data: result.data };
}
