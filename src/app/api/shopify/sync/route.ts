import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { runInventorySync, runProductSync } from "@/lib/shopify/sync";

export const maxDuration = 300;

async function adminContext() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "Je sessie is verlopen." }, { status: 401 }) };

  const { data: preference } = await supabase
    .from("user_preferences")
    .select("active_organization_id")
    .maybeSingle();

  const { data: memberships } = await supabase
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user.id)
    .eq("active", true);

  const membership =
    memberships?.find((item) => item.organization_id === preference?.active_organization_id) ??
    memberships?.[0];

  if (!membership) {
    return { error: NextResponse.json({ error: "Geen organisatie gevonden." }, { status: 403 }) };
  }
  if (!["owner", "admin"].includes(String(membership.role))) {
    return {
      error: NextResponse.json(
        { error: "Alleen een eigenaar of administrator mag met Shopify synchroniseren." },
        { status: 403 },
      ),
    };
  }

  return { supabase, user, organizationId: membership.organization_id as string };
}

export async function POST(request: Request) {
  const context = await adminContext();
  if ("error" in context) return context.error;

  const body = (await request.json().catch(() => ({}))) as { kind?: string; dryRun?: boolean };
  const kind = body.kind === "inventory" ? "inventory" : body.kind === "products" ? "products" : null;
  if (!kind) {
    return NextResponse.json({ error: "Kies artikelen of voorraad." }, { status: 400 });
  }
  // Standaard een proefrun; alleen expliciet dryRun: false schrijft naar Shopify.
  const dryRun = body.dryRun !== false;

  try {
    const run = kind === "products" ? runProductSync : runInventorySync;
    const result = await run(context.supabase, context.organizationId, context.user.id, { dryRun });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Synchroniseren mislukt." },
      { status: 500 },
    );
  }
}
