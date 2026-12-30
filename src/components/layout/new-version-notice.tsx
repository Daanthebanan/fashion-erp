"use client";

import { useEffect, useState } from "react";
import { APP_VERSION } from "@/lib/app-version";
import styles from "./new-version-notice.module.css";

const CHECK_EVERY = 5 * 60 * 1000;
/** Bij wisselen van tabblad niet elke keer opnieuw vragen. */
const MIN_BETWEEN = 30 * 1000;

async function fetchVersion() {
  try {
    const response = await fetch("/api/version", { cache: "no-store" });
    if (!response.ok) return "";
    const body = (await response.json()) as { version?: unknown };
    return typeof body.version === "string" ? body.version : "";
  } catch {
    // Even geen verbinding: de volgende controle probeert het opnieuw.
    return "";
  }
}

/** Een open tabblad blijft na een update op de oude versie draaien. */
export function NewVersionNotice() {
  const [available, setAvailable] = useState("");
  const [dismissed, setDismissed] = useState("");

  useEffect(() => {
    if (!APP_VERSION) return;
    let lastCheck = Date.now();

    async function check() {
      if (
        document.visibilityState !== "visible" ||
        Date.now() - lastCheck < MIN_BETWEEN
      ) {
        return;
      }
      lastCheck = Date.now();
      const version = await fetchVersion();
      if (version) setAvailable(version === APP_VERSION ? "" : version);
    }

    const run = () => void check();
    const timer = window.setInterval(run, CHECK_EVERY);
    document.addEventListener("visibilitychange", run);
    window.addEventListener("focus", run);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("focus", run);
    };
  }, []);

  if (!available || available === dismissed) return null;

  return (
    <div className={styles.notice} role="status">
      <div>
        <strong>Er is een nieuwe versie van STiTch</strong>
        <p>Sla je werk eerst op en ververs daarna de pagina.</p>
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          className="button button-primary"
          onClick={() => window.location.reload()}
        >
          Nu verversen
        </button>
        <button
          type="button"
          className="button button-secondary"
          onClick={() => setDismissed(available)}
        >
          Later
        </button>
      </div>
    </div>
  );
}
