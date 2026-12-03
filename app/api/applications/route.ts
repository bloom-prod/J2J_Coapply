import { NextResponse } from "next/server";
import { requireUser, HttpError } from "@/lib/auth-server";
import { getUserCommunityId } from "@/lib/community";
import type { Actor } from "@/lib/core/actor";
import {
  listCommunityApplications,
  createApplication,
  updateApplication,
  deleteApplication,
} from "@/lib/core/applications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Thin HTTP adapter over lib/core/applications. Keep business rules there so
// future surfaces (REST v1, MCP, agents) share them.

function fail(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status });
}

function handleError(err: unknown) {
  if (err instanceof HttpError) return fail(err.statusCode, err.message);
  return fail(500, err instanceof Error ? err.message : "Server error");
}

async function actorFor(req: Request): Promise<Actor> {
  const user = await requireUser(req);
  const communityId = await getUserCommunityId(user.id, req);
  return { userId: user.id, communityId, source: "ui" };
}

export async function GET(req: Request) {
  try {
    const list = await listCommunityApplications(await actorFor(req));
    return NextResponse.json({ ok: true, applications: list });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: Request) {
  try {
    const actor = await actorFor(req);
    const { id } = await createApplication(actor, await req.json());
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return handleError(err);
  }
}

export async function PUT(req: Request) {
  try {
    const actor = await actorFor(req);
    const { id } = await updateApplication(actor, await req.json());
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    return handleError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    // Deleting needs no community scope, so skip that lookup.
    const user = await requireUser(req);
    const actor = { userId: user.id, source: "ui" as const };
    const body = await req.json().catch(() => ({}));
    const id = (body as { id?: unknown }).id || new URL(req.url).searchParams.get("id") || "";
    return NextResponse.json({ ok: true, ...(await deleteApplication(actor, id)) });
  } catch (err) {
    return handleError(err);
  }
}
