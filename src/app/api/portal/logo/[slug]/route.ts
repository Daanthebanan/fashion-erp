import { createClient as createSupabase } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

/**
 * Het logo van een bedrijf als afbeelding, voor mails en de inlogpagina.
 * Openbaar: het logo staat ook op de openbare inlogpagina van dat bedrijf.
 * Mailprogramma's tonen geen ingebedde (data:) afbeeldingen, daarom dit adres.
 */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(slug)) return new Response(null, { status: 404 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return new Response(null, { status: 404 });

  const supabase = createSupabase(url, key, { auth: { persistSession: false } });
  const { data } = await supabase.rpc("portal_branding", { p_slug: slug });
  const logo = String((data as { logo?: string } | null)?.logo ?? "");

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
