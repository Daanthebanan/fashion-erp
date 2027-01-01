"use client";

import Link from "next/link";
import { useState } from "react";
import styles from "../../portal-app.module.css";

/** Aan- en afmelden voor mails over nieuwe collecties, acties en nieuws. */
export function MarketingToggle({
  initial,
  texts,
}: {
  initial: boolean;
  texts: { title: string; on: string; off: string; subscribe: string; unsubscribe: string; terms: string; failed: string };
}) {
  const [optIn, setOptIn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function change(next: boolean) {
    setBusy(true);
    setFailed(false);
    const response = await fetch("/api/portal/marketing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ optIn: next }),
    }).catch(() => null);
    setBusy(false);
    if (response?.ok) setOptIn(next);
    else setFailed(true);
  }

  return (
    <section className={styles.card}>
      <h2 className={styles.cardTitle}>{texts.title}</h2>
      <p style={{ margin: "0 0 12px" }}>{optIn ? texts.on : texts.off}</p>
      <button
        className={optIn ? styles.buttonSecondary : styles.button}
        type="button"
        disabled={busy}
        onClick={() => void change(!optIn)}
      >
        {optIn ? texts.unsubscribe : texts.subscribe}
      </button>
      {failed && (
        <p className={styles.muted} role="alert" style={{ marginTop: 8 }}>
          {texts.failed}
        </p>
      )}
      <p className={styles.muted} style={{ marginTop: 16 }}>
        <Link className={styles.tableLink} href="/portal/voorwaarden">
          {texts.terms}
        </Link>
      </p>
    </section>
  );
}
