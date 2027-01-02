"use client";

import { useEffect, useState, type FormEvent } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { NewsletterSubscribers } from "@/components/customer-environment/newsletter-subscribers";
import { useAccess } from "@/lib/access-client";
import styles from "@/components/customer-environment/customer-environment.module.css";

type Settings = {
  enabled: boolean;
  slug: string;
  displayName: string;
  companyName: string;
  maxVisiblePerSize: number;
  shippingFreeFrom: number;
  shippingCosts: number;
  backgroundFromShopify: boolean;
  orderNotificationEmail: string;
};

export default function CustomerEnvironmentSettingsPage() {
  const access = useAccess();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    void fetch("/api/portal-settings", { cache: "no-store" }).then(async (response) => {
      const body = await response.json().catch(() => null);
      setOrigin(window.location.origin);
      if (response.ok) setSettings(body as Settings);
      else setError(body?.error ?? "Laden is mislukt.");
    });
  }, []);

  const canEdit = Boolean(access?.isAdmin);

  function change(changes: Partial<Settings>) {
    setSettings((current) => (current ? { ...current, ...changes } : current));
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!settings) return;
    setSaving(true);
    setMessage("");
    setError("");
    const response = await fetch("/api/portal-settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    const body = await response.json().catch(() => null);
    setSaving(false);
    if (!response.ok) {
      setError(body?.error ?? "Opslaan is mislukt.");
      return;
    }
    setSettings(body as Settings);
    setMessage("Opgeslagen.");
  }

  return (
    <div>
      <PageHeader
        eyebrow="Instellingen"
        title="Klantomgeving"
        description="Wholesale-klanten loggen in op stitchfashionerp.com/portal en zien de collectie met hun eigen prijzen, de beschikbaarheid en hun geschiedenis."
      />

      <section className={styles.card}>
        {!settings ? (
          <p className={styles.muted}>{error || "Laden…"}</p>
        ) : (
          <form className={styles.wrap} onSubmit={save}>
            {!canEdit && (
              <div className={styles.warning}>Alleen een eigenaar of administrator kan dit aanpassen.</div>
            )}
            {message && <div className={styles.message}>{message}</div>}
            {error && <div className={styles.error}>{error}</div>}

            <label className={`${styles.check}`} style={{ display: "flex" }}>
              <input
                type="checkbox"
                checked={settings.enabled}
                disabled={!canEdit}
                onChange={(e) => change({ enabled: e.target.checked })}
              />
              Klantomgeving aan voor dit bedrijf
            </label>

            <label className={`${styles.check}`} style={{ display: "flex" }}>
              <input
                type="checkbox"
                checked={settings.backgroundFromShopify}
                disabled={!canEdit}
                onChange={(e) => change({ backgroundFromShopify: e.target.checked })}
              />
              Eerste foto van de Shopify-startpagina als achtergrond (inlogpagina en Start)
            </label>

            <div className={styles.form}>
              <label>
                E-mailadres voor nieuwe orders (leeg = e-mailadres uit Bedrijfsinstellingen)
                <input
                  type="email"
                  value={settings.orderNotificationEmail}
                  disabled={!canEdit}
                  placeholder="bijv. sales@jouwbedrijf.nl"
                  onChange={(e) => change({ orderNotificationEmail: e.target.value })}
                />
              </label>
              <label>
                Naam in de klantomgeving (leeg = naam uit Bedrijfsinstellingen)
                <input
                  placeholder={settings.companyName}
                  value={settings.displayName}
                  disabled={!canEdit}
                  onChange={(e) => change({ displayName: e.target.value })}
                />
              </label>
              <label>
                Webadres (bijvoorbeeld jouwmerk)
                <input
                  value={settings.slug}
                  disabled={!canEdit}
                  onChange={(e) => change({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })}
                />
              </label>
              <label>
                Maximaal getoond per maat
                <input
                  type="number"
                  min={1}
                  value={settings.maxVisiblePerSize}
                  disabled={!canEdit}
                  onChange={(e) => change({ maxVisiblePerSize: Number(e.target.value) })}
                />
              </label>
              <label>
                Gratis verzending vanaf (€, excl. btw)
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settings.shippingFreeFrom}
                  disabled={!canEdit}
                  onChange={(e) => change({ shippingFreeFrom: Number(e.target.value) })}
                />
              </label>
              <label>
                Verzendkosten daaronder (€)
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={settings.shippingCosts}
                  disabled={!canEdit}
                  onChange={(e) => change({ shippingCosts: Number(e.target.value) })}
                />
              </label>
            </div>

            {settings.slug && (
              <p className={styles.muted}>
                Inlogpagina voor je klanten: <strong>{origin}/portal/{settings.slug}</strong>
              </p>
            )}
            <p className={styles.muted}>
              Klanten nodig je uit bij Relaties → Klanten → een klant → tabblad Klantomgeving. De
              verzendkosten gelden vanaf de volgende fase, als klanten zelf kunnen bestellen.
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

      <NewsletterSubscribers />
    </div>
  );
}
