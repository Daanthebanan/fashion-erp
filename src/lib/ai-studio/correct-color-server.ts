import sharp from "sharp";
import { analyzeGarment, correctGarmentColor } from "./recolor";

/**
 * Corrigeert de kleine kleurafwijking van de AI. De foto is dan al betaald,
 * dus gaat er iets mis, dan houden we de foto zoals de AI hem maakte.
 */
export async function correctGeneratedColor(image: Buffer, hex: string) {
  try {
    const { data, info } = await sharp(image)
      .toColourspace("srgb")
      .ensureAlpha()
      .raw({ depth: "uchar" })
      .toBuffer({ resolveWithObject: true });
    const corrected = correctGarmentColor(
      analyzeGarment(new Uint8ClampedArray(data), info.width, info.height),
      hex,
    );
    if (!corrected) return image;

    return await sharp(Buffer.from(corrected.buffer), {
      raw: { width: info.width, height: info.height, channels: 4 },
    })
      .png()
      .toBuffer();
  } catch (error) {
    console.error("Kleurcorrectie mislukt, de AI-foto blijft ongewijzigd:", error);
    return image;
  }
}
