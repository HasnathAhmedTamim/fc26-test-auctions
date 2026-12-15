import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { getClientIp, getSharedLimiter } from "@/lib/rate-limit.mjs";
import { getDb } from "@/lib/mongodb";
import { registerSchema } from "@/lib/validations";
import { createUserRecord, userExistsByEmail } from "@/services/user.service";

// 20 registrations per hour per IP (shared NATs are common); skipped when the IP is unknown.
const registerLimiter = getSharedLimiter("register", { limit: 20, windowMs: 60 * 60 * 1000 });

export async function POST(req: Request) {
  const ip = getClientIp(req.headers);
  const limit = ip === "unknown" ? { ok: true, retryAfterMs: 0 } : registerLimiter.check(ip);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid input" },
        { status: 400 }
      );
    }

    const normalizedEmail = parsed.data.email.trim().toLowerCase();
    const db = await getDb();

    if (await userExistsByEmail(db, normalizedEmail)) {
      // Generic message so the endpoint cannot be used to enumerate registered emails.
      return NextResponse.json({ error: "Could not create account" }, { status: 409 });
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const userId = await createUserRecord(db, {
      name: parsed.data.name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: "manager",
    });

    return NextResponse.json({
      message: "User created successfully",
      userId,
    });
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) {
      return NextResponse.json({ error: "Could not create account" }, { status: 409 });
    }
    console.error("Register failed:", error);
    return NextResponse.json(
      { error: "Something went wrong" },
      { status: 500 }
    );
  }
}
