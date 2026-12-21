import { NextResponse } from "next/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { AccessError, getAccess, requireAdmin } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

/**
 * Een nieuwe persoon uitnodigen: Supabase stuurt een uitnodigingsmail en
 * daarna wordt het account met rol (en agentschap) aan de organisatie
 * gekoppeld. Hiervoor is SUPABASE_SERVICE_ROLE_KEY op de server nodig.
 */
export async function POST(request: Request) {
  try {
    const access = await getAccess();
    requireAdmin(access);

    const body = (await request.json()) as Record<string, unknown>;
    const email = String(body.email ?? "").trim().toLowerCase();
    const role = String(body.role ?? "read_only");
    const fullName = String(body.fullName ?? "").trim();
    const agencyId = body.agencyId ? String(body.agencyId) : null;

    if (!email.includes("@")) {
      throw new AccessError("Vul een geldig e-mailadres in.", 400);
    }
    if (role === "agent" && !agencyId) {
      throw new AccessError("Kies een agentschap voor een agent.", 400);
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !serviceKey) {
      throw new AccessError(
        "Uitnodigen per e-mail is nog niet ingesteld. Nodig de persoon uit via Supabase → Authentication → Users → Invite user en koppel het account daarna hier met ‘Bestaand account koppelen’.",
        501,
      );
    }

    const admin = createAdminClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const origin =
      process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;

    const { error: inviteError } = await admin.auth.admin.inviteUserByEmail(
      email,
      {
        data: { full_name: fullName },
        redirectTo: `${origin}/login/wachtwoord`,
      },
    );

    // Bestaat het account al, dan koppelen we het gewoon.
    if (inviteError && !/already|registered|exists/i.test(inviteError.message)) {
      throw new AccessError(inviteError.message, 400);
    }

    const { error } = await access.supabase.rpc("upsert_member_by_email", {
      p_organization_id: access.organizationId,
      p_email: email,
      p_role: role,
      p_full_name: fullName,
      p_agency_id: agencyId,
    });

    if (error) throw new AccessError(error.message, 400);

    return NextResponse.json({ ok: true, invited: !inviteError });
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Uitnodigen mislukt." },
      { status },
    );
  }
}
