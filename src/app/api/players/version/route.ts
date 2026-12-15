import { readJsonBody } from "@/lib/api/read-json";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { requireAdmin } from "@/lib/roles";
import {
  getActivePlayerEdition,
  listAvailablePlayerEditions,
  setActivePlayerEdition,
} from "@/lib/player-edition";
import { editionHasPlayers } from "@/services/player.service";

export async function GET() {
  const db = await getDb();
  const activeEdition = await getActivePlayerEdition(db);
  const editions = await listAvailablePlayerEditions(db);

  return NextResponse.json({ activeEdition, editions });
}

export async function POST(req: Request) {
  const access = await requireAdmin();
  if (!access.ok) return access.response;

  const parsedBody = await readJsonBody(req);

  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const edition = String(body?.edition ?? "").trim().toLowerCase();
  if (!edition) {
    return NextResponse.json({ error: "Edition is required" }, { status: 400 });
  }

  const db = await getDb();
  if (!(await editionHasPlayers(db, edition))) {
    return NextResponse.json({ error: `No players found for edition '${edition}'` }, { status: 404 });
  }

  await setActivePlayerEdition(db, edition);
  return NextResponse.json({ message: "Active player edition updated", activeEdition: edition });
}
