"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import styles from "./customer-environment.module.css";

type PortalUser = {
  id: string;
  email: string;
  fullName: string;
  language: "nl" | "en";
  active: boolean;
  invitedAt: string;
  lastLoginAt: string | null;
  marketingOptIn: boolean;
  marketingOptInAt: string | null;
};

function formatDateTime(value: string | null) {
  if (!value) return "Nog niet";
  return new Date(value).toLocaleString("nl-NL", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function readError(response: Response, fallback: string) {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return body?.error ?? fallback;
}

/**
 * Tabblad Klantomgeving bij een klant: wie van deze klant kan inloggen op
 * stitchfashionerp.com/portal, en nieuwe mensen uitnodigen.
 */
export function CustomerPortalUsers({
  customerId,
  defaultLanguage,
  defaultEmail,
  defaultName,
}: {
  customerId: string;
  defaultLanguage: "nl" | "en";
  defaultEmail: string;
  defaultName: string;
}) {
  const base = `/api/customers/${encodeURIComponent(customerId)}/portal-users`;
  const [users, setUsers] = useState<PortalUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState(defaultEmail);
  const [fullName, setFullName] = useState(defaultName);
  const [language, setLanguage] = useState<"nl" | "en">(defaultLanguage);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [portalUrl, setPortalUrl] = useState("");
  const [portalEnabled, setPortalEnabled] = useState(true);

  const reload = useCallback(async () => {
    const response = await fetch(base, { cache: "no-store" });
    if (response.ok) setUsers((await response.json()) as PortalUser[]);
    else setError(await readError(response, "Gebruikers laden is mislukt."));
    setLoading(false);
  }, [base]);

  useEffect(() => {
    void fetch(base, { cache: "no-store" }).then(async (response) => {
      if (response.ok) setUsers((await response.json()) as PortalUser[]);
      else setError(await readError(response, "Gebruikers laden is mislukt."));
      setLoading(false);
    });
    void fetch("/api/portal-settings", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) return;
      const settings = (await response.json()) as { enabled: boolean; slug: string };
      setPortalEnabled(settings.enabled);
      setPortalUrl(
        settings.slug ? `${window.location.origin}/portal/${settings.slug}` : `${window.location.origin}/portal`,
      );
    });
  }, [base]);

  async function invite(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setError("");
    const response = await fetch(base, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, fullName, language }),
    });
    setBusy(false);
    if (!response.ok) {
      setError(await readError(response, "Uitnodigen is mislukt."));
      return;
    }
    const result = (await response.json()) as { invited: boolean };
    setMessage(
      result.invited
        ? `Uitnodiging verstuurd naar ${email}. Via de link in de mail kiest deze persoon een wachtwoord.`
        : `${email} had al een account en is nu gekoppeld. Inloggen kan met het bestaande wachtwoord of via "Wachtwoord vergeten".`,
    );
    setEmail("");
    setFullName("");
    await reload();
  }

  async function update(user: PortalUser, changes: Partial<PortalUser>) {
    setError("");
    const response = await fetch(`${base}/${user.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(changes),
    });
    if (!response.ok) setError(await readError(response, "Opslaan is mislukt."));
    await reload();
  }

  async function resend(user: PortalUser) {
    setError("");
    setMessage("");
    const response = await fetch(`${base}/${user.id}`, { method: "POST" });
    if (!response.ok) setError(await readError(response, "Mail versturen is mislukt."));
    else setMessage(`Nieuwe mail verstuurd naar ${user.email}.`);
  }

  async function remove(user: PortalUser) {
    if (!window.confirm(`Toegang van ${user.email} tot de klantomgeving intrekken?`)) return;
    setError("");
    const response = await fetch(`${base}/${user.id}`, { method: "DELETE" });
    if (!response.ok) setError(await readError(response, "Verwijderen is mislukt."));
    await reload();
  }

  return (
    <div className={styles.wrap}>
      <p className={styles.intro}>
        Mensen van deze klant kunnen met een eigen inlog de collectie met hun eigen prijzen,
        de beschikbaarheid en hun geschiedenis bekijken
        {portalUrl && (
          <>
            {" "}op <strong>{portalUrl}</strong>
          </>
        )}
        .
      </p>

      {!portalEnabled && (
        <div className={styles.warning}>
          De klantomgeving staat voor dit bedrijf nog uit. Uitgenodigde klanten kunnen pas
          inloggen als je hem aanzet bij Instellingen → Klantomgeving.
        </div>
      )}
      {message && <div className={styles.message}>{message}</div>}
      {error && <div className={styles.error}>{error}</div>}

      <form className={styles.form} onSubmit={invite}>
        <label>
          E-mailadres
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Naam
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </label>
        <label>
          Taal
          <select value={language} onChange={(e) => setLanguage(e.target.value as "nl" | "en")}>
            <option value="nl">Nederlands</option>
            <option value="en">Engels</option>
          </select>
        </label>
        <button className={styles.button} type="submit" disabled={busy}>
          {busy ? "Bezig…" : "Uitnodigen"}
        </button>
      </form>

      {loading ? (
        <p className={styles.muted}>Laden…</p>
      ) : users.length === 0 ? (
        <p className={styles.muted}>Nog niemand van deze klant heeft toegang.</p>
      ) : (
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Naam</th>
              <th>E-mailadres</th>
              <th>Taal</th>
              <th>Uitgenodigd</th>
              <th>Laatst ingelogd</th>
              <th>Nieuwsbrief</th>
              <th>Toegang</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((user) => (
              <tr key={user.id}>
                <td>{user.fullName || "—"}</td>
                <td>{user.email}</td>
                <td>
                  <select
                    value={user.language}
                    onChange={(e) => void update(user, { language: e.target.value as "nl" | "en" })}
                  >
                    <option value="nl">NL</option>
                    <option value="en">EN</option>
                  </select>
                </td>
                <td>{formatDateTime(user.invitedAt)}</td>
                <td>{formatDateTime(user.lastLoginAt)}</td>
                <td title={user.marketingOptInAt ? `Gekozen op ${formatDateTime(user.marketingOptInAt)}` : undefined}>
                  {user.marketingOptIn ? "Ja" : "Nee"}
                </td>
                <td>{user.active ? "Actief" : "Geblokkeerd"}</td>
                <td>
                  <div className={styles.actions}>
                    <button className={styles.linkButton} type="button" onClick={() => void resend(user)}>
                      Opnieuw mailen
                    </button>
                    <button
                      className={styles.linkButton}
                      type="button"
                      onClick={() => void update(user, { active: !user.active })}
                    >
                      {user.active ? "Blokkeren" : "Deblokkeren"}
                    </button>
                    <button
                      className={`${styles.linkButton} ${styles.danger}`}
                      type="button"
                      onClick={() => void remove(user)}
                    >
                      Intrekken
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
