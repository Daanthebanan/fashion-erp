"use client";

import { useState } from "react";
import {
  rightAreaLabels,
  rightAreas,
  rightLevelLabels,
  roleRights,
  type RightArea,
  type RightLevel,
  type Rights,
} from "@/lib/auth/rights";
import { roleLabels, type OrganizationRole } from "@/lib/auth/roles";
import styles from "./rights-editor.module.css";

const levelBadge: Record<RightLevel, string> = {
  none: "status-neutral",
  view: "status-info",
  edit: "status-success",
};

/** Per onderdeel een kader met vinkjes: bekijken, en toevoegen en wijzigen. */
export function RightsEditor({
  name,
  role,
  value,
  disabled,
  onSave,
}: {
  name: string;
  role: OrganizationRole;
  value: Rights;
  disabled: boolean;
  onSave: (rights: Rights) => void;
}) {
  const [rights, setRights] = useState(value);
  const base = roleRights[role];
  const changed = rightAreas.some((area) => rights[area] !== value[area]);
  const custom = rightAreas.some((area) => rights[area] !== base[area]);

  function set(area: RightArea, level: RightLevel) {
    setRights({ ...rights, [area]: level });
  }

  return (
    <div className={styles.editor}>
      <div className={styles.head}>
        <div>
          <strong>Wat mag {name}?</strong>
          <p>
            Begint bij de rol {roleLabels[role]}. Vink per onderdeel aan wat diegene mag.
          </p>
        </div>
      </div>

      <div className={styles.grid}>
        {rightAreas.map((area) => {
          const level = rights[area];
          const differs = level !== base[area];
          return (
            <fieldset
              key={area}
              className={`${styles.box} ${differs ? styles.boxChanged : ""}`}
              disabled={disabled}
            >
              <legend className={styles.legend}>{rightAreaLabels[area].label}</legend>
              <div className={styles.boxHead}>
                <div>
                  <span className={styles.boxTitle} aria-hidden="true">
                    {rightAreaLabels[area].label}
                  </span>
                  <small>{rightAreaLabels[area].description}</small>
                </div>
                <span className={`status-badge ${levelBadge[level]}`}>{rightLevelLabels[level]}</span>
              </div>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={level !== "none"}
                  disabled={level === "edit"}
                  onChange={(event) => set(area, event.target.checked ? "view" : "none")}
                />
                <span>Bekijken</span>
              </label>
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={level === "edit"}
                  onChange={(event) => set(area, event.target.checked ? "edit" : "view")}
                />
                <span>Toevoegen en wijzigen</span>
              </label>
              {differs && (
                <p className={styles.differs}>Rol {roleLabels[role]}: {rightLevelLabels[base[area]].toLowerCase()}</p>
              )}
            </fieldset>
          );
        })}
      </div>

      <div className={styles.foot}>
        <p className={styles.hint}>
          Gebruikers beheren en orders, facturen of artikelen verwijderen blijft voor een eigenaar of administrator.
        </p>
        <div className={styles.actions}>
          {custom && (
            <button
              className="button button-secondary"
              type="button"
              disabled={disabled}
              onClick={() => setRights(base)}
            >
              Herstellen naar rol {roleLabels[role]}
            </button>
          )}
          <button
            className="button button-primary"
            type="button"
            disabled={disabled || !changed}
            onClick={() => onSave(rights)}
          >
            Rechten opslaan
          </button>
        </div>
      </div>
    </div>
  );
}
