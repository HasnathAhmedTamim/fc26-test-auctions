import { NextResponse } from "next/server";

type ReadJsonResult =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | { ok: true; data: any }
  | { ok: false; response: NextResponse };

// Parses a JSON body, returning a 400 response instead of throwing on malformed input.
export async function readJsonBody(req: Request): Promise<ReadJsonResult> {
  try {
    return { ok: true, data: await req.json() };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }),
    };
  }
}
