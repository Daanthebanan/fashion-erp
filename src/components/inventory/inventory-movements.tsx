"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import styles from "./inventory-movements.module.css";

type Movement = {
  id: string;
  createdAt: string;
  movementType: string;
  quantity: number;
  color: string;
  size: string;
  location: string;
  reference: { label: string; href: string | null } | null;
  notes: string;
};

type Row = {
  key: string;
  createdAt: string;
  movementType: string;
  color: string;
  location: string;
  reference: Movement["reference"];
  sizes: { size: string; quantity: number }[];
  total: number;
};

const MOVEMENT_LABELS: Record<string, { label: string; tone: string }> = {
  INITIAL: { label: "Beginvoorraad", tone: "status-info" },
  CORRECTION: { label: "Correctie", tone: "status-warning" },
  GOODS_RECEIPT: { label: "Ontvangst", tone: "status-success" },
  SALES_SHIPMENT: { label: "Levering", tone: "status-neutral" },
  RESERVATION: { label: "Reservering", tone: "status-neutral" },
  RELEASE: { label: "Reservering vrijgegeven", tone: "status-neutral" },
};

const PAGE = 10;
// Boekingen die binnen deze tijd na elkaar vallen horen bij hetzelfde moment.
const SAME_MOMENT_MS = 2 * 60 * 1000;

const dateFormat = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", year: "numeric" });
const timeFormat = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit" });
const amount = (value: number) =>
  new Intl.NumberFormat("nl-NL", { maximumFractionDigits: 3 }).format(Math.abs(value));

/**
 * Voegt mutaties van hetzelfde moment, soort, kleur, magazijn en verwijzing
 * samen tot één regel met de maten erin. De mutaties komen nieuwste eerst.
 */
function groupMovements(movements: Movement[], sizeOrder: string[]): Row[] {
  const rows: Row[] = [];
  const openByKey = new Map<string, { row: Row; first: number }>();
  for (const movement of movements) {
    const time = new Date(movement.createdAt).getTime();
    const sign = movement.quantity < 0 ? "-" : "+";
    const key = [movement.movementType, movement.color, movement.location, movement.reference?.label ?? "", sign].join("|");
    const open = openByKey.get(key);
    if (open && Math.abs(open.first - time) <= SAME_MOMENT_MS) {
      const existing = open.row.sizes.find((entry) => entry.size === movement.size);
      if (existing) existing.quantity += movement.quantity;
      else open.row.sizes.push({ size: movement.size, quantity: movement.quantity });
      open.row.total += movement.quantity;
      continue;
    }
    const row: Row = {
      key: movement.id,
      createdAt: movement.createdAt,
      movementType: movement.movementType,
      color: movement.color,
      location: movement.location,
      reference: movement.reference,
      sizes: [{ size: movement.size, quantity: movement.quantity }],
      total: movement.quantity,
    };
    rows.push(row);
    openByKey.set(key, { row, first: time });
  }
  const rank = (size: string) => {
    const index = sizeOrder.indexOf(size);
    return index === -1 ? 999 : index;
  };
  for (const row of rows) {
    row.sizes.sort((a, b) => rank(a.size) - rank(b.size) || a.size.localeCompare(b.size, "nl"));
  }
  return rows;
}

