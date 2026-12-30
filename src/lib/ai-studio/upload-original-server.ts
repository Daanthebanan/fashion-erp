import sharp from "sharp";

/** Langste zijde waarop een eigen upload wordt omgekleurd; ruim boven het AI-resultaat. */
export const MAX_RECOLOR_SIZE = 2048;

/**
 * Zet een eigen upload klaar voor het beeldmodel: rechtop volgens de
 * camerastand, zoals de browser hem in het voorbeeld toont, en niet groter dan nodig.
 */
export function prepareUploadedOriginal(image: Buffer) {
  return sharp(image)
    .rotate()
    .resize(MAX_RECOLOR_SIZE, MAX_RECOLOR_SIZE, {
      fit: "inside",
      withoutEnlargement: true,
    })
    .png()
    .toBuffer();
}
