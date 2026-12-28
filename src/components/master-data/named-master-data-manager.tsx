"use client";

import { Fragment, useMemo, useState } from "react";
import type { NamedMasterData } from "@/lib/master-data";
import { createMasterId } from "@/lib/master-data";
import {
  groupItemsByCode,
  groupItemsByOption,
  type ItemGroup,
} from "@/lib/master-data-grouping";
import styles from "./named-master-data-manager.module.css";

type NamedMasterDataManagerProps = {
  title: string;
  description: string;
  idPrefix: string;
  initialItems: NamedMasterData[];
  onSave: (items: NamedMasterData[]) => void;
  codeLength?: number;
  numericCode?: boolean;
  /** Toon de lijst gegroepeerd per codereeks (eerste cijfer van de code). */
  groupByCode?: boolean;
  /** Toon een keuze "Soort" en groepeer de lijst op die soort. */
  groupOptions?: string[];
  groupLabel?: string;
  /** Code is na toevoegen niet meer te wijzigen (bijv. omdat die in het artikelnummer zit). */
  lockCodeOnEdit?: boolean;
};

function suggestCode(name: string, length?: number, numericCode?: boolean) {
  if (numericCode) return "";
  const words = name
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  if (!words.length) return "";
  const max = length ?? 3;
  const suggestion = words.length > 1
    ? words.map((word) => word[0]).join("")
    : words[0].slice(0, max);
  return suggestion.toUpperCase().slice(0, max);
}

