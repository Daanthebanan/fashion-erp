import { NextResponse } from "next/server";
import { AccessError, getAccess, requireInternal } from "@/lib/auth/access";
import { getAdminClient } from "@/lib/supabase/admin";
import { appOrigin, resolveCustomerUuid, toPortalUser } from "@/lib/portal/manage";
import { sendAccountMail } from "@/lib/portal/account-mail";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

function fail(error: unknown, fallback: string) {
  const status = error instanceof AccessError ? error.status : 500;
  return NextResponse.json(
    { error: error instanceof Error ? error.message : fallback },
    { status },
  );
}

/** Wie van deze klant kan inloggen in de klantomgeving. */
export async function GET(_: Request, { params }: Params) {
  try {
    const { id } = await params;
    const access = await getAccess();
    requireInternal(access);
    const customerId = await resolveCustomerUuid(access, id);

    const { data, error } = await access.supabase
      .from("customer_portal_users")
      .select("*")
      .eq("organization_id", access.organizationId)
      .eq("customer_id", customerId)
      .order("created_at", { ascending: true });

    if (error) throw new AccessError(error.message, 500);
    return NextResponse.json((data ?? []).map((row) => toPortalUser(row)));
  } catch (error) {
    return fail(error, "Gebruikers laden is mislukt.");
  }
}

/**
 * Iemand van deze klant uitnodigen. Supabase stuurt een uitnodigingsmail
 * met een link om een wachtwoord te kiezen; daarna wordt het account aan de
 * klant gekoppeld. Bestaat het account al (bijvoorbeeld als klant van een
 * ander bedrijf), dan wordt het alleen gekoppeld.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { id } = await params;
    const access = await getAccess();
    requireInternal(access);
    const customerId = await resolveCustomerUuid(access, id);

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const email = String(body.email ?? "").trim().toLowerCase();
    const fullName = String(body.fullName ?? "").trim();
    const language = body.language === "en" ? "en" : "nl";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new AccessError("Vul een geldig e-mailadres in.", 400);
    }

    const { data: settings } = await access.supabase
      .from("portal_settings")
      .select("enabled")
      .eq("organization_id", access.organizationId)
      .maybeSingle();

    // Eerst controleren, zodat er geen uitnodiging uitgaat naar iemand die
    // al medewerker of agent van dit bedrijf is.
    const { data: members } = await access.supabase.rpc("member_directory", {
      p_organization_id: access.organizationId,
    });
    if (
      ((members ?? []) as { email?: string }[]).some(
        (member) => String(member.email ?? "").toLowerCase() === email,
      )
    ) {
      throw new AccessError("Dit e-mailadres hoort bij een medewerker of agent van dit bedrijf.", 400);
    }

    const origin = await appOrigin();

    // Eerst de eigen mail in de naam van het bedrijf; is Resend nog niet
    // ingesteld, dan de standaardmail van Supabase.
    const branded = await sendAccountMail({
      kind: "invite",
      email,
      organizationId: access.organizationId,
      language,
      fullName,
      origin,
    });
    if (branded.error) throw new AccessError(branded.error, 400);

    let alreadyExisted = branded.reason === "exists";
    if (!branded.sent) {
      const { error: inviteError } = await getAdminClient().auth.admin.inviteUserByEmail(email, {
        data: { full_name: fullName },
        redirectTo: `${origin}/login/wachtwoord`,
      });
      alreadyExisted = Boolean(
        inviteError && /already|registered|exists/i.test(inviteError.message),
      );
      if (inviteError && !alreadyExisted) throw new AccessError(inviteError.message, 400);
    }

    const { error } = await access.supabase.rpc("portal_link_user", {
      p_organization_id: access.organizationId,
      p_customer_id: customerId,
      p_email: email,
      p_full_name: fullName,
      p_language: language,
    });
    if (error) throw new AccessError(error.message, 400);

    return NextResponse.json({
      ok: true,
      invited: !alreadyExisted,
      branded: branded.sent,
      portalEnabled: Boolean(settings?.enabled),
    });
  } catch (error) {
    return fail(error, "Uitnodigen is mislukt.");
  }
}
