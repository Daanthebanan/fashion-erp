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
  const [showPersonForm, setShowPersonForm] = useState(false);
  const [showAgencyForm, setShowAgencyForm] = useState(false);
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

  function closeAgencyForm() {
    setAgency(emptyAgency);
    setShowAgencyForm(false);
  }

  const agencyFormOpen = showAgencyForm || Boolean(agency.id);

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
          {isAdmin && !showPersonForm && (
            <button className={`button button-primary ${styles.headerButton}`} type="button" onClick={() => setShowPersonForm(true)}>
              Persoon toevoegen
            </button>
          )}
        </div>

        {isAdmin && showPersonForm && (
          <form
            className={styles.panel}
            onSubmit={(event) => {
              event.preventDefault();
              void run(
                () => send("/api/members/invite", "POST", person),
                `Uitnodiging verstuurd naar ${person.email}.`,
              ).then(() => setPerson(emptyPerson));
            }}
          >
            <div className={styles.panelTitle}>Persoon toevoegen</div>
            <div className={styles.fields}>
              <label className={styles.field}>
                <span>Naam</span>
                <input
                  className={styles.input}
                  placeholder="Voor- en achternaam"
                  value={person.fullName}
                  onChange={(event) => setPerson({ ...person, fullName: event.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>E-mailadres</span>
                <input
                  className={styles.input}
                  type="email"
                  required
                  placeholder="naam@bedrijf.nl"
                  value={person.email}
                  onChange={(event) => setPerson({ ...person, email: event.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>Rol</span>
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
              </label>
              {person.role === "agent" && (
                <label className={styles.field}>
                  <span>Agentschap</span>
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
                </label>
              )}
            </div>
            <p className={styles.hint}>
              <b>{roleLabels[person.role]}</b>: {roleDescriptions[person.role]}
            </p>
            <div className={styles.panelActions}>
              <button
                className="button button-secondary"
                type="button"
                onClick={() => {
                  setPerson(emptyPerson);
                  setShowPersonForm(false);
                }}
              >
                Annuleren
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
              <button className="button button-primary" type="submit" disabled={busy}>
                Uitnodigen
              </button>
            </div>
          </form>
        )}

        <div className="table-wrapper">
          <table className={`data-table ${styles.table}`}>
            <colgroup>
              <col style={{ width: "20%" }} />
              <col style={{ width: "22%" }} />
              <col style={{ width: "150px" }} />
              <col style={{ width: "120px" }} />
              <col style={{ width: "150px" }} />
              <col style={{ width: "110px" }} />
              <col style={{ width: "100px" }} />
            </colgroup>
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
                <tr className={openRights === member.userId ? styles.openRow : undefined}>
                  <td>
                    <input
                      className={`${styles.input} ${styles.inlineInput}`}
                      defaultValue={member.fullName}
                      placeholder="Naam invullen"
                      aria-label={`Naam van ${member.email}`}
                      disabled={!isAdmin || busy}
                      onBlur={(event) =>
                        event.target.value !== member.fullName &&
                        updateMember(member, { fullName: event.target.value })
                      }
                    />
                  </td>
                  <td className={styles.email}>{member.email}</td>
                  <td>
                    <select
                      className={`${styles.input} ${styles.cellSelect}`}
                      value={member.role}
                      aria-label={`Rol van ${member.fullName || member.email}`}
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
                      <span className={styles.muted}>{member.role === "agent" ? "Eigen orders" : "Alles"}</span>
                    ) : (
                      <button
                        className="table-link"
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
                        className={`${styles.input} ${styles.cellSelect}`}
                        value={member.agencyId ?? ""}
                        aria-label={`Agentschap van ${member.fullName || member.email}`}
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
                      <span className={styles.muted}>—</span>
                    )}
                  </td>
                  <td>
                    <span className={`status-badge ${member.active ? "status-success" : "status-neutral"}`}>
                      {member.active ? "Actief" : "Uitgeschakeld"}
                    </span>
                  </td>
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
                  <tr className={styles.rightsRow}>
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
              {members.length === 0 && (
                <tr>
                  <td colSpan={7} className={styles.empty}>
                    Nog geen personen.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className={styles.roles}>
          <div className={styles.rolesTitle}>Wat mag elke rol? <span>Daarna per persoon aan te passen via Rechten.</span></div>
          <dl className={styles.roleList}>
            {organizationRoles.map((role) => (
              <div key={role} className={styles.roleItem}>
                <dt>{roleLabels[role]}</dt>
                <dd>{roleDescriptions[role]}</dd>
              </div>
            ))}
          </dl>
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
          {isAdmin && !agencyFormOpen && (
            <button className={`button button-primary ${styles.headerButton}`} type="button" onClick={() => setShowAgencyForm(true)}>
              Agentschap toevoegen
            </button>
          )}
        </div>

        {isAdmin && agencyFormOpen && (
          <form
            className={styles.panel}
            onSubmit={(event) => {
              event.preventDefault();
              void run(
                () => send("/api/agencies", "POST", agency),
                agency.id ? `${agency.name} is bijgewerkt.` : `${agency.name} is toegevoegd.`,
              ).then(closeAgencyForm);
            }}
          >
            <div className={styles.panelTitle}>{agency.id ? `${agency.name || "Agentschap"} wijzigen` : "Agentschap toevoegen"}</div>
            <div className={styles.fields}>
              <label className={styles.field}>
                <span>Naam agentschap</span>
                <input
                  className={styles.input}
                  required
                  value={agency.name}
                  onChange={(event) => setAgency({ ...agency, name: event.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>Contactpersoon</span>
                <input
                  className={styles.input}
                  value={agency.contactPerson}
                  onChange={(event) => setAgency({ ...agency, contactPerson: event.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>E-mail</span>
                <input
                  className={styles.input}
                  type="email"
                  value={agency.email}
                  onChange={(event) => setAgency({ ...agency, email: event.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>Telefoon</span>
                <input
                  className={styles.input}
                  value={agency.phone}
                  onChange={(event) => setAgency({ ...agency, phone: event.target.value })}
                />
              </label>
            </div>
            <div className={styles.panelActions}>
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
              <button className="button button-secondary" type="button" onClick={closeAgencyForm}>
                Annuleren
              </button>
              <button className="button button-primary" type="submit" disabled={busy}>
                {agency.id ? "Opslaan" : "Toevoegen"}
              </button>
            </div>
          </form>
        )}

        <div className="table-wrapper">
          <table className={`data-table ${styles.table}`}>
            <colgroup>
              <col style={{ width: "22%" }} />
              <col style={{ width: "20%" }} />
              <col style={{ width: "24%" }} />
              <col style={{ width: "14%" }} />
              <col style={{ width: "80px" }} />
              <col style={{ width: "90px" }} />
              <col style={{ width: "80px" }} />
            </colgroup>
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
                  <td>
                    <span className={`status-badge ${item.active ? "status-success" : "status-neutral"}`}>
                      {item.active ? "Actief" : "Inactief"}
                    </span>
                  </td>
                  <td className="table-number">
                    {isAdmin && (
                      <button
                        className="table-link"
                        type="button"
                        onClick={() => {
                          setAgency(item);
                          setShowAgencyForm(true);
                        }}
                      >
                        Wijzigen
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {agencies.length === 0 && (
                <tr>
                  <td colSpan={7} className={styles.empty}>
                    Nog geen agentschappen.
                    {isAdmin && !agencyFormOpen && " Voeg er een toe met de knop rechtsboven."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
