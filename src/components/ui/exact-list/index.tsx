"use client";

import Link from "next/link";
import {
  Children,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import styles from "./exact-list.module.css";

/* ------------------------------------------------------------------ */
/* Kop: "← Overzicht | Titel", tabs, knop Nieuw en menu met puntjes    */
/* ------------------------------------------------------------------ */

export type ListTab = {
  label: string;
  href: string;
  active?: boolean;
  /** Tab binnen dezelfde pagina (in plaats van een link). */
  onClick?: () => void;
};

export type ListMenuItem = {
  label: string;
  onClick?: () => void;
  href?: string;
};

type ListHeaderProps = {
  title: string;
  backHref?: string;
  backLabel?: string;
  tabs?: ListTab[];
  primaryAction?: { label: string; href?: string; onClick?: () => void };
  menu?: ListMenuItem[];
  actions?: ReactNode;
  /** Alleen de tabs tonen (bijv. op een detailscherm). */
  hideTitle?: boolean;
};

export function ListHeader({
  title,
  backHref = "/",
  backLabel = "Overzicht",
  tabs,
  primaryAction,
  menu,
  actions,
  hideTitle = false,
}: ListHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menuOpen]);

  return (
    <div className={styles.header}>
      {hideTitle ? null : (
      <div className={styles.headerRow}>
        <h1 className={styles.title}>
          <Link href={backHref} className={styles.back} aria-label="Terug">
            ←
          </Link>
          <span>{backLabel}</span>
          <span className={styles.titleDivider}>|</span>
          <span>{title}</span>
        </h1>

        <div className={styles.headerActions} ref={menuRef}>
          {actions}
          {primaryAction ? (
            primaryAction.href ? (
              <Link href={primaryAction.href} className={styles.primaryButton}>
                {primaryAction.label}
              </Link>
            ) : (
              <button
                type="button"
                className={styles.primaryButton}
                onClick={primaryAction.onClick}
              >
                {primaryAction.label}
              </button>
            )
          ) : null}
          {menu && menu.length > 0 ? (
            <>
              <button
                type="button"
                className={styles.menuButton}
                aria-label="Meer acties"
                onClick={() => setMenuOpen((open) => !open)}
              >
                ⋮
              </button>
              {menuOpen ? (
                <div className={styles.menu} role="menu">
                  {menu.map((item) =>
                    item.href ? (
                      <Link
                        key={item.label}
                        href={item.href}
                        className={styles.menuItem}
                        onClick={() => setMenuOpen(false)}
                      >
                        {item.label}
                      </Link>
                    ) : (
                      <button
                        key={item.label}
                        type="button"
                        className={styles.menuItem}
                        onClick={() => {
                          setMenuOpen(false);
                          item.onClick?.();
                        }}
                      >
                        {item.label}
                      </button>
                    ),
                  )}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      )}

      {tabs && tabs.length > 0 ? (
        <nav className={styles.tabs}>
          {tabs.map((tab) =>
            tab.onClick ? (
              <button
                key={tab.label}
                type="button"
                className={`${styles.tab} ${tab.active ? styles.tabActive : ""}`}
                style={{ border: 0, borderBottom: "3px solid", borderBottomColor: tab.active ? undefined : "transparent", background: "transparent", cursor: "pointer" }}
                onClick={tab.onClick}
              >
                {tab.label}
              </button>
            ) : (
            <Link
              key={tab.href}
              href={tab.href}
              className={`${styles.tab} ${tab.active ? styles.tabActive : ""}`}
            >
              {tab.label}
            </Link>
            ),
          )}
        </nav>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Kaart: witte omlijsting om filters en tabel                          */
/* ------------------------------------------------------------------ */

export function ListCard({ children }: { children: ReactNode }) {
  return <section className={styles.card}>{children}</section>;
}

/* ------------------------------------------------------------------ */
/* Filterbalk en grijs filterblok                                       */
/* ------------------------------------------------------------------ */

type FilterBarProps = {
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  /** Alleen tonen als de lijst filters pas na "Toepassen" verwerkt. */
  onApply?: () => void;
  onReset?: () => void;
  /** Aantal kolommen in het filterblok (standaard het aantal FilterColumn-kinderen). */
  columns?: number;
  defaultOpen?: boolean;
  toolbarExtra?: ReactNode;
  children?: ReactNode;
};

export function FilterBar({
  search,
  onSearchChange,
  searchPlaceholder,
  onApply,
  onReset,
  columns,
  defaultOpen = true,
  toolbarExtra,
  children,
}: FilterBarProps) {
  const [open, setOpen] = useState(defaultOpen);
  const columnCount = columns ?? Math.max(1, Children.count(children));
  const hasPanel = Children.count(children) > 0;

  return (
    <>
      <div className={styles.toolbar}>
        {onSearchChange ? (
          <>
            <span className={styles.toolbarLabel}>Zoeken</span>
            <input
              type="search"
              className={`${styles.input} ${styles.toolbarSearch}`}
              value={search ?? ""}
              placeholder={searchPlaceholder}
              onChange={(event) => onSearchChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") onApply?.();
              }}
            />
          </>
        ) : null}
        {onApply ? (
          <button type="button" className={styles.applyButton} onClick={onApply}>
            Toepassen
          </button>
        ) : null}
        {onReset ? (
          <button type="button" className={styles.outlineButton} onClick={onReset}>
            Herstellen
          </button>
        ) : null}
        {toolbarExtra}
        <span className={styles.toolbarSpacer} />
        {hasPanel ? (
          <button
            type="button"
            className={styles.toggle}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? "Filters verbergen" : "Filters tonen"}
            <span className={`${styles.chevron} ${open ? "" : styles.chevronDown}`} />
          </button>
        ) : null}
      </div>

      {hasPanel && open ? (
        <div
          className={styles.panel}
          style={{ "--filter-columns": columnCount } as CSSProperties}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              (event.target as HTMLElement).tagName === "INPUT"
            ) {
              onApply?.();
            }
          }}
        >
          {children}
        </div>
      ) : null}
    </>
  );
}

export function FilterColumn({ children }: { children: ReactNode }) {
  return <div className={styles.panelColumn}>{children}</div>;
}

export function FilterField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      <div className={styles.fieldControl}>{children}</div>
    </div>
  );
}

