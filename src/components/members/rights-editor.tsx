"use client";

import { useState } from "react";
import {
  rightAreaLabels,
  rightAreas,
  rightLevelLabels,
  rightLevels,
  roleRights,
  type Rights,
} from "@/lib/auth/rights";
import { roleLabels, type OrganizationRole } from "@/lib/auth/roles";
import styles from "./rights-editor.module.css";

/** Per onderdeel: geen toegang, bekijken of bewerken. */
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

  return (
    <div className={styles.editor}>
      <strong>Wat mag {name}?</strong>
      <div className={styles.list}>
        {rightAreas.map((area) => (
          <fieldset key={area} className={styles.row} disabled={disabled}>
            <legend className={styles.legend}>{rightAreaLabels[area].label}</legend>
            <span className={styles.area} aria-hidden="true">
              {rightAreaLabels[area].label}
              <small>{rightAreaLabels[area].description}</small>
            </span>
            <span className={styles.levels}>
              {rightLevels.map((level) => (
                <label key={level} className={styles.level}>
                  <input
                    type="radio"
                    name={`${name}-${area}`}
                    checked={rights[area] === level}
                    onChange={() => setRights({ ...rights, [area]: level })}
                  />
                  <span>{rightLevelLabels[level]}</span>
                </label>
              ))}
            </span>
          </fieldset>
        ))}
      </div>
      <p className={styles.hint}>
        Gebruikers beheren en orders, facturen of artikelen verwijderen blijft voor een eigenaar of administrator.
      </p>
      <div className={styles.actions}>
        <button
          className="button button-primary"
          type="button"
          disabled={disabled || !changed}
          onClick={() => onSave(rights)}
        >
          Rechten opslaan
        </button>
        {custom && (
          <button
            className="button button-secondary"
            type="button"
            disabled={disabled}
            onClick={() => setRights(base)}
          >
            Terug naar rol {roleLabels[role]}
          </button>
        )}
      </div>
    </div>
  );
}
