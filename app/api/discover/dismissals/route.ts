import { NextResponse } from "next/server";
import { requireUser, HttpError } from "@/lib/auth-server";
import { dismissCompanies, restoreCompanies } from "@/lib/core/discover";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(err: unknown) {
  if (err instanceof HttpError) return NextResponse.json({ ok: false, error: err.message }, { status: err.statusCode });
  return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Server error" }, { status: 500 });
}

// POST { company } | { companies: [] } → hide from Discover
export async function POST(req: Request) {
  try {
    const user = await requireUser(req);
    const result = await dismissCompanies({ userId: user.id }, await req.json().catch(() => ({})));
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return fail(err);
  }
}

// DELETE { company } | { companies: [] } → restore
export async function DELETE(req: Request) {
  try {
    const user = await requireUser(req);
    const result = await restoreCompanies({ userId: user.id }, await req.json().catch(() => ({})));
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return fail(err);
  }
}