/** Tekstveld met vergrootglas, zoals de opzoekvelden in Exact. */
export type LookupOption = {
  /** Wat in het veld komt bij kiezen. */
  value: string;
  /** Wat in de lijst getoond wordt (standaard value). */
  label?: string;
  /** Extra tekst rechts of eronder, bijv. een nummer. */
  detail?: string;
};

/** Komen alle woorden uit de zoekterm voor in de tekst? "j.r sc" vindt "J.R Schoenmode". */
export function matchesWords(text: string, query: string) {
  const haystack = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

type FilterLookupProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  value: string;
  onValueChange: (value: string) => void;
  /** Suggesties die verschijnen zodra je typt. */
  options?: LookupOption[];
  maxOptions?: number;
};

/** Tekstveld met vergrootglas en suggestielijst, zoals de opzoekvelden in Exact. */
export function FilterLookup({
  value,
  onValueChange,
  options,
  maxOptions = 12,
  ...props
}: FilterLookupProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const matches = useMemo(() => {
    if (!options || !value.trim()) return [];
    return options
      .filter((option) =>
        matchesWords(
          `${option.label ?? option.value} ${option.detail ?? ""} ${option.value}`,
          value,
        ),
      )
      .slice(0, maxOptions);
  }, [options, value, maxOptions]);

  const showList =
    open &&
    matches.length > 0 &&
    !(matches.length === 1 && matches[0].value === value);

  function choose(option: LookupOption) {
    onValueChange(option.value);
    setOpen(false);
  }

  return (
    <span className={styles.lookup}>
      <input
        {...props}
        type="text"
        autoComplete="off"
        className={styles.input}
        value={value}
        role={options ? "combobox" : undefined}
        aria-expanded={options ? showList : undefined}
        onChange={(event) => {
          onValueChange(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (!showList) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((index) => Math.min(index + 1, matches.length - 1));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((index) => Math.max(index - 1, 0));
          } else if (event.key === "Enter") {
            // Kies de suggestie; nog niet meteen toepassen.
            event.preventDefault();
            event.stopPropagation();
            choose(matches[Math.min(active, matches.length - 1)]);
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      <span className={styles.lookupIcon} aria-hidden />
      {showList ? (
        <ul className={styles.suggestions} role="listbox">
          {matches.map((option, index) => (
            <li
              key={`${option.value}-${index}`}
              role="option"
              aria-selected={index === active}
              className={`${styles.suggestion} ${index === active ? styles.suggestionActive : ""}`}
              onMouseDown={(event) => {
                // mousedown i.p.v. click, zodat het veld niet eerst focus verliest
                event.preventDefault();
                choose(option);
              }}
              onMouseEnter={() => setActive(index)}
            >
              <span>{option.label ?? option.value}</span>
              {option.detail ? (
                <span className={styles.suggestionDetail}>{option.detail}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </span>
  );
}

export function FilterInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={styles.input} />;
}

export function FilterSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={styles.select} />;
}

export function FilterCheck({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={styles.check}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

/** Rij vinkjes voor een lijst waarden (bijv. statussen). */
export function FilterChecks<V extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly V[];
  value: readonly V[];
  onChange: (value: V[]) => void;
}) {
  return (
    <>
      {options.map((option) => (
        <FilterCheck
          key={option}
          label={option}
          checked={value.includes(option)}
          onChange={(checked) =>
            onChange(
              checked
                ? [...value, option]
                : value.filter((item) => item !== option),
            )
          }
        />
      ))}
    </>
  );
}

export type DatePeriod =
  | ""
  | "vandaag"
  | "week"
  | "maand"
  | "kwartaal"
  | "jaar"
  | "vorig-jaar";

const PERIOD_LABELS: Record<DatePeriod, string> = {
  "": "<Traject>",
  vandaag: "Vandaag",
  week: "Deze week",
  maand: "Deze maand",
  kwartaal: "Dit kwartaal",
  jaar: "Dit jaar",
  "vorig-jaar": "Vorig jaar",
};

function iso(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function periodRange(period: DatePeriod): [string, string] {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (period) {
    case "vandaag":
      return [iso(now), iso(now)];
    case "week": {
      const start = new Date(now);
      start.setDate(now.getDate() - ((now.getDay() + 6) % 7));
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      return [iso(start), iso(end)];
    }
    case "maand":
      return [iso(new Date(y, m, 1)), iso(new Date(y, m + 1, 0))];
    case "kwartaal": {
      const q = Math.floor(m / 3) * 3;
      return [iso(new Date(y, q, 1)), iso(new Date(y, q + 3, 0))];
    }
    case "jaar":
      return [`${y}-01-01`, `${y}-12-31`];
    case "vorig-jaar":
      return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    default:
      return ["", ""];
  }
}

export type DateRangeValue = { from: string; to: string };

/** "<Traject>" plus twee datumvelden. */
export function FilterDateRange({
  value,
  onChange,
}: {
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
}) {
  const [period, setPeriod] = useState<DatePeriod>("");
  // Na "Herstellen" (leeg bereik) ook de keuzelijst terugzetten.
  if (period && !value.from && !value.to) {
    setPeriod("");
  }

  return (
    <span className={styles.dateRange}>
      <select
        className={styles.select}
        value={period}
        onChange={(event) => {
          const next = event.target.value as DatePeriod;
          setPeriod(next);
          const [from, to] = periodRange(next);
          onChange({ from, to });
        }}
      >
        {(Object.keys(PERIOD_LABELS) as DatePeriod[]).map((key) => (
          <option key={key} value={key}>
            {PERIOD_LABELS[key]}
          </option>
        ))}
      </select>
      <input
        type="date"
        className={styles.input}
        value={value.from}
        onChange={(event) => {
          setPeriod("");
          onChange({ ...value, from: event.target.value });
        }}
      />
      <span className={styles.dateDash}>-</span>
      <input
        type="date"
        className={styles.input}
        value={value.to}
        onChange={(event) => {
          setPeriod("");
          onChange({ ...value, to: event.target.value });
        }}
      />
    </span>
  );
}

/** Valt een ISO-datum (yyyy-mm-dd) binnen het bereik? Leeg bereik = alles. */
export function inDateRange(date: string | null | undefined, range: DateRangeValue) {
  if (!range.from && !range.to) return true;
  if (!date) return false;
  const day = date.slice(0, 10);
  if (range.from && day < range.from) return false;
  if (range.to && day > range.to) return false;
  return true;
}

/* ------------------------------------------------------------------ */
/* Status als bolletje met tekst                                        */
/* ------------------------------------------------------------------ */

export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";

export function StatusDot({
  label,
  tone = "neutral",
}: {
  label: ReactNode;
  tone?: StatusTone;
}) {
  return (
    <span className={styles.status}>
      <span className={`${styles.dot} ${styles[`dot-${tone}`]}`} aria-hidden />
      {label}
    </span>
  );
}

/** Detailicoon per regel. */
export function DetailLink({
  href,
  onClick,
  label = "Details",
}: {
  href?: string;
  onClick?: () => void;
  label?: string;
}) {
  if (href) {
    return (
      <Link
        href={href}
        className={styles.detailIcon}
        aria-label={label}
        title={label}
        onClick={(event) => event.stopPropagation()}
      />
    );
  }
  return (
    <button
      type="button"
      className={styles.detailIcon}
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick?.();
      }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Tabel met sorteren, totaalregel en paginering                        */
/* ------------------------------------------------------------------ */

export type SortDirection = "asc" | "desc";
export type SortState = { key: string; direction: SortDirection };

function subscribeStoredSort(callback: () => void) {
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}

function readStoredSort(key: string) {
  try {
    return window.localStorage.getItem(`stitch-list-sort:${key}`);
  } catch {
    return null;
  }
}

function parseStoredSort(value: string | null): SortState | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<SortState>;
    if (typeof parsed.key === "string" && (parsed.direction === "asc" || parsed.direction === "desc")) {
      return { key: parsed.key, direction: parsed.direction };
    }
  } catch {
    // Onleesbaar: standaardsortering.
  }
  return null;
}
type SortValue = string | number | null | undefined;

export type ListColumn<T> = {
  key: string;
  header: ReactNode;
  align?: "left" | "right" | "center";
  render: (row: T) => ReactNode;
  /** Geef een waarde op om de kolom sorteerbaar te maken. */
  sortValue?: (row: T) => SortValue;
  /** Waarde in de vetgedrukte totaalregel (berekend over alle gefilterde regels). */
  total?: (rows: T[]) => ReactNode;
  /** Smalle kolom (iconen, vinkjes). */
  narrow?: boolean;
};

function compare(a: SortValue, b: SortValue) {
  const emptyA = a === null || a === undefined || a === "";
  const emptyB = b === null || b === undefined || b === "";
  if (emptyA && emptyB) return 0;
  if (emptyA) return 1;
  if (emptyB) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "nl", {
    numeric: true,
    sensitivity: "base",
  });
}

type DataListProps<T> = {
  rows: T[];
  columns: ListColumn<T>[];
  getRowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  defaultSort?: SortState;
  /** Gecontroleerde sortering (als de pagina zelf sorteert). */
  sort?: SortState | null;
  onSortChange?: (sort: SortState) => void;
  /** Onthoudt de gekozen sortering in deze browser onder deze sleutel. */
  sortStorageKey?: string;
  /** Vinkjeskolom om regels te selecteren. */
  selection?: {
    selected: ReadonlySet<string> | readonly string[];
    onChange: (keys: string[]) => void;
  };
  totalLabel?: string;
  emptyMessage?: ReactNode;
  footerLeft?: ReactNode;
  pageSizeOptions?: number[];
  defaultPageSize?: number;
  resultLabel?: (count: number) => string;
};

export function DataList<T>({
  rows,
  columns,
  getRowKey,
  onRowClick,
  defaultSort,
  sort: controlledSort,
  onSortChange,
  sortStorageKey,
  selection,
  totalLabel = "Totaal",
  emptyMessage = "Geen resultaten gevonden.",
  footerLeft,
  pageSizeOptions = [25, 50, 100, 250],
  defaultPageSize = 250,
  resultLabel = (count) => `${count} ${count === 1 ? "resultaat" : "resultaten"}`,
}: DataListProps<T>) {
  const [chosenSort, setInnerSort] = useState<SortState | null>(null);
  const storedSortText = useSyncExternalStore(
    subscribeStoredSort,
    () => (sortStorageKey ? readStoredSort(sortStorageKey) : null),
    () => null,
  );
  const storedSort = useMemo(() => parseStoredSort(storedSortText), [storedSortText]);
  const innerSort = chosenSort ?? storedSort ?? defaultSort ?? null;
  const sort = controlledSort !== undefined ? controlledSort : innerSort;
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [page, setPage] = useState(0);

  const sortedRows = useMemo(() => {
    if (!sort || onSortChange) return rows;
    const column = columns.find((item) => item.key === sort.key);
    if (!column?.sortValue) return rows;
    const factor = sort.direction === "asc" ? 1 : -1;
    const getValue = column.sortValue;
    const isEmpty = (value: SortValue) =>
      value === null || value === undefined || value === "";
    // Lege waarden altijd onderaan, ongeacht de sorteerrichting.
    return [...rows].sort((a, b) => {
      const va = getValue(a);
      const vb = getValue(b);
      if (isEmpty(va) || isEmpty(vb)) return compare(va, vb);
      return compare(va, vb) * factor;
    });
  }, [rows, columns, sort, onSortChange]);

  const pageCount = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const visibleRows = sortedRows.slice(
    currentPage * pageSize,
    currentPage * pageSize + pageSize,
  );

  // Terug naar pagina 1 zodra de (gefilterde) regels veranderen.
  const [rowsSeen, setRowsSeen] = useState(rows);
  if (rowsSeen !== rows) {
    setRowsSeen(rows);
    setPage(0);
  }

  const hasTotals = columns.some((column) => column.total);
  const selectedKeys = useMemo(
    () => new Set(selection ? Array.from(selection.selected) : []),
    [selection],
  );
  const allVisibleSelected =
    visibleRows.length > 0 &&
    visibleRows.every((row) => selectedKeys.has(getRowKey(row)));

  function toggleSort(column: ListColumn<T>) {
    if (!column.sortValue && !onSortChange) return;
    const next: SortState =
      sort?.key === column.key
        ? { key: column.key, direction: sort.direction === "asc" ? "desc" : "asc" }
        : { key: column.key, direction: "asc" };
    if (onSortChange) onSortChange(next);
    else setInnerSort(next);
    if (sortStorageKey) {
      try {
        window.localStorage.setItem(`stitch-list-sort:${sortStorageKey}`, JSON.stringify(next));
      } catch {
        // Opslaan niet mogelijk: dan alleen voor deze keer.
      }
    }
  }

  function alignClass(column: ListColumn<T>) {
    if (column.align === "right") return styles.right;
    if (column.align === "center") return styles.center;
    return "";
  }

  const firstTotalIndex = columns.findIndex((column) => column.total);

  return (
    <>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              {selection ? (
                <th className={styles.narrow}>
                  <input
                    type="checkbox"
                    aria-label="Alles selecteren"
                    checked={allVisibleSelected}
                    onChange={(event) => {
                      const keys = new Set(selectedKeys);
                      for (const row of visibleRows) {
                        if (event.target.checked) keys.add(getRowKey(row));
                        else keys.delete(getRowKey(row));
                      }
                      selection.onChange(Array.from(keys));
                    }}
                  />
                </th>
              ) : null}
              {columns.map((column) => {
                const sortable = Boolean(column.sortValue);
                const active = sort?.key === column.key;
                return (
                  <th
                    key={column.key}
                    className={`${alignClass(column)} ${column.narrow ? styles.narrow : ""}`}
                    aria-sort={
                      active
                        ? sort?.direction === "asc"
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                  >
                    {sortable ? (
                      <button
                        type="button"
                        className={styles.sortButton}
                        onClick={() => toggleSort(column)}
                      >
                        {column.header}
                        {active ? (
                          <span className={styles.sortArrow}>
                            {sort?.direction === "asc" ? "▲" : "▼"}
                          </span>
                        ) : null}
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {visibleRows.map((row) => {
              const key = getRowKey(row);
              return (
                <tr
                  key={key}
                  className={onRowClick ? styles.clickable : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  {selection ? (
                    <td className={styles.narrow} onClick={(event) => event.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label="Regel selecteren"
                        checked={selectedKeys.has(key)}
                        onChange={(event) => {
                          const keys = new Set(selectedKeys);
                          if (event.target.checked) keys.add(key);
                          else keys.delete(key);
                          selection.onChange(Array.from(keys));
                        }}
                      />
                    </td>
                  ) : null}
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={`${alignClass(column)} ${column.narrow ? styles.narrow : ""}`}
                    >
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
              );
            })}

            {hasTotals && sortedRows.length > 0 ? (
              <tr className={styles.totalRow}>
                {selection ? <td /> : null}
                {columns.map((column, index) => (
                  <td key={column.key} className={alignClass(column)}>
                    {column.total
                      ? column.total(sortedRows)
                      : index === 0 && firstTotalIndex !== 0
                        ? totalLabel
                        : null}
                  </td>
                ))}
              </tr>
            ) : null}
          </tbody>
        </table>

        {sortedRows.length === 0 ? (
          <div className={styles.empty}>{emptyMessage}</div>
        ) : null}
      </div>

      <div className={styles.footer}>
        <div className={styles.footerLeft}>{footerLeft}</div>
        <div className={styles.footerRight}>
          <span>{resultLabel(sortedRows.length)}</span>
          {pageCount > 1 ? (
            <span className={styles.pager}>
              <button
                type="button"
                className={styles.pagerButton}
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
                aria-label="Vorige pagina"
              >
                ‹
              </button>
              <span>
                {currentPage + 1} / {pageCount}
              </span>
              <button
                type="button"
                className={styles.pagerButton}
                disabled={currentPage >= pageCount - 1}
                onClick={() => setPage(currentPage + 1)}
                aria-label="Volgende pagina"
              >
                ›
              </button>
            </span>
          ) : null}
          <select
            className={styles.select}
            value={pageSize}
            onChange={(event) => {
              setPageSize(Number(event.target.value));
              setPage(0);
            }}
            aria-label="Aantal per pagina"
          >
            {pageSizeOptions.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
          <span>Per pagina</span>
        </div>
      </div>
    </>
  );
}

/** Omlijnde knop, bijv. voor een gekoppelde lijst onderaan. */
export function ListLinkButton({
  href,
  onClick,
  children,
}: {
  href?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  if (href) {
    return (
      <Link href={href} className={styles.outlineButton}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" className={styles.outlineButton} onClick={onClick}>
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Opmaak                                                               */
/* ------------------------------------------------------------------ */

const amountFormat = new Intl.NumberFormat("nl-NL", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Bedrag zoals Exact: 4.263,22 (zonder valutateken). */
export function formatAmount(value: number) {
  return amountFormat.format(value || 0);
}

/** Datum als 08-01-2027. */
export function formatListDate(value: string | null | undefined) {
  if (!value) return "";
  const [y, m, d] = value.slice(0, 10).split("-");
  if (!y || !m || !d) return value;
  return `${d}-${m}-${y}`;
}

export function sumBy<T>(rows: T[], get: (row: T) => number) {
  return rows.reduce((total, row) => total + (get(row) || 0), 0);
}

/* ================================================================== */
/* Detailscherm                                                        */
/* ================================================================== */

/** Klassen voor knoppen, bijv. om door te geven aan bestaande knopcomponenten. */
export const exactButton = {
  primary: styles.actionPrimary,
  outline: styles.actionButton,
  danger: styles.actionDanger,
};

export function DetailHeader({
  breadcrumb,
  title,
  backHref,
  onBack,
  actions,
}: {
  breadcrumb: { label: string; href?: string; onClick?: () => void }[];
  title: ReactNode;
  backHref?: string;
  /** In plaats van backHref: terug binnen dezelfde pagina. */
  onBack?: () => void;
  actions?: ReactNode;
}) {
  return (
    <div className={styles.detailHeader}>
      <div>
        <div className={styles.breadcrumb}>
          {breadcrumb.map((item, index) => (
            <span key={`${item.label}-${index}`} style={{ display: "contents" }}>
              {index > 0 ? (
                <span className={styles.breadcrumbCurrent}>
                  {index === 1 ? "|" : "›"}
                </span>
              ) : null}
              {item.onClick ? (
                <a
                  href="#"
                  onClick={(event) => {
                    event.preventDefault();
                    item.onClick?.();
                  }}
                >
                  {item.label}
                </a>
              ) : item.href ? (
                <Link href={item.href}>{item.label}</Link>
              ) : (
                <span className={styles.breadcrumbCurrent}>{item.label}</span>
              )}
            </span>
          ))}
        </div>
        <h1 className={styles.detailTitle}>
          {onBack ? (
            <button
              type="button"
              className={styles.back}
              style={{ border: 0, background: "transparent", padding: 0 }}
              aria-label="Terug"
              onClick={onBack}
            >
              ←
            </button>
          ) : (
            <Link href={backHref ?? "/"} className={styles.back} aria-label="Terug">
              ←
            </Link>
          )}
          {title}
        </h1>
      </div>
      {actions ? <div className={styles.detailActions}>{actions}</div> : null}
    </div>
  );
}

export function DetailNotice({
  tone = "info",
  children,
  action,
}: {
  tone?: "info" | "warning" | "danger" | "success";
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={`${styles.notice} ${tone !== "info" ? styles[`notice-${tone}`] : ""}`}>
      <div className={styles.noticeRow}>
        <div>{children}</div>
        {action}
      </div>
    </div>
  );
}

/** Groep secties die als één blok op elkaar aansluiten. */
export function DetailSections({ children }: { children: ReactNode }) {
  return <div className={styles.sectionGroup}>{children}</div>;
}

export function DetailSection({
  title,
  children,
  defaultOpen = true,
}: {
  title?: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const columnCount = Math.max(1, Children.count(children));
  return (
    <section className={styles.section}>
      <div className={styles.sectionHead}>
        {title ? <span>{title}</span> : null}
        <button
          type="button"
          className={styles.sectionToggle}
          aria-label={open ? "Inklappen" : "Uitklappen"}
          onClick={() => setOpen((value) => !value)}
        >
          <span className={`${styles.chevron} ${open ? "" : styles.chevronDown}`} />
        </button>
      </div>
      {open ? (
        <div
          className={styles.sectionBody}
          style={{ "--detail-columns": columnCount } as CSSProperties}
        >
          {children}
        </div>
      ) : null}
    </section>
  );
}

export function DetailColumn({ children }: { children: ReactNode }) {
  return <div className={styles.detailColumn}>{children}</div>;
}

export function DetailField({
  label,
  children,
  boxed = false,
}: {
  label: string;
  children: ReactNode;
  /** Toon de waarde in een kader, zoals een (alleen-lezen) invoerveld. */
  boxed?: boolean;
}) {
  return (
    <div className={styles.detailField}>
      <span className={styles.detailLabel}>{label}</span>
      <span className={styles.detailValue}>
        {boxed ? <span className={styles.detailValueBox}>{children}</span> : children}
      </span>
    </div>
  );
}

export function DetailLines({ lines }: { lines: (ReactNode | null | undefined | false)[] }) {
  const visible = lines.filter(Boolean);
  if (visible.length === 0) return <span className={styles.detailMuted}>—</span>;
  return (
    <span className={styles.addressLines}>
      {visible.map((line, index) => (
        <span key={index}>{line}</span>
      ))}
    </span>
  );
}

export function DetailLinkText({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={styles.detailLink}>
      {children}
    </Link>
  );
}

/** Kaart om een regeltabel (zoals orderregels). Gebruik met een eigen <table> of DataList. */
export function LinesCard({ children }: { children: ReactNode }) {
  return <div className={styles.linesCard}>{children}</div>;
}

/** Klassen voor een eigen tabel in Exact-stijl. */
export const exactTable = {
  wrap: styles.tableWrap,
  table: styles.table,
  right: styles.right,
  center: styles.center,
  total: styles.totalRow,
};

export function TotalsPanel({
  rows,
}: {
  rows: { label: ReactNode; value: ReactNode; grand?: boolean }[];
}) {
  return (
    <div className={styles.linesFooter}>
      <div className={styles.totalsPanel}>
        {rows.map((row, index) => (
          <div
            key={index}
            className={`${styles.totalsRow} ${row.grand ? styles.totalsGrand : ""}`}
          >
            <span className={styles.totalsLabel}>{row.label}</span>
            <span>{row.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function NotesBox({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.notesBox}>
      <h2>{title}</h2>
      <p>{children}</p>
    </section>
  );
}

/* ================================================================== */
/* Filters die pas na "Toepassen" gelden                               */
/* ================================================================== */

/**
 * Houdt ingevulde (concept) filters en toegepaste filters apart.
 * `draft` koppel je aan de velden, `applied` gebruik je om te filteren.
 */
export function useAppliedFilters<F extends Record<string, unknown>>(defaults: F) {
  const [draft, setDraft] = useState<F>(defaults);
  const [applied, setApplied] = useState<F>(defaults);

  function update<K extends keyof F>(key: K, value: F[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  return {
    draft,
    applied,
    update,
    setDraft,
    apply: () => setApplied(draft),
    reset: () => {
      setDraft(defaults);
      setApplied(defaults);
    },
  };
}

/** Unieke, gesorteerde suggesties voor een opzoekveld. */
export function uniqueOptions(items: (LookupOption | null | undefined | false | "")[]) {
  const map = new Map<string, LookupOption>();
  for (const item of items) {
    if (item && item.value && !map.has(item.value)) map.set(item.value, item);
  }
  return Array.from(map.values()).sort((a, b) =>
    (a.label ?? a.value).localeCompare(b.label ?? b.value, "nl"),
  );
}

/** Downloadt regels als CSV (puntkomma, Excel-vriendelijk). */
export function downloadCsv(
  fileName: string,
  header: string[],
  rows: (string | number | null | undefined)[][],
) {
  const lines = [header, ...rows].map((row) =>
    row.map((value) => `"${String(value ?? "").replaceAll('"', '""')}"`).join(";"),
  );
  const blob = new Blob([`\uFEFF${lines.join("\n")}`], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Klassen voor invoervelden op bewerkschermen. */
export const exactForm = {
  control: styles.formControl,
  linesToolbar: styles.linesToolbar,
  quantity: styles.quantityInput,
};
