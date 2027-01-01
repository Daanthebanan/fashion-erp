import { NextResponse } from "next/server";
import { AccessError, getAccess, requireInternal } from "@/lib/auth/access";

export const dynamic = "force-dynamic";

/** Actieve magazijnen van dit bedrijf, bijv. voor het kiezen waar beginvoorraad komt. */
export async function GET() {
  try {
    const access = await getAccess();
    requireInternal(access);
    const { data, error } = await access.supabase
      .from("stock_locations")
      .select("id, code, name")
      .eq("organization_id", access.organizationId)
      .eq("active", true)
      .order("name", { ascending: true });
    if (error) throw new AccessError(error.message, 500);
    return NextResponse.json(data ?? []);
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json({ error: error instanceof Error ? error.message : "Magazijnen laden mislukt." }, { status });
  }
}
