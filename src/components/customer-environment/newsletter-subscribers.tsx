"use client";

import { useEffect, useState } from "react";
import styles from "./customer-environment.module.css";

type Subscriber = {
  email: string;
  fullName: string;
  language: string;
  customerNumber: string;
  companyName: string;
  city: string;
  subscribedAt: string;
};

function formatDate(value: string) {
  return value
    ? new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value))
    : "—";
}

/** Winkeliers die zich in de klantomgeving hebben aangemeld voor de nieuwsbrief. */
export function NewsletterSubscribers() {
  const [subscribers, setSubscribers] = useState<Subscriber[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/portal-settings/newsletter")
      .then((response) => response.json())
      .then((body: { subscribers?: Subscriber[]; error?: string }) => {
        if (!active) return;
        if (body.error) setError(body.error);
        setSubscribers(body.subscribers ?? []);
      })
      .catch(() => active && setError("Laden is niet gelukt."));
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className={styles.card} style={{ marginTop: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: "0 0 4px", fontSize: 17 }}>Nieuwsbrief: aangemelde winkeliers</h2>
          <p className={styles.muted} style={{ margin: 0 }}>
            Winkeliers die in de klantomgeving hebben aangegeven mails te willen over nieuwe collecties en acties.
            Consumenten staan in Shopify bij Klanten.
          </p>
        </div>
        <a className={styles.button} href="/api/portal-settings/newsletter?format=csv" download>
          Download lijst (CSV)
        </a>
      </div>

      {error && <div className={styles.error} style={{ marginTop: 12 }}>{error}</div>}
      {!subscribers ? (
        <p className={styles.muted} style={{ marginTop: 12 }}>Laden…</p>
      ) : subscribers.length === 0 ? (
        <p className={styles.muted} style={{ marginTop: 12 }}>Nog niemand aangemeld.</p>
      ) : (
        <div style={{ overflowX: "auto", marginTop: 14 }}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Naam</th>
                <th>E-mailadres</th>
                <th>Winkel</th>
                <th>Taal</th>
                <th>Aangemeld op</th>
              </tr>
            </thead>
            <tbody>
              {subscribers.map((subscriber) => (
                <tr key={subscriber.email}>
                  <td>{subscriber.fullName || "—"}</td>
                  <td>{subscriber.email}</td>
                  <td>
                    {subscriber.companyName || "—"}
                    {subscriber.customerNumber ? ` (${subscriber.customerNumber})` : ""}
                  </td>
                  <td>{subscriber.language.toUpperCase()}</td>
                  <td>{formatDate(subscriber.subscribedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
