import { redirect } from "next/navigation";

/** stitchfashionerp.com/portal/ophea: de inlogpagina met naam en logo van dat bedrijf. */
export default async function CompanyLoginPage({
  params,
}: {
  params: Promise<{ bedrijf: string }>;
}) {
  const { bedrijf } = await params;
  const slug = bedrijf.toLowerCase();
  redirect(
    /^[a-z0-9][a-z0-9-]{1,39}$/.test(slug)
      ? `/portal/inloggen?bedrijf=${encodeURIComponent(slug)}`
      : "/portal/inloggen",
  );
}
