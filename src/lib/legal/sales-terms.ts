/** Een versie van de algemene verkoopvoorwaarden van een bedrijf. */
export type SalesTerms = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
};

/** Alinea's, gescheiden door een lege regel. */
export function salesTermsParagraphs(body: string) {
  return body
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}

/** Kopjes zoals "Artikel 1 Definities". */
export function isSalesTermsHeading(paragraph: string) {
  return /^Artikel\s+\d+/i.test(paragraph);
}
