"use client";

import { useState, type FormEvent } from "react";
import styles from "../../portal-app.module.css";

type Texts = {
  title: string;
  newPassword: string;
  repeatPassword: string;
  save: string;
  tooShort: string;
  mismatch: string;
  changed: string;
  failed: string;
  note: string;
};

/** Eigen wachtwoord wijzigen in de klantomgeving (zelfde route als in STiTch). */
export function PortalPasswordForm({ texts }: { texts: Texts }) {
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setDone(false);
    if (next.length < 8) return setError(texts.tooShort);
    if (next !== repeat) return setError(texts.mismatch);

    setSaving(true);
    const response = await fetch("/api/account/password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword: next }),
    }).catch(() => null);
    setSaving(false);

    const body = (await response?.json().catch(() => null)) as { ok?: boolean } | null;
    if (!response?.ok || !body?.ok) return setError(texts.failed);

    setNext("");
    setRepeat("");
    setDone(true);
  }

  return (
    <section className={styles.card}>
      <h2 className={styles.cardTitle}>{texts.title}</h2>
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 360 }}>
        {error && <div className={styles.loginError}>{error}</div>}
        {done && <div className={styles.notice}>{texts.changed}</div>}
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
          {texts.newPassword}
          <input
            className={styles.input}
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            required
          />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13 }}>
          {texts.repeatPassword}
          <input
            className={styles.input}
            type="password"
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            required
          />
        </label>
        <button className={styles.button} type="submit" disabled={saving} style={{ alignSelf: "flex-start" }}>
          {saving ? "…" : texts.save}
        </button>
        <p className={styles.muted}>{texts.note}</p>
      </form>
    </section>
  );
}
