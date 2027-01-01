import { NextResponse } from "next/server";
import { AccessError, getAccess, requireInternal } from "@/lib/auth/access";
import { loadPricingData } from "@/lib/pricing/server";

export const dynamic = "force-dynamic";

/** Alle prijslijsten, prijsafspraken, toekomstprijzen en promoties. */
export async function GET() {
  try {
    const access = await getAccess();
    requireInternal(access);
    const data = await loadPricingData(access.supabase, access.organizationId);
    return NextResponse.json(data);
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Prijzen laden is mislukt." },
      { status },
    );
  }
}