export function InventoryMovements({
  productId,
  colors,
  sizes,
}: {
  productId: string;
  colors: string[];
  sizes: string[];
}) {
  const [state, setState] = useState<
    { status: "loading" } | { status: "error"; message: string } | { status: "ready"; movements: Movement[] }
  >({ status: "loading" });
  const [color, setColor] = useState("");
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/articles/${encodeURIComponent(productId)}/stock-movements`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(data)) {
          throw new Error((data && typeof data.error === "string" && data.error) || "Laden mislukt.");
        }
        if (!cancelled) setState({ status: "ready", movements: data as Movement[] });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setState({ status: "error", message: error instanceof Error ? error.message : "Laden mislukt." });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [productId]);

  const movements = useMemo(() => (state.status === "ready" ? state.movements : []), [state]);
  const rows = useMemo(
    () => groupMovements(color ? movements.filter((movement) => movement.color === color) : movements, sizes),
    [movements, color, sizes],
  );
  const colorOptions = useMemo(
    () => [...new Set([...colors, ...movements.map((movement) => movement.color)].filter(Boolean))],
    [colors, movements],
  );
  const showLocation = movements.some((movement) => movement.location);
  const showReference = movements.some((movement) => movement.reference);
  const visible = showAll ? rows : rows.slice(0, PAGE);

  return (
    <section className="content-card">
      <div className="content-card-header">
        <div>
          <h2 className="content-card-title">Voorraadhistorie</h2>
          <p className="content-card-description">Alle voorraadmutaties van dit artikel.</p>
        </div>

        {colorOptions.length > 1 && state.status === "ready" && movements.length > 0 && (
          <label className={styles.filter}>
            <span>Kleur</span>
            <select
              value={color}
              onChange={(event) => {
                setColor(event.target.value);
                setShowAll(false);
              }}
            >
              <option value="">Alle kleuren</option>
              {colorOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {state.status === "loading" && <p className={styles.message}>Voorraadmutaties laden…</p>}

      {state.status === "error" && (
        <p className={`${styles.message} ${styles.error}`}>
          De voorraadhistorie kon niet worden geladen. {state.message}
        </p>
      )}

      {state.status === "ready" && rows.length === 0 && (
        <p className={styles.message}>
          {color ? `Nog geen voorraadmutaties voor ${color}.` : "Nog geen voorraadmutaties voor dit artikel."}
        </p>
      )}

      {state.status === "ready" && rows.length > 0 && (
        <>
          <div className="table-wrapper">
            <table className={`data-table ${styles.table}`}>
              <thead>
                <tr>
                  <th>Datum</th>
                  <th>Soort</th>
                  <th>Kleur</th>
                  <th>Maten</th>
                  {showLocation && <th>Magazijn</th>}
                  {showReference && <th>Verwijzing</th>}
                  <th className="table-number">Aantal</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => {
                  const type = MOVEMENT_LABELS[row.movementType] ?? {
                    label: row.movementType || "Mutatie",
                    tone: "status-neutral",
                  };
                  const date = new Date(row.createdAt);
                  return (
                    <tr key={row.key}>
                      <td>
                        <span className="table-primary">{dateFormat.format(date)}</span>
                        <span className={styles.time}>{timeFormat.format(date)}</span>
                      </td>
                      <td>
                        <span className={`status-badge ${type.tone}`}>{type.label}</span>
                      </td>
                      <td className="table-primary">{row.color || "—"}</td>
                      <td>
                        <span className={styles.sizes}>
                          {row.sizes.map((entry, index) => (
                            <span key={entry.size || index}>
                              {index > 0 && <span className={styles.dot}>·</span>}
                              <span className={styles.size}>{entry.size || "—"}</span> {amount(entry.quantity)}
                            </span>
                          ))}
                        </span>
                      </td>
                      {showLocation && <td>{row.location || "—"}</td>}
                      {showReference && (
                        <td>
                          {row.reference ? (
                            row.reference.href ? (
                              <Link className="table-link" href={row.reference.href}>
                                {row.reference.label}
                              </Link>
                            ) : (
                              row.reference.label
                            )
                          ) : (
                            "—"
                          )}
                        </td>
                      )}
                      <td className={`table-number ${row.total < 0 ? styles.negative : styles.positive}`}>
                        {row.total > 0 ? "+" : row.total < 0 ? "−" : ""}
                        {amount(row.total)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {rows.length > PAGE && (
            <div className={styles.footer}>
              <span>
                {showAll ? rows.length : Math.min(PAGE, rows.length)} van {rows.length} regels
              </span>
              <button type="button" className="text-button" onClick={() => setShowAll((value) => !value)}>
                {showAll ? "Toon minder" : "Toon alles"}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
