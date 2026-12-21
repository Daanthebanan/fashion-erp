"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import styles from "../login.module.css";

/**
 * Hier komt iemand terecht via de uitnodigingsmail. Supabase zet de sessie
 * uit de link; daarna stelt de persoon een eigen wachtwoord in.
 */
export default function SetPasswordPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    // De browserclient leest het token uit de link automatisch in.
    void supabase.auth.getSession().then(({ data }) => {
      setHasSession(Boolean(data.session));
      setReady(true);
    });
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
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
    const { error: updateError } = await createClient().auth.updateUser({ password });
    setSaving(false);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    router.replace("/");
  }

  return (
    <main className={styles.page}>
      <section className={styles.brand}>
        <img src="/stitch-logo.png" alt="STITCH Fashion ERP" />
        <h1>STITCH</h1>
        <p>Fashion ERP</p>
      </section>

      <section className={styles.card}>
        <h2>Wachtwoord instellen</h2>
        <p>Kies een wachtwoord om voortaan in te loggen bij Stitch.</p>

        {error && <div className={styles.error}>{error}</div>}

        {!ready ? (
          <p>Even geduld…</p>
        ) : !hasSession ? (
          <div className={styles.error}>
            Deze link is verlopen of al gebruikt. Vraag een nieuwe uitnodiging aan.
          </div>
        ) : (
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
        )}
      </section>
    </main>
  );
}
