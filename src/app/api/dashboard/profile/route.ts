import { readJsonBody } from "@/lib/api/read-json";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { auth } from "@/auth";
import { getDb } from "@/lib/mongodb";
import { toObjectId } from "@/lib/db/object-id";

export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await getDb();
  const userObjectId = toObjectId(session.user.id);
  const user = await db.collection("users").findOne(
    userObjectId ? { _id: userObjectId } : { _id: session.user.id as never },
    { projection: { name: 1, email: 1, role: 1 } }
  );

  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  return NextResponse.json({
    name: String(user.name ?? ""),
    email: String(user.email ?? ""),
    role: String(user.role ?? "manager"),
  });
}

export async function PATCH(req: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsedBody = await readJsonBody(req);

  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const name = String(body?.name ?? "").trim();
  const password = String(body?.password ?? "");
  const currentPassword = String(body?.currentPassword ?? "");

  if (!name) {
    return NextResponse.json({ error: "Name is required" }, { status: 400 });
  }

  if (password && password.length < 6) {
    return NextResponse.json({ error: "Password must be at least 6 characters" }, { status: 400 });
  }

  if (name.length > 60) {
    return NextResponse.json({ error: "Name must be at most 60 characters" }, { status: 400 });
  }
  if (password.length > 72) {
    return NextResponse.json({ error: "Password must be at most 72 characters" }, { status: 400 });
  }

  const db = await getDb();
  const userObjectId = toObjectId(session.user.id);

  if (password) {
    // Changing the password requires proof of the current one (hijacked-session protection).
    if (!currentPassword) {
      return NextResponse.json(
        { error: "Current password is required to change your password" },
        { status: 400 }
      );
    }
    const existing = await db.collection("users").findOne(
      userObjectId ? { _id: userObjectId } : { _id: session.user.id as never },
      { projection: { passwordHash: 1 } }
    );
    if (!existing) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }
    const matches = await bcrypt.compare(currentPassword, String(existing.passwordHash ?? ""));
    if (!matches) {
      return NextResponse.json({ error: "Current password is incorrect" }, { status: 403 });
    }
  }

  const update: Record<string, unknown> = {
    name,
    updatedAt: new Date(),
  };

  if (password) {
    update.passwordHash = await bcrypt.hash(password, 10);
  }

  const result = await db.collection("users").updateOne(
    userObjectId ? { _id: userObjectId } : { _id: session.user.id as never },
    { $set: update }
  );

  if (!result.matchedCount) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  return NextResponse.json({ message: "Profile updated", name });
}
