import type { SupabaseClient } from "@supabase/supabase-js";
import { decodeDecisionColor } from "@/lib/purchase-demand/decision-key";

const excludedSalesOrderStatuses = new Set(["Concept", "Geannuleerd"]);

export function buildProductionNote(color: string, size?: string) {
  return size
    ? `Niet in productie: ${color} maat ${size} wordt niet geproduceerd. Pas deze orderregel aan.`
    : `Niet in productie: ${color} wordt niet meer geproduceerd. Pas deze orderregel aan.`;
}

/**
 * Houdt de melding (profile.productionNote) op de orderregels van één
 * artikel gelijk aan de huidige productiebeslissingen: per kleur of per
 * kleur + maat. Alle regels van het artikel worden opnieuw beoordeeld, zodat
 * een beslissing per kleur en een per maat elkaar niet overschrijven.
 */
export async function syncSalesOrderProductionNotes(
  supabase: SupabaseClient,
  organizationId: string,
  productId: string,
  // Kleur en beslissing worden niet meer gebruikt: alles wordt herberekend.
  _color?: string,
  _decision?: "PRODUCE" | "DO_NOT_PRODUCE",
) {
  const { data: decisions, error: decisionsError } = await supabase
    .from("purchase_planning_product_decisions")
    .select("color, decision")
    .eq("organization_id", organizationId)
    .eq("product_id", productId);
  if (decisionsError) throw decisionsError;

  const offColors = new Set<string>();
  const offSizes = new Set<string>();
  for (const row of (decisions ?? []) as Array<{ color: string | null; decision: string }>) {
    if (row.decision !== "DO_NOT_PRODUCE") continue;
    const { color, size } = decodeDecisionColor(String(row.color ?? ""));
    if (size) offSizes.add(`${color}||${size}`);
    else offColors.add(color);
  }

  const { data: variants, error: variantsError } = await supabase
    .from("product_variants")
    .select("id, color, size")
    .eq("organization_id", organizationId)
    .eq("product_id", productId);
  if (variantsError) throw variantsError;

  const noteByVariant = new Map<string, string>();
  for (const variant of (variants ?? []) as Array<{ id: string; color: string | null; size: string | null }>) {
    const color = String(variant.color ?? "");
    const size = String(variant.size ?? "");
    const note = offColors.has(color)
      ? buildProductionNote(color)
      : offSizes.has(`${color}||${size}`)
        ? buildProductionNote(color, size)
        : "";
    noteByVariant.set(variant.id, note);
  }

  if (noteByVariant.size === 0) return;

  const { data: rawLines, error: linesError } = await supabase
    .from("sales_order_lines")
    .select("id, variant_id, profile, sales_orders(status)")
    .eq("organization_id", organizationId)
    .in("variant_id", [...noteByVariant.keys()]);
  if (linesError) throw linesError;

  const lines = (rawLines ?? []) as Array<{
    id: string;
    variant_id: string;
    profile: unknown;
    sales_orders: { status?: string } | { status?: string }[] | null;
  }>;

  for (const line of lines) {
    const orderStatus = Array.isArray(line.sales_orders)
      ? line.sales_orders[0]?.status
      : line.sales_orders?.status;
    if (excludedSalesOrderStatuses.has(String(orderStatus ?? ""))) continue;

    const profile =
      line.profile && typeof line.profile === "object"
        ? (line.profile as Record<string, unknown>)
        : {};
    const note = noteByVariant.get(line.variant_id) ?? "";
    if ((profile.productionNote ?? "") === note) continue;

    const { error: updateError } = await supabase
      .from("sales_order_lines")
      .update({ profile: { ...profile, productionNote: note } })
      .eq("id", line.id);
    if (updateError) throw updateError;
  }
}
