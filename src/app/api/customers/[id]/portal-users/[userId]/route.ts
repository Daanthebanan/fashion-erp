import { NextResponse } from "next/server";
import { AccessError, getAccess, requireInternal } from "@/lib/auth/access";
import { createLinkClient, getAdminClient } from "@/lib/supabase/admin";
import { appOrigin, resolveCustomerUuid, toPortalUser } from "@/lib/portal/manage";
import { sendAccountMail } from "@/lib/portal/account-mail";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; userId: string }> };

function fail(error: unknown, fallback: string) {
  const status = error instanceof AccessError ? error.status : 500;
  return NextResponse.json(
    { error: error instanceof Error ? error.message : fallback },
    { status },
  );
}

async function findRow(params: Params["params"]) {
  const { id, userId } = await params;
  const access = await getAccess();
  requireInternal(access);
  const customerId = await resolveCustomerUuid(access, id);

  const { data, error } = await access.supabase
    .from("customer_portal_users")
    .select("*")
    .eq("organization_id", access.organizationId)
    .eq("customer_id", customerId)
    .eq("id", userId)
    .maybeSingle();

  if (error) throw new AccessError(error.message, 500);
  if (!data) throw new AccessError("Gebruiker niet gevonden.", 404);
  return { access, row: data as Record<string, unknown> };
}

/** Taal, naam of toegang (actief/geblokkeerd) aanpassen. */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const { access, row } = await findRow(params);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const changes: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.active === "boolean") changes.active = body.active;
    if (body.language === "nl" || body.language === "en") changes.language = body.language;
    if (typeof body.fullName === "string") changes.full_name = body.fullName.trim();

    const { data, error } = await access.supabase
      .from("customer_portal_users")
      .update(changes)
      .eq("id", String(row.id))
      .eq("organization_id", access.organizationId)
      .select("*")
      .single();

    if (error) throw new AccessError(error.message, 500);
    return NextResponse.json(toPortalUser(data));
  } catch (error) {
    return fail(error, "Opslaan is mislukt.");
  }
}

/**
 * Nieuwe mail sturen: een uitnodiging als de persoon nog nooit heeft
 * ingelogd, anders een link om een nieuw wachtwoord te kiezen.
 */
export async function POST(_: Request, { params }: Params) {
  try {
    const { access, row } = await findRow(params);
    const admin = getAdminClient();
    const origin = await appOrigin();
    const redirectTo = `${origin}/login/wachtwoord`;
    const email = String(row.email);

    const { data: user } = await admin.auth.admin.getUserById(String(row.user_id));
    const neverSignedIn = !user?.user?.last_sign_in_at;

    // Eigen mail in de naam van het bedrijf, als Resend is ingesteld.
    const branded = await sendAccountMail({
      kind: neverSignedIn ? "invite" : "reset",
      email,
      organizationId: access.organizationId,
      language: row.language === "en" ? "en" : "nl",
      fullName: String(row.full_name ?? ""),
      origin,
    });
    if (branded.error) throw new AccessError(branded.error, 400);
    if (branded.sent) return NextResponse.json({ ok: true, branded: true });

    const { error } = neverSignedIn
      ? await admin.auth.admin.inviteUserByEmail(email, { redirectTo })
      : await createLinkClient().auth.resetPasswordForEmail(email, { redirectTo });

    if (error && !/already|registered|exists/i.test(error.message)) {
      throw new AccessError(error.message, 400);
    }
    if (error) {
      // Uitnodigen kan niet meer (account bestaat al): stuur een wachtwoordlink.
      const { error: resetError } = await createLinkClient().auth.resetPasswordForEmail(email, {
        redirectTo,
      });
      if (resetError) throw new AccessError(resetError.message, 400);
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error, "Mail versturen is mislukt.");
  }
}

/** Toegang intrekken. Het account zelf blijft bestaan. */
export async function DELETE(_: Request, { params }: Params) {
  try {
    const { access, row } = await findRow(params);
    const { error } = await access.supabase
      .from("customer_portal_users")
      .delete()
      .eq("id", String(row.id))
      .eq("organization_id", access.organizationId);
    if (error) throw new AccessError(error.message, 500);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error, "Verwijderen is mislukt.");
  }
}
