"use client";

import { Fragment, useEffect, useState } from "react";
import { PageHeader } from "@/components/ui/page-header";
import {
  organizationRoles,
  roleDescriptions,
  roleLabels,
  type OrganizationRole,
} from "@/lib/auth/roles";
import { loadMembers, type OrganizationMember } from "@/lib/sales";
import { useAccess } from "@/lib/access-client";
import { RightsEditor } from "@/components/members/rights-editor";
import { hasFixedRights, rightAreas, roleRights, type Rights } from "@/lib/auth/rights";
import styles from "./users.module.css";

type Agency = {
  id: string;
  name: string;
  contactPerson: string;
  email: string;
  phone: string;
  active: boolean;
};

const emptyAgency: Agency = {
  id: "",
  name: "",
  contactPerson: "",
  email: "",
  phone: "",
  active: true,
};

const emptyPerson = {
  fullName: "",
  email: "",
  role: "sales" as OrganizationRole,
  agencyId: "",
};

async function send(url: string, method: string, body: unknown) {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Opslaan mislukt.");
  return data;
}

function hasCustomRights(member: { role: string; rights: Rights }) {
  const base = roleRights[member.role as OrganizationRole];
  return rightAreas.some((area) => member.rights[area] !== base?.[area]);
}

export default function UsersPage() {
  const access = useAccess();
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [person, setPerson] = useState(emptyPerson);
  const [agency, setAgency] = useState<Agency>(emptyAgency);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [openRights, setOpenRights] = useState("");

  async function reload() {
    const [memberList, agencyResponse] = await Promise.all([
      loadMembers(true),
      fetch("/api/agencies", { cache: "no-store" }),
    ]);
    setMembers(memberList);
    setAgencies(agencyResponse.ok ? await agencyResponse.json() : []);
  }

  useEffect(() => {
    void reload();
  }, []);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
      await reload();
      setMessage(success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Er ging iets mis.");
    } finally {
      setBusy(false);
    }
  }

  function updateMember(member: OrganizationMember, changes: Partial<OrganizationMember>) {
    const next = { ...member, ...changes };
    if (next.role !== "agent") next.agencyId = null;
    void run(
      () =>
        send("/api/members", "POST", {
          email: next.email,
          fullName: next.fullName,
          role: next.role,
          agencyId: next.agencyId,
        }),
      `${next.fullName || next.email} is bijgewerkt.`,
    );
  }

  const isAdmin = Boolean(access?.isAdmin);
  const activeAgencies = agencies.filter((item) => item.active);

  return (
    <div>
      <PageHeader
        eyebrow="Bedrijfsinstellingen"
        title="Gebruikers en rechten"
        description="Wie kan inloggen, met welke rol. Agenten horen bij een agentschap en zien alleen hun eigen orders en klanten."
      />

      {!isAdmin && (
        <div className={styles.notice}>
          Alleen een eigenaar of administrator kan gebruikers en agentschappen wijzigen.
        </div>
      )}
      {message && <div className={styles.success}>✓ {message}</div>}
      {error && <div className={styles.errorBox}>{error}</div>}

      <section className="content-card">
        <div className="content-card-header">
          <div>
            <h2 className="content-card-title">Personen</h2>
            <p className="content-card-description">
              Iedere persoon logt in met een eigen account, zodat bij elke order zichtbaar is wie hem plaatste.
            </p>
          </div>
        </div>

        <div className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Naam</th>
                <th>E-mail</th>
                <th>Rol</th>
                <th>Rechten</th>
                <th>Agentschap</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <Fragment key={member.userId}>
                <tr>
                  <td>
                    <input
                      className={styles.input}
                      defaultValue={member.fullName}
                      placeholder="Naam"
                      disabled={!isAdmin || busy}
                      onBlur={(event) =>
                        event.target.value !== member.fullName &&
                        updateMember(member, { fullName: event.target.value })
                      }
                    />
                  </td>
                  <td>{member.email}</td>
                  <td>
                    <select
                      className={styles.input}
                      value={member.role}
                      disabled={!isAdmin || busy || member.userId === access?.userId || (member.role === "owner" && access?.role !== "owner")}
                      onChange={(event) => {
                        const role = event.target.value;
                        if (role === "agent" && !activeAgencies.length) {
                          setError("Maak eerst een agentschap aan.");
                          return;
                        }
                        updateMember(member, {
                          role,
                          agencyId: role === "agent" ? member.agencyId ?? activeAgencies[0]?.id ?? null : null,
                        });
                      }}
                    >
                      {organizationRoles.map((role) => (
                        <option key={role} value={role} disabled={role === "owner" && access?.role !== "owner"}>
                          {roleLabels[role]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    {hasFixedRights(member.role) ? (
                      member.role === "agent" ? "Eigen orders" : "Alles"
                    ) : (
                      <button
                        className={styles.link}
                        type="button"
                        aria-expanded={openRights === member.userId}
                        onClick={() => setOpenRights(openRights === member.userId ? "" : member.userId)}
                      >
                        {hasCustomRights(member) ? "Aangepast" : "Volgens rol"}
                        {openRights === member.userId ? " ▴" : " ▾"}
                      </button>
                    )}
                  </td>
                  <td>
                    {member.role === "agent" ? (
                      <select
                        className={styles.input}
                        value={member.agencyId ?? ""}
                        disabled={!isAdmin || busy}
                        onChange={(event) =>
                          updateMember(member, { agencyId: event.target.value || null })
                        }
                      >
                        {agencies.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>{member.active ? "Actief" : "Uitgeschakeld"}</td>
                  <td className="table-number">
                    {isAdmin && member.active && member.userId !== access?.userId && (
                      <button
                        className={styles.delete}
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          window.confirm(`${member.fullName || member.email} uitschakelen? Diegene kan dan niet meer inloggen bij deze organisatie.`) &&
                          void run(
                            () => send("/api/members", "DELETE", { userId: member.userId }),
                            "De gebruiker is uitgeschakeld.",
                          )
                        }
                      >
                        Uitschakelen
                      </button>
                    )}
                  </td>
                </tr>
                {openRights === member.userId && !hasFixedRights(member.role) && (
                  <tr>
                    <td colSpan={7}>
                      <RightsEditor
                        key={`${member.role} ${JSON.stringify(member.rights)}`}
                        name={member.fullName || member.email}
                        role={member.role as OrganizationRole}
                        value={member.rights}
                        disabled={!isAdmin || busy}
                        onSave={(rights) =>
                          void run(
                            () => send("/api/members", "PATCH", { userId: member.userId, rights }),
                            `De rechten van ${member.fullName || member.email} zijn opgeslagen.`,
                          )
                        }
                      />
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>

        {isAdmin && (
          <form
            className={styles.addForm}
            onSubmit={(event) => {
              event.preventDefault();
              void run(
                () => send("/api/members/invite", "POST", person),
                `Uitnodiging verstuurd naar ${person.email}.`,
              ).then(() => setPerson(emptyPerson));
            }}
          >
            <strong>Persoon toevoegen</strong>
            <input
              className={styles.input}
              placeholder="Naam"
              value={person.fullName}
              onChange={(event) => setPerson({ ...person, fullName: event.target.value })}
            />
            <input
              className={styles.input}
              type="email"
              required
              placeholder="E-mailadres"
              value={person.email}
              onChange={(event) => setPerson({ ...person, email: event.target.value })}
            />
            <select
              className={styles.input}
              value={person.role}
              onChange={(event) =>
                setPerson({
                  ...person,
                  role: event.target.value as OrganizationRole,
                  agencyId: event.target.value === "agent" ? person.agencyId || activeAgencies[0]?.id || "" : "",
                })
              }
            >
              {organizationRoles
                .filter((role) => role !== "owner")
                .map((role) => (
                  <option key={role} value={role}>
                    {roleLabels[role]}
                  </option>
                ))}
            </select>
            {person.role === "agent" && (
              <select
                className={styles.input}
                required
                value={person.agencyId}
                onChange={(event) => setPerson({ ...person, agencyId: event.target.value })}
              >
                <option value="">Kies agentschap</option>
                {activeAgencies.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            )}
            <button className="button button-primary" type="submit" disabled={busy}>
              Uitnodigen
            </button>
            <button
              className="button button-secondary"
              type="button"
              disabled={busy || !person.email}
              title="Voor iemand die al een account heeft"
              onClick={() =>
                void run(
                  () => send("/api/members", "POST", person),
                  `${person.email} is gekoppeld.`,
                ).then(() => setPerson(emptyPerson))
              }
            >
              Bestaand account koppelen
            </button>
          </form>
        )}

        <div className={styles.roles}>
          <strong>Wat mag elke rol (daarna per persoon aan te passen)</strong>
          {organizationRoles.map((role) => (
            <p key={role}>
              <b>{roleLabels[role]}</b>: {roleDescriptions[role]}
            </p>
          ))}
        </div>
      </section>

      <section className="content-card" style={{ marginTop: 18 }}>
        <div className="content-card-header">
          <div>
            <h2 className="content-card-title">Agentschappen</h2>
            <p className="content-card-description">
              Een agentschap kan één of meer personen hebben. Klanten en orders van een agentschap zijn alleen voor die personen zichtbaar (en voor jullie).
            </p>
          </div>
        </div>

        <div className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Naam</th>
                <th>Contactpersoon</th>
                <th>E-mail</th>
                <th>Telefoon</th>
                <th className="table-number">Personen</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {agencies.map((item) => (
                <tr key={item.id}>
                  <td className="table-primary">{item.name}</td>
                  <td>{item.contactPerson || "—"}</td>
                  <td>{item.email || "—"}</td>
                  <td>{item.phone || "—"}</td>
                  <td className="table-number">
                    {members.filter((member) => member.agencyId === item.id && member.active).length}
                  </td>
                  <td>{item.active ? "Actief" : "Inactief"}</td>
                  <td className="table-number">
                    {isAdmin && (
                      <button className={styles.link} type="button" onClick={() => setAgency(item)}>
                        Wijzigen
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {agencies.length === 0 && (
                <tr>
                  <td colSpan={7}>Nog geen agentschappen.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {isAdmin && (
          <form
            className={styles.addForm}
            onSubmit={(event) => {
              event.preventDefault();
              void run(
                () => send("/api/agencies", "POST", agency),
                agency.id ? `${agency.name} is bijgewerkt.` : `${agency.name} is toegevoegd.`,
              ).then(() => setAgency(emptyAgency));
            }}
          >
            <strong>{agency.id ? "Agentschap wijzigen" : "Agentschap toevoegen"}</strong>
            <input
              className={styles.input}
              required
              placeholder="Naam agentschap"
              value={agency.name}
              onChange={(event) => setAgency({ ...agency, name: event.target.value })}
            />
            <input
              className={styles.input}
              placeholder="Contactpersoon"
              value={agency.contactPerson}
              onChange={(event) => setAgency({ ...agency, contactPerson: event.target.value })}
            />
            <input
              className={styles.input}
              type="email"
              placeholder="E-mail"
              value={agency.email}
              onChange={(event) => setAgency({ ...agency, email: event.target.value })}
            />
            <input
              className={styles.input}
              placeholder="Telefoon"
              value={agency.phone}
              onChange={(event) => setAgency({ ...agency, phone: event.target.value })}
            />
            {agency.id && (
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={agency.active}
                  onChange={(event) => setAgency({ ...agency, active: event.target.checked })}
                />
                Actief
              </label>
            )}
            <button className="button button-primary" type="submit" disabled={busy}>
              {agency.id ? "Opslaan" : "Toevoegen"}
            </button>
            {agency.id && (
              <button className="button button-secondary" type="button" onClick={() => setAgency(emptyAgency)}>
                Annuleren
              </button>
            )}
          </form>
        )}
      </section>
    </div>
  );
}
