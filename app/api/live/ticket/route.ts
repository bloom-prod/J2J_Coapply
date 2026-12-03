import { NextResponse } from "next/server";
import { requireUser, HttpError } from "@/lib/auth-server";
import { signSseTicket, SSE_TICKET_TTL_SECONDS } from "@/lib/jwt";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Trade the Bearer session for a 60-second ticket that only /api/live accepts.
// See the comment in app/api/live/route.ts for why.
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const ticket = await signSseTicket(user.id);
    return NextResponse.json(
      { ok: true, ticket, expiresIn: SSE_TICKET_TTL_SECONDS },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ ok: false, error: err.message }, { status: err.statusCode });
    return NextResponse.json({ ok: false, error: "Server error" }, { status: 500 });
  }
}
