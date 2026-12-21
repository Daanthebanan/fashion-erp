import { NextResponse } from "next/server";
import { AccessError, getAccess, requireAdmin } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;

function toAgency(row: Row) {
  return {
    id: String(row.id ?? ""),
    name: String(row.name ?? ""),
    contactPerson: String(row.contact_person ?? ""),
    email: String(row.email ?? ""),
    phone: String(row.phone ?? ""),
    active: Boolean(row.active),
  };
}

function errorResponse(error: unknown) {
  const status = error instanceof AccessError ? error.status : 500;
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Agentschappen bijwerken mislukt." },
    { status },
  );
}

export async function GET() {
  try {
    const access = await getAccess();
    const { data, error } = await access.supabase
      .from("sales_agencies")
      .select("*")
      .eq("organization_id", access.organizationId)
      .order("name");

    if (error) throw new AccessError(error.message, 500);
    return NextResponse.json((data ?? []).map((row) => toAgency(row as Row)));
  } catch (error) {
    return errorResponse(error);
  }
}

/** Agentschap aanmaken of wijzigen (met id). Alleen eigenaar/admin. */
export async function POST(request: Request) {
  try {
    const access = await getAccess();
    requireAdmin(access);
    const body = (await request.json()) as Row;
    const name = String(body.name ?? "").trim();

    if (!name) throw new AccessError("Vul een naam in voor het agentschap.", 400);

    const values = {
      organization_id: access.organizationId,
      name,
      contact_person: String(body.contactPerson ?? "").trim() || null,
      email: String(body.email ?? "").trim() || null,
      phone: String(body.phone ?? "").trim() || null,
      active: body.active !== false,
      updated_at: new Date().toISOString(),
    };

    const query = body.id
      ? access.supabase
          .from("sales_agencies")
          .update(values)
          .eq("organization_id", access.organizationId)
          .eq("id", String(body.id))
      : access.supabase.from("sales_agencies").insert(values);

    const { data, error } = await query.select("*").single();
    if (error) throw new AccessError(error.message, 400);

    return NextResponse.json(toAgency(data as Row));
  } catch (error) {
    return errorResponse(error);
  }
}
