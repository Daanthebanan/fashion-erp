import { NextResponse } from "next/server";
import {
  getCurrentOrganization,
  requireUser,
} from "@/lib/auth/current-context";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;

function rec(value: unknown): Row {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Row)
    : {};
}

function same(value: unknown, name: string) {
  return (
    String(value ?? "").trim().toLowerCase() ===
    name.trim().toLowerCase()
  );
}

/**
 * Categorieën staan als tekst op artikelen (kolom en profiel). Bij het
 * hernoemen van een categorie in Stamgegevens voeren we de nieuwe naam
 * door, zodat artikelen (en Shopify) de juiste categorie houden.
 */
export async function POST(request: Request) {
  try {
    await requireUser();
    const organization = await getCurrentOrganization();
    const supabase = await createClient();
    const body = rec(await request.json());
    const from = String(body.from ?? "").trim();
    const to = String(body.to ?? "").trim();

    if (!from || !to) {
      return NextResponse.json(
        { error: "Oude en nieuwe categorienaam zijn verplicht." },
        { status: 400 },
      );
    }

    if (from === to) {
      return NextResponse.json({ products: 0 });
    }

    const { data: products, error } = await supabase
      .from("products")
      .select("id, category, profile")
      .eq("organization_id", organization.id);

    if (error) throw new Error(error.message);

    let count = 0;

    for (const product of products ?? []) {
      const profile = rec(product.profile);

      if (!same(product.category, from) && !same(profile.category, from)) {
        continue;
      }

      const { error: updateError } = await supabase
        .from("products")
        .update({
          category: to,
          profile: { ...profile, category: to },
        })
        .eq("id", product.id);

      if (updateError) throw new Error(updateError.message);
      count += 1;
    }

    return NextResponse.json({ products: count });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Categorie hernoemen mislukt.",
      },
      { status: 500 },
    );
  }
}
