"use client";

import { useState, type FormEvent } from "react";
import { PageHeader } from "@/components/ui/page-header";
import styles from "./change-password.module.css";

/** Eigen wachtwoord wijzigen; de controle van het huidige wachtwoord gebeurt op de server. */
export function ChangePasswordForm({ email }: { email: string }) {
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<null | { otherDevicesSignedOut: boolean }>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setDone(null);

    if (next.length < 8) {
      setError("Kies een nieuw wachtwoord van minimaal 8 tekens.");
      return;
    }
    if (next !== repeat) {
      setError("De nieuwe wachtwoorden zijn niet gelijk.");
      return;
    }

    setSaving(true);
    const response = await fetch("/api/account/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword: next }),
    }).catch(() => null);
    setSaving(false);

    const body = (await response?.json().catch(() => null)) as
      | { ok?: boolean; error?: string; otherDevicesSignedOut?: boolean }
      | null;

    if (!response?.ok || !body?.ok) {
      setError(body?.error ?? "Wachtwoord wijzigen is niet gelukt. Probeer het opnieuw.");
      return;
    }

    setNext("");
    setRepeat("");
    setDone({ otherDevicesSignedOut: Boolean(body.otherDevicesSignedOut) });
  }

  return (
    <div>
      <PageHeader
        eyebrow="Account"
        title="Wachtwoord wijzigen"
        description="Kies een nieuw wachtwoord voor je eigen account."
      />

      <section className={styles.card}>
        <p className={styles.for}>
          Voor <strong>{email}</strong>
        </p>

        <form className={styles.form} onSubmit={submit}>
          {error && (
            <div className={styles.error} role="alert">
              {error}
            </div>
          )}
          {done && (
            <div className={styles.success} role="status">
              Je wachtwoord is gewijzigd.{" "}
              {done.otherDevicesSignedOut
                ? "Op je andere apparaten ben je afgemeld; daar log je opnieuw in met het nieuwe wachtwoord."
                : "Afmelden op je andere apparaten is niet gelukt; log daar zelf uit als je dat wilt."}
            </div>
          )}

          <label>
            Nieuw wachtwoord (minimaal 8 tekens)
            <input
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              required
            />
          </label>
          <label>
            Herhaal nieuw wachtwoord
            <input
              type="password"
              autoComplete="new-password"
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
              required
            />
          </label>
          <button className={styles.button} type="submit" disabled={saving}>
            {saving ? "Opslaan…" : "Wachtwoord wijzigen"}
          </button>
        </form>

        <p className={styles.note}>
          Op dit apparaat blijf je ingelogd. Op je andere apparaten word je afgemeld: een scherm
          dat daar nog openstaat, kan nog tot ongeveer een uur blijven werken, daarna moet je
          daar opnieuw inloggen met het nieuwe wachtwoord.
        </p>
      </section>
    </div>
  );
}
