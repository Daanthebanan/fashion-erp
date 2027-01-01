import { NextResponse } from "next/server";
import { getPortalContext, saveMarketingOptIn, type PortalMembership } from "@/lib/portal/server";

export const dynamic = "force-dynamic";

/** Aan- of afmelden voor mails over nieuwe collecties, acties en nieuws. */
export async function POST(request: Request) {
  const context = await getPortalContext();
  if (!context.active) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { optIn?: unknown } | null;
  if (typeof body?.optIn !== "boolean") return NextResponse.json({ error: "invalid" }, { status: 400 });
  const ok = await saveMarketingOptIn(context as typeof context & { active: PortalMembership }, body.optIn);
  return ok
    ? NextResponse.json({ ok: true, optIn: body.optIn })
    : NextResponse.json({ error: "failed" }, { status: 500 });
}
