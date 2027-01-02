import { NextResponse } from "next/server";
import { AccessError, getAccess } from "@/lib/auth/access";
import { getCurrentOrganization } from "@/lib/auth/current-context";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const access = await getAccess();
    const organization = await getCurrentOrganization();
    let agencyName = "";

    if (access.agencyId) {
      const { data } = await access.supabase
        .from("sales_agencies")
        .select("name")
        .eq("id", access.agencyId)
        .maybeSingle();
      agencyName = String(data?.name ?? "");
    }

    return NextResponse.json({
      user: {
        id: access.userId,
        email: access.email,
        fullName: access.fullName,
      },
      organization,
      access: {
        role: access.role,
        isAgent: access.isAgent,
        isAdmin: access.isAdmin,
        agencyId: access.agencyId,
        agencyName,
        rights: access.rights,
      },
    });
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Onbekende fout." },
      { status },
    );
  }
}
