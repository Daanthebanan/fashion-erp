/**
 * Groepeert stamgegevens (zoals kleuren) per codereeks: het eerste cijfer
 * van de code. De indeling komt volledig uit de codes zelf, dus een nieuwe
 * of gewijzigde code valt vanzelf in de juiste (eventueel nieuwe) groep.
 */
type GroupableItem = {
  code: string;
  name: string;
};

export type ItemGroup<T extends GroupableItem = GroupableItem> = {
  key: string;
  label: string;
  items: T[];
};

function compareCodes(left: string, right: string) {
  return left.localeCompare(right, "nl", { numeric: true, sensitivity: "base" });
}

export function seriesKey(code: string) {
  const trimmed = code.trim();
  if (!trimmed) return "~geen";
  return /^\d/.test(trimmed) ? trimmed[0] : "~overig";
}

// Cijferreeksen 0-9 eerst, daarna overige codes, als laatste zonder code.
function groupRank(key: string) {
  if (key === "~overig") return 10;
  if (key === "~geen") return 11;
  return Number(key);
}

export function groupItemsByCode<T extends GroupableItem>(
  items: T[],
  allItems: T[],
): ItemGroup<T>[] {
  const groups = new Map<string, T[]>();

  for (const item of items) {
    const key = seriesKey(item.code);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  return [...groups.entries()]
    .sort(([left], [right]) => groupRank(left) - groupRank(right))
    .map(([key, groupItems]) => {
      const sorted = [...groupItems].sort(
        (left, right) =>
          compareCodes(left.code, right.code) ||
          left.name.localeCompare(right.name, "nl"),
      );

      if (key === "~geen") return { key, label: "Zonder code", items: sorted };
      if (key === "~overig") return { key, label: "Overige codes", items: sorted };

      // De kop toont de basiskleur van de reeks (laagste code), ook tijdens zoeken.
      const base = allItems
        .filter((item) => seriesKey(item.code) === key)
        .sort((left, right) => compareCodes(left.code, right.code))[0];

      return {
        key,
        label: `Reeks ${key}x · ${base?.name ?? sorted[0].name}`,
        items: sorted,
      };
    });
}

/**
 * Groepeert op een gekozen soort (bijv. Tops, Knitwear). De volgorde van de
 * groepen volgt de opgegeven lijst; items zonder (bekende) soort komen in
 * "Zonder categorie" achteraan, zodat er niets wegvalt.
 */
export function groupItemsByOption<T extends GroupableItem & { group?: string }>(
  items: T[],
  options: string[],
): ItemGroup<T>[] {
  const groups = new Map<string, T[]>();

  for (const item of items) {
    const key = item.group && options.includes(item.group) ? item.group : "~geen";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  const rank = (key: string) =>
    key === "~geen" ? options.length : options.indexOf(key);

  return [...groups.entries()]
    .sort(([left], [right]) => rank(left) - rank(right))
    .map(([key, groupItems]) => ({
      key,
      label: key === "~geen" ? "Zonder categorie" : key,
      items: [...groupItems].sort(
        (left, right) =>
          compareCodes(left.code, right.code) ||
          left.name.localeCompare(right.name, "nl"),
      ),
    }));
}
