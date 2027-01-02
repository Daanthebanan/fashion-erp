import { NextResponse } from "next/server";
import { AccessError, getAccess, requireAdmin, requireInternal } from "@/lib/auth/access";
import { loadSalesTerms } from "@/lib/legal/sales-terms-server";

export const dynamic = "force-dynamic";

function toSettings(row: Record<string, unknown> | null, companyName: string) {
  return {
    enabled: Boolean(row?.enabled),
    slug: String(row?.slug ?? ""),
    // Leeg = de naam uit de Bedrijfsinstellingen (companyName).
    displayName: String(row?.display_name ?? ""),
    companyName,
    maxVisiblePerSize: Number(row?.max_visible_per_size ?? 10),
    shippingFreeFrom: Number(row?.shipping_free_from ?? 200),
    shippingCosts: Number(row?.shipping_costs ?? 7.95),
    backgroundFromShopify: row?.background_from_shopify === true,
    // Leeg = melding naar het e-mailadres uit de Bedrijfsinstellingen.
    orderNotificationEmail: String(row?.order_notification_email ?? ""),
  };
}

/** De naam zoals in de Bedrijfsinstellingen (handelsnaam, anders bedrijfsnaam). */
async function organizationName(access: Awaited<ReturnType<typeof getAccess>>) {
  const [{ data: settings }, { data: organization }] = await Promise.all([
    access.supabase
      .from("company_settings")
      .select("settings")
      .eq("organization_id", access.organizationId)
      .maybeSingle(),
    access.supabase.from("organizations").select("name").eq("id", access.organizationId).maybeSingle(),
  ]);
  const company = ((settings?.settings as Record<string, unknown> | null)?.company ?? {}) as Record<
    string,
    unknown
  >;
  return String(company.tradeName || company.name || organization?.name || "");
}

/** Instellingen van de klantomgeving van dit bedrijf. */
export async function GET() {
  try {
    const access = await getAccess();
    requireInternal(access);
    const { data, error } = await access.supabase
      .from("portal_settings")
      .select("*")
      .eq("organization_id", access.organizationId)
      .maybeSingle();
    if (error) throw new AccessError(error.message, 500);
    return NextResponse.json(toSettings(data, await organizationName(access)));
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Laden is mislukt." },
      { status },
    );
  }
}

export async function PUT(request: Request) {
  try {
    const access = await getAccess();
    requireAdmin(access);
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const slug = String(body.slug ?? "").trim().toLowerCase();
    if (slug && !/^[a-z0-9][a-z0-9-]{1,39}$/.test(slug)) {
      throw new AccessError(
        "Het webadres mag alleen kleine letters, cijfers en streepjes bevatten (2 tot 40 tekens).",
        400,
      );
    }
    const reserved = ["collectie", "artikel", "geschiedenis", "account", "winkelmand", "openstaand", "levervoorwaarden", "taal", "uitloggen", "order", "inloggen"];
    if (reserved.includes(slug)) throw new AccessError("Dit webadres is gereserveerd.", 400);

    const enabled = body.enabled === true;
    if (enabled && !slug) throw new AccessError("Kies eerst een webadres.", 400);
    if (enabled && !(await loadSalesTerms(access.supabase, access.organizationId))) {
      throw new AccessError("Vul eerst de verkoopvoorwaarden in bij Instellingen → Verkoopvoorwaarden.", 400);
    }

    const maxVisible = Math.round(Number(body.maxVisiblePerSize));
    const freeFrom = Number(body.shippingFreeFrom);
    const costs = Number(body.shippingCosts);

    const notifyEmail = String(body.orderNotificationEmail ?? "").trim();
    if (notifyEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail)) {
      throw new AccessError("Vul een geldig e-mailadres in voor de ordermeldingen.", 400);
    }

    const { data, error } = await access.supabase
      .from("portal_settings")
      .upsert(
        {
          organization_id: access.organizationId,
          order_notification_email: notifyEmail,
          enabled,
          slug: slug || null,
          display_name: String(body.displayName ?? "").trim(),
          max_visible_per_size: Number.isFinite(maxVisible) && maxVisible > 0 ? maxVisible : 10,
          shipping_free_from: Number.isFinite(freeFrom) && freeFrom >= 0 ? freeFrom : 200,
          shipping_costs: Number.isFinite(costs) && costs >= 0 ? costs : 7.95,
          background_from_shopify: body.backgroundFromShopify === true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "organization_id" },
      )
      .select("*")
      .single();

    if (error) {
      const message = /duplicate|unique/i.test(error.message)
        ? "Dit webadres is al in gebruik bij een ander bedrijf."
        : error.message;
      throw new AccessError(message, 400);
    }
    return NextResponse.json(toSettings(data, await organizationName(access)));
  } catch (error) {
    const status = error instanceof AccessError ? error.status : 500;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Opslaan is mislukt." },
      { status },
    );
  }
}
