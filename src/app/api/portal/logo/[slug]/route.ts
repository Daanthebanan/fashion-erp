import { getAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Het logo van een bedrijf voor de klantomgeving en de mails (donkere
 * achtergrond): eerst het aparte klantomgevingslogo, anders het gewone
 * bedrijfslogo. Openbaar: het logo staat ook op de openbare inlogpagina.
 * Mailprogramma's tonen geen ingebedde (data:) afbeeldingen, daarom dit adres.
 */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(slug)) return new Response(null, { status: 404 });

  const admin = getAdminClient();
  const { data: portal } = await admin
    .from("portal_settings")
    .select("organization_id")
    .eq("slug", slug)
    .eq("enabled", true)
    .maybeSingle();
  if (!portal?.organization_id) return new Response(null, { status: 404 });
  const { data: settings } = await admin
    .from("company_settings")
    .select("settings")
    .eq("organization_id", portal.organization_id)
    .maybeSingle();
  const company = (((settings?.settings ?? {}) as Record<string, unknown>).company ?? {}) as Record<string, unknown>;
  const logo = String(company.portalLogoDataUrl || company.logoDataUrl || "");

  const match = /^data:(image\/(?:png|jpeg|jpg|gif|webp|svg\+xml));base64,(.+)$/.exec(logo);
  if (!match) return new Response(null, { status: 404 });

  const type = match[1] === "image/svg+xml" ? "image/svg+xml" : match[1];
  return new Response(Buffer.from(match[2], "base64"), {
    headers: {
      "Content-Type": type,
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      ...(type === "image/svg+xml" ? { "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } : {}),
    },
  });
}
