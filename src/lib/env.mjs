// Startup environment validation shared by the custom server (and usable from Next code).
import { z } from "zod";

const optionalUrl = z
  .string()
  .trim()
  .url("must be a valid URL (e.g. https://your-app.onrender.com)")
  .optional()
  .or(z.literal("").transform(() => undefined));

export const serverEnvSchema = z.object({
  MONGODB_URI: z
    .string({ error: "is required" })
    .trim()
    .refine((value) => /^mongodb(\+srv)?:\/\//.test(value), {
      message: "must start with mongodb:// or mongodb+srv://",
    }),
  AUTH_SECRET: z
    .string({ error: "is required (generate one with: openssl rand -hex 32)" })
    .min(16, "must be at least 16 characters (32+ recommended: openssl rand -hex 32)"),
  AUTH_URL: optionalUrl,
  NEXT_PUBLIC_APP_URL: optionalUrl,
  PORT: z.coerce.number().int().min(1).max(65535).optional(),
  MONGODB_DNS_SERVERS: z.string().optional(),
});

/**
 * Validates process env. Returns { ok: true, env, warnings } or { ok: false, message }.
 * The message lists every problem so a misconfigured deploy is fixed in one go.
 */
export function validateServerEnv(source = process.env) {
  const parsed = serverEnvSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => `  - ${issue.path.join(".") || "env"}: ${issue.message}`);
    return {
      ok: false,
      message: `Invalid environment configuration:\n${lines.join("\n")}\nSet these in Render -> Environment (or .env.local locally). See .env.example.`,
    };
  }
  const warnings = [];
  if (parsed.data.AUTH_SECRET.length < 32) {
    warnings.push("AUTH_SECRET is shorter than 32 characters; generate a stronger one with `openssl rand -hex 32`.");
  }
  return { ok: true, env: parsed.data, warnings };
}
