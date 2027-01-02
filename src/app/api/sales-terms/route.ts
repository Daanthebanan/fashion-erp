import { NextResponse } from "next/server";
import { AccessError, getAccess, requireAdmin } from "@/lib/auth/access";
import { loadSalesTerms } from "@/lib/legal/sales-terms-server";

export const dynamic = "force-dynamic";

function failure(error: unknown) {
  const status = error instanceof AccessError ? error.status : 500;
  return NextResponse.json(
    { error: error instanceof Error ? error.message : "De verkoopvoorwaarden konden niet worden geladen." },
    { status },
  );
}

/** De geldende voorwaarden van dit bedrijf, of met ?id= een eerdere versie. */
export async function GET(request: Request) {
  try {
    const access = await getAccess();
    const id = new URL(request.url).searchParams.get("id") ?? "";
    return NextResponse.json({ terms: await loadSalesTerms(access.supabase, access.organizationId, id) });
  } catch (error) {
    return failure(error);
  }
}

/** Een nieuwe versie opslaan. Ondertekende orders houden hun eigen versie. */
export async function POST(request: Request) {
  try {
    const access = await getAccess();
    requireAdmin(access);
    const input = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const title = String(input.title ?? "").trim();
    const body = String(input.body ?? "").replace(/\r\n?/g, "\n").trim();
    if (!title || title.length > 200) throw new AccessError("Vul een titel in (maximaal 200 tekens).", 400);
    if (!body) throw new AccessError("Vul de tekst van de voorwaarden in.", 400);
    if (body.length > 200_000) throw new AccessError("De tekst is te lang.", 400);

    const current = await loadSalesTerms(access.supabase, access.organizationId);
    if (current?.title !== title || current.body !== body) {
      const { error } = await access.supabase
        .from("sales_terms")
        .insert({ organization_id: access.organizationId, title, body });
      if (error) throw new AccessError(error.message, 500);
    }
    return NextResponse.json({ terms: await loadSalesTerms(access.supabase, access.organizationId) });
  } catch (error) {
    return failure(error);
  }
}
