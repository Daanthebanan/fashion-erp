import { NextResponse } from "next/server";
import { AccessError, getAccess, requireAdmin } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

function errorResponse(error: unknown) {
  const status = error instanceof AccessError ? error.status : 500;
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Gebruikers ophalen mislukt." },
    { status },
  );
}

/** Gebruikers van de organisatie, met naam en agentschap. Een agent ziet alleen collega's van het eigen agentschap. */
export async function GET() {
  try {
    const access = await getAccess();
    const { data, error } = await access.supabase.rpc("member_directory", {
      p_organization_id: access.organizationId,
    });

    if (error) throw new AccessError(error.message, 500);

    return NextResponse.json(
      ((data ?? []) as Record<string, unknown>[]).map((row) => ({
        userId: String(row.user_id ?? ""),
        email: String(row.email ?? ""),
        fullName: String(row.full_name ?? ""),
        role: String(row.role ?? ""),
        active: Boolean(row.active),
        agencyId: row.agency_id ? String(row.agency_id) : null,
        agencyName: String(row.agency_name ?? ""),
      })),
    );
  } catch (error) {
    return errorResponse(error);
  }
}

/** Een bestaand account koppelen of wijzigen (rol, naam, agentschap). Alleen eigenaar/admin. */
export async function POST(request: Request) {
  try {
    const access = await getAccess();
    requireAdmin(access);
    const body = (await request.json()) as Record<string, unknown>;

    const { data, error } = await access.supabase.rpc("upsert_member_by_email", {
      p_organization_id: access.organizationId,
      p_email: String(body.email ?? ""),
      p_role: String(body.role ?? "read_only"),
      p_full_name: String(body.fullName ?? ""),
      p_agency_id: body.agencyId ? String(body.agencyId) : null,
    });

    if (error) throw new AccessError(error.message, 400);

    return NextResponse.json({ userId: data });
  } catch (error) {
    return errorResponse(error);
  }
}

/** Een gebruiker deactiveren (niet verwijderen). Alleen eigenaar/admin. */
export async function DELETE(request: Request) {
  try {
    const access = await getAccess();
    requireAdmin(access);
    const body = (await request.json()) as Record<string, unknown>;
    const userId = String(body.userId ?? "");

    if (!userId || userId === access.userId) {
      throw new AccessError("Je kunt je eigen account niet uitschakelen.", 400);
    }

    const { error } = await access.supabase
      .from("organization_members")
      .update({ active: false })
      .eq("organization_id", access.organizationId)
      .eq("user_id", userId);

    if (error) throw new AccessError(error.message, 400);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
