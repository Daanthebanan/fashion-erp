/** Kleur van een foto. id is de stamkleur en blijft gelijk bij hernoemen. */
export type PhotoColor = { id: string; name: string };

export const NO_COLOR: PhotoColor = { id: "", name: "" };

/** Gelijk aan color_key in de database; leeg = kleur nog niet ingevuld. */
export function photoColorKey(color: PhotoColor) {
  return color.id.trim() || color.name.trim().toLowerCase();
}

/** Vergelijkt kleurnamen zonder hoofdletters, spaties en leestekens. */
export function normalizeColorName(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function sameColorName(first: string, second: string) {
  const normalized = normalizeColorName(first);
  return normalized !== "" && normalized === normalizeColorName(second);
}

/** De kleuren van een artikel met de naam uit de stamgegevens, zonder dubbelen. */
export function resolveArticleColors(names: unknown, masterColors: PhotoColor[]) {
  const colors: PhotoColor[] = [];
  for (const value of Array.isArray(names) ? names : []) {
    const name = String(value ?? "").trim();
    if (!name) continue;
    const color = masterColors.find((master) => sameColorName(master.name, name)) ?? {
      id: "",
      name,
    };
    if (!colors.some((item) => photoColorKey(item) === photoColorKey(color))) {
      colors.push(color);
    }
  }
  return colors;
}

/** Actuele naam bij een vastgelegde kleur; valt terug op de opgeslagen naam. */
export function currentPhotoColor(
  id: unknown,
  name: unknown,
  masterColors: PhotoColor[],
): PhotoColor {
  const colorId = String(id ?? "").trim();
  return {
    id: colorId,
    name:
      (colorId && masterColors.find((master) => master.id === colorId)?.name) ||
      String(name ?? "").trim(),
  };
}
