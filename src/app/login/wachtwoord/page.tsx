"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import styles from "../login.module.css";

type LinkState =
  | { status: "checking" }
  | { status: "invalid"; reason: "missing" | "expired" }
  | { status: "ready"; userId: string; email: string; replacedEmail: string }
  | { status: "done" };

type EmailOtpType = "invite" | "recovery" | "signup" | "magiclink" | "email_change" | "email";

/**
 * Hier komt iemand terecht via een uitnodigingsmail of een mail "wachtwoord
 * vergeten". De sessie komt ALLEEN uit die link:
 * - tokens na de # (access_token en refresh_token), of
 * - ?token_hash=...&type=... in het adres.
 * Een sessie die al in deze browser stond (bijvoorbeeld van een medewerker)
 * wordt nooit gebruikt om een wachtwoord te wijzigen. Zonder geldige link kan
 * hier niets worden opgeslagen.
 */
export default function SetPasswordPage() {
  const router = useRouter();
  const [link, setLink] = useState<LinkState>({ status: "checking" });
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);

    // Tokens direct uit de adresbalk halen (vóór de Supabase-client start),
    // zodat ze niet in de geschiedenis blijven staan en de client ze niet zelf
    // probeert te verwerken.
    window.history.replaceState(null, "", window.location.pathname);
    const supabase = createClient();

    async function readLink(): Promise<LinkState> {
      if (hash.get("error") || hash.get("error_code") || query.get("error")) {
        return { status: "invalid", reason: "expired" };
      }

      // Wie stond er al ingelogd in deze browser? Alleen om te melden.
      const {
        data: { session: previous },
      } = await supabase.auth.getSession();
      const previousEmail = previous?.user?.email ?? "";

      const accessToken = hash.get("access_token");
      const refreshToken = hash.get("refresh_token");
      const tokenHash = query.get("token_hash");
      const type = (query.get("type") ?? hash.get("type") ?? "") as EmailOtpType;

      let user: { id: string; email?: string } | null = null;

      if (accessToken && refreshToken) {
        const { data, error: sessionError } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (sessionError || !data.user) return { status: "invalid", reason: "expired" };
        user = data.user;
      } else if (tokenHash && type) {
        const { data, error: otpError } = await supabase.auth.verifyOtp({
          token_hash: tokenHash,
          type,
        });
        if (otpError || !data.user) return { status: "invalid", reason: "expired" };
        user = data.user;
      } else {
        return { status: "invalid", reason: "missing" };
      }

      const email = user.email ?? "";
      return {
        status: "ready",
        userId: user.id,
        email,
        replacedEmail:
          previousEmail && previousEmail.toLowerCase() !== email.toLowerCase() ? previousEmail : "",
      };
    }

    void readLink().then(setLink);
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (link.status !== "ready") return;
    setError("");

    if (password.length < 8) {
      setError("Kies een wachtwoord van minimaal 8 tekens.");
      return;
    }
    if (password !== repeat) {
      setError("De wachtwoorden zijn niet gelijk.");
      return;
    }

    setSaving(true);
    const supabase = createClient();

    // Extra controle: alleen opslaan als de ingelogde gebruiker nog precies
    // de persoon uit de link is.
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user || user.id !== link.userId) {
      setSaving(false);
      setError("De link hoort niet meer bij deze sessie. Open de link uit de mail opnieuw.");
      return;
    }

    const { error: updateError } = await supabase.auth.updateUser({ password });
    setSaving(false);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    setLink({ status: "done" });
    router.replace("/");
  }

  return (
    <main className={styles.page}>
      <section className={styles.brand}>
        <img src="/stitch-logo.png" alt="STiTch Fashion ERP" />
        <h1>STiTch</h1>
        <p>Fashion ERP</p>
      </section>

      <section className={styles.card}>
        <h2>Wachtwoord instellen</h2>

        {error && <div className={styles.error}>{error}</div>}

        {link.status === "checking" && <p>Even geduld…</p>}

        {link.status === "invalid" && (
          <div className={styles.error}>
            {link.reason === "expired"
              ? "Deze link is verlopen of al gebruikt. Vraag een nieuwe uitnodiging aan, of gebruik “Wachtwoord vergeten”."
              : "Open deze pagina via de link in je uitnodigingsmail of in de mail “Wachtwoord vergeten”."}
          </div>
        )}

        {link.status === "done" && <p>Je wachtwoord is opgeslagen. Je wordt doorgestuurd…</p>}

        {link.status === "ready" && (
          <>
            <p>
              Kies een wachtwoord voor <strong>{link.email}</strong>.
            </p>
            {link.replacedEmail && (
              <div className={styles.error}>
                Je was in deze browser ingelogd als {link.replacedEmail}. Die sessie is afgesloten;
                je stelt nu het wachtwoord in voor {link.email}.
              </div>
            )}
            <form onSubmit={submit}>
              <label>
                <span>Nieuw wachtwoord</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </label>
              <label>
                <span>Herhaal wachtwoord</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={repeat}
                  onChange={(event) => setRepeat(event.target.value)}
                  required
                />
              </label>
              <button type="submit" disabled={saving}>
                {saving ? "Opslaan…" : "Wachtwoord opslaan"}
              </button>
            </form>
          </>
        )}
      </section>
    </main>
  );
}