export function NamedMasterDataManager({
  title,
  description,
  idPrefix,
  initialItems,
  onSave,
  codeLength,
  numericCode = false,
  groupByCode = false,
  groupOptions,
  groupLabel = "Soort",
  lockCodeOnEdit = false,
}: NamedMasterDataManagerProps) {
  const hasGroupOptions = Boolean(groupOptions?.length);
  const [items, setItems] = useState(initialItems);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editCode, setEditCode] = useState("");
  const [group, setGroup] = useState("");
  const [editGroup, setEditGroup] = useState("");

  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return items;
    return items.filter((item) =>
      item.name.toLowerCase().includes(query) ||
      item.code.toLowerCase().includes(query),
    );
  }, [items, search]);

  const groups = useMemo<ItemGroup<NamedMasterData>[]>(
    () =>
      hasGroupOptions
        ? groupItemsByOption(filteredItems, groupOptions ?? [])
        : groupByCode
          ? groupItemsByCode(filteredItems, items)
          : [{ key: "all", label: "", items: filteredItems }],
    [filteredItems, groupByCode, items, hasGroupOptions, groupOptions],
  );

  function commit(nextItems: NamedMasterData[]) {
    setItems(nextItems);
    onSave(nextItems);
  }

  function normalizeCode(value: string) {
    const cleaned = numericCode
      ? value.replace(/\D/g, "")
      : value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    return codeLength ? cleaned.slice(0, codeLength) : cleaned;
  }

  function handleNameChange(value: string) {
    setName(value);
    if (!code) setCode(suggestCode(value, codeLength, numericCode));
  }

  function addItem() {
    const cleanName = name.trim();
    const cleanCode = normalizeCode(code.trim());
    if (!cleanName || !cleanCode) return;

    const exists = items.some((item) =>
      item.name.toLowerCase() === cleanName.toLowerCase() ||
      item.code.toLowerCase() === cleanCode.toLowerCase(),
    );
    if (exists) {
      window.alert("Deze naam of code bestaat al.");
      return;
    }

    commit([...items, {
      id: createMasterId(idPrefix, cleanName),
      name: cleanName,
      code: cleanCode,
      isActive: true,
      ...(hasGroupOptions && group ? { group } : {}),
    }]);
    setName("");
    setCode("");
  }

  function startEditing(item: NamedMasterData) {
    setEditingId(item.id);
    setEditName(item.name);
    setEditCode(item.code);
    setEditGroup(item.group ?? "");
  }

  function saveEdit() {
    if (!editingId) return;
    const cleanName = editName.trim();
    const original = items.find((item) => item.id === editingId);
    const cleanCode = lockCodeOnEdit && original
      ? original.code
      : normalizeCode(editCode.trim());
    if (!cleanName || !cleanCode) return;

    const exists = items.some((item) =>
      item.id !== editingId && (
        item.name.toLowerCase() === cleanName.toLowerCase() ||
        item.code.toLowerCase() === cleanCode.toLowerCase()
      ),
    );
    if (exists) {
      window.alert("Deze naam of code bestaat al.");
      return;
    }

    commit(items.map((item) => item.id === editingId
      ? {
          ...item,
          name: cleanName,
          code: cleanCode,
          ...(hasGroupOptions ? { group: editGroup || undefined } : {}),
        }
      : item));
    setEditingId(null);
  }

  function toggleItem(id: string) {
    commit(items.map((item) => item.id === id
      ? { ...item, isActive: !item.isActive }
      : item));
  }

  return (
    <article className="content-card">
      <div className="content-card-header">
        <div>
          <h2 className="content-card-title">{title}</h2>
          <p className="content-card-description">{description}</p>
        </div>
      </div>

      <div className={`${styles.addRow} ${hasGroupOptions ? styles.addRowWithGroup : ""}`}>
        <input value={name} onChange={(event) => handleNameChange(event.target.value)} placeholder="Naam" />
        <input
          value={code}
          onChange={(event) => setCode(normalizeCode(event.target.value))}
          placeholder={numericCode ? "Code (bijv. 12)" : "Code"}
          inputMode={numericCode ? "numeric" : "text"}
          maxLength={codeLength}
        />
        {hasGroupOptions && (
          <select value={group} onChange={(event) => setGroup(event.target.value)} aria-label={groupLabel}>
            <option value="">{groupLabel} kiezen…</option>
            {groupOptions?.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        )}
        <button className="button button-primary" type="button" onClick={addItem}>Toevoegen</button>
      </div>

      <div className={styles.searchRow}>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Zoeken binnen ${title.toLowerCase()}...`} />
      </div>

      <div className="table-wrapper">
        <table className="data-table">
          <thead><tr><th>Naam</th><th>Code</th>{hasGroupOptions && <th>{groupLabel}</th>}<th>Status</th><th className="table-number">Acties</th></tr></thead>
          <tbody>
            {groups.map((group) => (
              <Fragment key={group.key}>
                {(groupByCode || hasGroupOptions) && (
                  <tr className={styles.groupRow}>
                    <td colSpan={hasGroupOptions ? 5 : 4}>
                      {group.label}
                      <span className={styles.groupCount}>{group.items.length}</span>
                    </td>
                  </tr>
                )}
                {group.items.map((item) => {
                  const editing = editingId === item.id;
                  return (
                    <tr key={item.id}>
                      <td className="table-primary">
                        {editing ? <input className={styles.inlineInput} value={editName} onChange={(e) => setEditName(e.target.value)} /> : item.name}
                      </td>
                      <td>
                        {editing && !lockCodeOnEdit ? <input className={styles.inlineCode} value={editCode} onChange={(e) => setEditCode(normalizeCode(e.target.value))} maxLength={codeLength} /> : <span title={editing ? "De code kan niet worden gewijzigd" : undefined}>{item.code}</span>}
                      </td>
                      {hasGroupOptions && (
                        <td>
                          {editing ? (
                            <select className={styles.inlineSelect} value={editGroup} onChange={(e) => setEditGroup(e.target.value)} aria-label={groupLabel}>
                              <option value="">Geen</option>
                              {groupOptions?.map((option) => <option key={option} value={option}>{option}</option>)}
                            </select>
                          ) : (item.group ?? "")}
                        </td>
                      )}
                      <td>{item.isActive ? "Actief" : "Inactief"}</td>
                      <td className={`table-number ${styles.actions}`}>
                        {editing ? (
                          <><button type="button" onClick={saveEdit}>Opslaan</button><button type="button" onClick={() => setEditingId(null)}>Annuleren</button></>
                        ) : (
                          <><button type="button" onClick={() => startEditing(item)}>Bewerken</button><button type="button" onClick={() => toggleItem(item.id)}>{item.isActive ? "Deactiveren" : "Activeren"}</button></>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}
