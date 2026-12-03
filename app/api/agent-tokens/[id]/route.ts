import { NextResponse } from "next/server";
import { requireUser, HttpError } from "@/lib/auth-server";
import { revokeAgentToken } from "@/lib/agent-tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// DELETE /api/agent-tokens/:id — revoke immediately.
export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  try {
    const user = await requireUser(req);
    await revokeAgentToken(user.id, params.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof HttpError) return NextResponse.json({ ok: false, error: err.message }, { status: err.statusCode });
    return NextResponse.json({ ok: false, error: "Something went wrong on our side. Try again." }, { status: 500 });
  }
}
