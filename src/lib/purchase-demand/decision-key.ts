/**
 * Productiebeslissingen staan per artikel + kleur, en sinds 21-12-2026 ook
 * per artikel + kleur + maat. Een beslissing voor één maat wordt in de
 * kolom `color` bewaard als "Kleur||Maat", zodat er geen databasewijziging
 * nodig is. Deze helpers houden dat formaat op één plek.
 */
const SEPARATOR = "||";

export function encodeDecisionColor(color: string, size?: string) {
  return size ? `${color}${SEPARATOR}${size}` : color;
}

export function decodeDecisionColor(value: string) {
  const index = value.indexOf(SEPARATOR);
  if (index === -1) return { color: value, size: "" };
  return { color: value.slice(0, index), size: value.slice(index + SEPARATOR.length) };
}
