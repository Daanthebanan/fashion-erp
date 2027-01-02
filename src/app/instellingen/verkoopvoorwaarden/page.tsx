"use client";

import { useEffect, useState, type FormEvent } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { useAccess } from "@/lib/access-client";
import type { SalesTerms } from "@/lib/legal/sales-terms";
import { fetchSalesTerms } from "@/lib/legal/sales-terms-client";
import styles from "@/components/customer-environment/customer-environment.module.css";

export default function SalesTermsSettingsPage() {
  const access = useAccess();
  const canEdit = Boolean(access?.isAdmin);
  const [loaded, setLoaded] = useState(false);
  const [savedAt, setSavedAt] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function show(terms: SalesTerms | null) {
    setTitle(terms?.title ?? "Algemene verkoopvoorwaarden");
    setBody(terms?.body ?? "");
    setSavedAt(terms?.createdAt ?? "");
    setLoaded(true);
  }

  useEffect(() => {
    fetchSalesTerms()
      .then(show)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Laden is mislukt."));
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage("");
    setError("");
    const response = await fetch("/api/sales-terms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, body }),
    }).catch(() => null);
    const result = (await response?.json().catch(() => null)) as
      | { terms?: SalesTerms; error?: string }
      | null;
    setSaving(false);
    if (!response?.ok || !result?.terms) {
      setError(result?.error ?? "Opslaan is mislukt.");
      return;
    }
    show(result.terms);
    setMessage("Opgeslagen. Deze tekst geldt vanaf nu voor nieuwe orders.");
  }

  return (
    <div>
      <PageHeader
        eyebrow="Instellingen"
        title="Verkoopvoorwaarden"
        description="Klanten gaan hiermee akkoord als ze een order plaatsen of ondertekenen. De tekst staat ook achter elke orderbevestiging."
      />
      <section className={styles.card}>
        {error && <div className={styles.error} role="alert">{error}</div>}
        {!loaded ? (
          !error && <p className={styles.muted}>Laden…</p>
        ) : (
          <form className={styles.wrap} onSubmit={save}>
            {!canEdit && (
              <div className={styles.warning}>Alleen een eigenaar of administrator kan dit aanpassen.</div>
            )}
            {canEdit && !savedAt && (
              <div className={styles.warning}>
                Er zijn nog geen voorwaarden. Klanten kunnen wel bestellen, maar gaan dan nergens mee akkoord.
              </div>
            )}
            {message && <div className={styles.message} role="status">{message}</div>}
            <div className={styles.form} style={{ gridTemplateColumns: "1fr" }}>
              <label>
                Titel
                <input
                  value={title}
                  maxLength={200}
                  required
                  disabled={!canEdit}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              <label>
                Tekst
                <textarea
                  value={body}
                  rows={24}
                  required
                  disabled={!canEdit}
                  onChange={(event) => setBody(event.target.value)}
                  style={{
                    border: "1px solid var(--border)",
                    borderRadius: 4,
                    background: "var(--surface)",
                    padding: "10px 12px",
                    color: "var(--text-primary)",
                    font: "inherit",
                    fontSize: 14,
                    lineHeight: 1.55,
                    resize: "vertical",
                  }}
                />
              </label>
            </div>
            <p className={styles.muted}>
              Je bent zelf verantwoordelijk voor deze tekst. STiTch controleert de inhoud niet.
            </p>
            <p className={styles.muted}>
              Zet een lege regel tussen alinea&apos;s. Een regel die begint met bijvoorbeeld “Artikel 1” wordt een kopje.
            </p>
            <p className={styles.muted}>
              Orders die al zijn ondertekend, houden de tekst waar de klant toen mee akkoord ging.
              {savedAt && ` Laatst gewijzigd op ${new Intl.DateTimeFormat("nl-NL", { dateStyle: "long" }).format(new Date(savedAt))}.`}
            </p>
            {canEdit && (
              <div>
                <button className={styles.button} type="submit" disabled={saving}>
                  {saving ? "Bezig…" : "Opslaan"}
                </button>
              </div>
            )}
          </form>
        )}
      </section>
    </div>
  );
}
