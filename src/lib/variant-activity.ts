/**
 * Een variant is actief als zijn kleur en maat nog bij het artikel aan staan.
 * Uitgezette kleuren en maten blijven als variant bestaan zolang er orders op
 * staan, maar horen niet meer in de invoerschermen van nieuwe orders.
 * Heeft een artikel (nog) geen kleuren- of matenlijst, dan telt alles als actief.
 */
export function isActiveVariant(
  product: { colors?: string[]; sizes?: string[] },
  variant: { color?: string; size?: string },
) {
  const norm = (value?: string) => (value ?? "").trim().toLowerCase();
  const colors = (product.colors ?? []).map(norm).filter(Boolean);
  const sizes = (product.sizes ?? []).map(norm).filter(Boolean);
  const colorOk = colors.length === 0 || colors.includes(norm(variant.color));
  const sizeOk = sizes.length === 0 || sizes.includes(norm(variant.size));
  return colorOk && sizeOk;
}
