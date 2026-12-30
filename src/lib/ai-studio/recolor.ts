/**
 * Kleurt een packshot om in de browser. Licht en schaduw van de stof blijven
 * staan; het midden van het kledingstuk krijgt exact de gekozen kleur.
 * Gerekend in OKLab, zodat licht en donker er net zo uitzien als het oog verwacht.
 */

type Lab = [lightness: number, a: number, b: number];

export type GarmentAnalysis = {
  width: number;
  height: number;
  /** Oorspronkelijke RGBA-pixels. */
  pixels: Uint8ClampedArray;
  /** 1 = kledingstuk, 0 = achtergrond. */
  mask: Uint8Array;
  lab: Float32Array;
  /** De kleur die het meest op het kledingstuk voorkomt. */
  reference: Lab;
  /** false: een vloer, muur of model op de foto; die zou dan meekleuren. */
  isolated: boolean;
};

export type RecolorSettings = {
  hex: string;
  /** Licht en schaduw van de stof, in procenten; 100 = zoals op de foto. */
  depth: number;
  /** Hoeveel er meekleurt (0-100); 100 = alles, ook details in een andere kleur. */
  reach: number;
};

export const DEFAULT_DEPTH = 100;
export const DEFAULT_REACH = 40;

const LINEAR = Float32Array.from({ length: 256 }, (_, value) => {
  const channel = value / 255;
  return channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4;
});

const GAMMA_STEPS = 4095;
const GAMMA = Uint8ClampedArray.from({ length: GAMMA_STEPS + 1 }, (_, step) => {
  const channel = step / GAMMA_STEPS;
  return Math.round(
    255 *
      (channel <= 0.0031308
        ? channel * 12.92
        : 1.055 * channel ** (1 / 2.4) - 0.055),
  );
});

function gamma(linear: number) {
  return GAMMA[
    Math.round(Math.min(1, Math.max(0, linear)) * GAMMA_STEPS)
  ];
}

function rgbToLab(red: number, green: number, blue: number): Lab {
  const r = LINEAR[red];
  const g = LINEAR[green];
  const b = LINEAR[blue];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function writeLab(
  target: Uint8ClampedArray,
  index: number,
  lightness: number,
  a: number,
  b: number,
) {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  target[index] = gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  target[index + 1] = gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  target[index + 2] = gamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
}

/** "1F3A5F", "#1f3a5f" en "#abc" worden "#1f3a5f" en "#aabbcc"; anders null. */
export function normalizeHex(value: string) {
  const digits = value.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(digits)) {
    return `#${[...digits].map((digit) => digit + digit).join("")}`;
  }
  return /^[0-9a-f]{6}$/.test(digits) ? `#${digits}` : null;
}

function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt((normalizeHex(hex) ?? "#000000").slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

function rgbToHex(channels: ArrayLike<number>) {
  return `#${[channels[0], channels[1], channels[2]]
    .map((channel) => Math.round(channel).toString(16).padStart(2, "0"))
    .join("")}`;
}

export type Hsl = { hue: number; saturation: number; lightness: number };

export function hexToHsl(hex: string): Hsl {
  const [r, g, b] = hexToRgb(hex).map((channel) => channel / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const range = max - min;
  const lightness = (max + min) / 2;
  let hue = 0;
  if (range > 0) {
    if (max === r) hue = ((g - b) / range + 6) % 6;
    else if (max === g) hue = (b - r) / range + 2;
    else hue = (r - g) / range + 4;
  }
  return {
    hue: hue * 60,
    saturation: range === 0 ? 0 : (range / (1 - Math.abs(2 * lightness - 1))) * 100,
    lightness: lightness * 100,
  };
}

export function hslToHex({ hue, saturation, lightness }: Hsl) {
  const s = saturation / 100;
  const l = lightness / 100;
  const amplitude = s * Math.min(l, 1 - l);
  return rgbToHex(
    [0, 8, 4].map((offset) => {
      const k = (offset + hue / 30) % 12;
      return 255 * (l - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
    }),
  );
}

/** Tinten van licht naar donker rond de gekozen kleur. */
export function colorShades(hex: string) {
  const [lightness, a, b] = rgbToLab(...hexToRgb(hex));
  return [0.18, 0.12, 0.06, 0, -0.06, -0.12, -0.18].map((step) => {
    if (step === 0) return normalizeHex(hex) ?? hex;
    const rgb = new Uint8ClampedArray(3);
    writeLab(rgb, 0, Math.min(0.99, Math.max(0.08, lightness + step)), a, b);
    return rgbToHex(rgb);
  });
}

/** Verschil tussen twee kleuren; onder ongeveer 0,02 zie je het nauwelijks. */
export function colorDistance(first: string, second: string) {
  const one = rgbToLab(...hexToRgb(first));
  const two = rgbToLab(...hexToRgb(second));
  return Math.hypot(one[0] - two[0], one[1] - two[1], one[2] - two[2]);
}

/** Witte achtergrond: alles wat vanaf de rand aaneengesloten bijna wit is. */
function removeWhiteBackground(
  pixels: Uint8ClampedArray,
  mask: Uint8Array,
  width: number,
  height: number,
) {
  const queue = new Int32Array(width * height);
  let end = 0;
  const visit = (pixel: number) => {
    const index = pixel * 4;
    if (
      mask[pixel] === 1 &&
      Math.min(pixels[index], pixels[index + 1], pixels[index + 2]) > 243
    ) {
      mask[pixel] = 0;
      queue[end++] = pixel;
    }
  };
  for (let x = 0; x < width; x += 1) {
    visit(x);
    visit((height - 1) * width + x);
  }
  for (let y = 0; y < height; y += 1) {
    visit(y * width);
    visit(y * width + width - 1);
  }
  for (let start = 0; start < end; start += 1) {
    const pixel = queue[start];
    const x = pixel % width;
    if (x > 0) visit(pixel - 1);
    if (x < width - 1) visit(pixel + 1);
    if (pixel >= width) visit(pixel - width);
    if (pixel < width * (height - 1)) visit(pixel + width);
  }
}

/** Bij een losstaand kledingstuk raakt hooguit een deel de rand van de foto. */
const MAX_EDGE_SHARE = 0.4;

function isIsolated(mask: Uint8Array, width: number, height: number) {
  let covered = 0;
  for (let x = 0; x < width; x += 1) {
    covered += mask[x] + mask[(height - 1) * width + x];
  }
  for (let y = 0; y < height; y += 1) {
    covered += mask[y * width] + mask[y * width + width - 1];
  }
  return covered <= 2 * (width + height) * MAX_EDGE_SHARE;
}

const BINS = 1024;

function median(histogram: Uint32Array, total: number, from: number, to: number) {
  let seen = 0;
  for (let bin = 0; bin < BINS; bin += 1) {
    seen += histogram[bin];
    if (seen * 2 >= total) return from + ((bin + 0.5) / BINS) * (to - from);
  }
  return from;
}

export function analyzeGarment(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): GarmentAnalysis {
  const count = width * height;
  const mask = new Uint8Array(count);
  const lab = new Float32Array(count * 3);
  let transparent = 0;

  for (let pixel = 0; pixel < count; pixel += 1) {
    const alpha = pixels[pixel * 4 + 3];
    if (alpha < 16) transparent += 1;
    else mask[pixel] = 1;
  }
  if (transparent < count * 0.02) {
    removeWhiteBackground(pixels, mask, width, height);
  }

  const histograms = [0, 1, 2].map(() => new Uint32Array(BINS));
  const bin = (value: number, from: number, to: number) =>
    Math.min(BINS - 1, Math.max(0, Math.floor(((value - from) / (to - from)) * BINS)));
  let total = 0;

  for (let pixel = 0; pixel < count; pixel += 1) {
    if (mask[pixel] === 0) continue;
    const index = pixel * 4;
    const color = rgbToLab(pixels[index], pixels[index + 1], pixels[index + 2]);
    lab.set(color, pixel * 3);
    // Halfdoorzichtige randen en schaduw tellen niet mee voor de stofkleur.
    if (pixels[index + 3] < 250) continue;
    histograms[0][bin(color[0], 0, 1)] += 1;
    histograms[1][bin(color[1], -0.4, 0.4)] += 1;
    histograms[2][bin(color[2], -0.4, 0.4)] += 1;
    total += 1;
  }

  if (total === 0) throw new Error("Op deze foto is geen kledingstuk gevonden.");

  return {
    width,
    height,
    pixels,
    mask,
    lab,
    isolated: isIsolated(mask, width, height),
    reference: [
      median(histograms[0], total, 0, 1),
      median(histograms[1], total, -0.4, 0.4),
      median(histograms[2], total, -0.4, 0.4),
    ],
  };
}

export function garmentHex(analysis: GarmentAnalysis) {
  const rgb = new Uint8ClampedArray(3);
  writeLab(rgb, 0, ...analysis.reference);
  return rgbToHex(rgb);
}

export function recolorGarment(
  { pixels, mask, lab, reference }: GarmentAnalysis,
  { hex, depth, reach }: RecolorSettings,
) {
  const result = new Uint8ClampedArray(pixels);
  const [targetL, targetA, targetB] = rgbToLab(...hexToRgb(hex));
  const light = Math.min(0.995, Math.max(0.04, targetL));
  const strength = depth / 100;
  const limit = reach >= 100 ? Number.POSITIVE_INFINITY : 0.05 + (reach / 100) * 0.55;

  for (let pixel = 0; pixel < mask.length; pixel += 1) {
    if (mask[pixel] === 0) continue;
    const L = lab[pixel * 3];
    const a = lab[pixel * 3 + 1];
    const b = lab[pixel * 3 + 2];
    const difference = L - reference[0];

    // Knopen, labels en prints die duidelijk afwijken van de stof blijven staan.
    const distance = Math.hypot(
      (a - reference[1]) * 2,
      (b - reference[2]) * 2,
      difference * 0.6,
    );
    const edge = Math.min(1, Math.max(0, (distance - limit) / 0.1));
    const weight = 1 - edge * edge * (3 - 2 * edge);
    if (weight === 0) continue;

    // Vloeiend naar wit en zwart toe, zodat plooien niet dichtlopen.
    const relief = difference * strength;
    let newL: number;
    let chroma: number;
    if (relief >= 0) {
      newL = light + (1 - light) * (1 - Math.exp(-relief / (1 - light)));
      chroma = 1 - ((newL - light) / (1 - light)) * 0.5;
    } else {
      newL = light * Math.exp(relief / light);
      chroma = (newL / light) ** 0.7;
    }

    writeLab(
      result,
      pixel * 4,
      L + (newL - L) * weight,
      a + (targetA * chroma - a) * weight,
      b + (targetB * chroma - b) * weight,
    );
  }

  return result;
}

/** Kleiner verschil zie je niet; groter dan MAX is geen kleine afwijking meer. */
const MIN_CORRECTION = 0.004;
const MAX_CORRECTION = 0.16;

/**
 * Zet de stof van een gegenereerde foto precies op de gevraagde kleur. Anders
 * dan recolorGarment verandert dit alleen de kleine afwijking van de AI: licht,
 * schaduw en details in een andere kleur blijven zoals ze zijn. Geeft null als
 * er niets te corrigeren is, of als de foto te ver afwijkt om te vertrouwen.
 */
export function correctGarmentColor(
  { pixels, mask, lab, reference }: GarmentAnalysis,
  hex: string,
) {
  const target = rgbToLab(...hexToRgb(hex));
  const shiftA = target[1] - reference[1];
  const shiftB = target[2] - reference[2];
  const difference = Math.hypot(target[0] - reference[0], shiftA, shiftB);
  if (difference < MIN_CORRECTION || difference > MAX_CORRECTION) return null;

  const result = new Uint8ClampedArray(pixels);
  const from = Math.min(0.999, Math.max(0.001, reference[0]));
  const to = Math.min(0.999, Math.max(0.001, target[0]));

  for (let pixel = 0; pixel < mask.length; pixel += 1) {
    if (mask[pixel] === 0) continue;
    const L = lab[pixel * 3];
    const a = lab[pixel * 3 + 1];
    const b = lab[pixel * 3 + 2];
    const distance = Math.hypot(
      (a - reference[1]) * 2,
      (b - reference[2]) * 2,
      (L - reference[0]) * 0.6,
    );
    const edge = Math.min(1, Math.max(0, (distance - 0.2) / 0.15));
    const weight = 1 - edge * edge * (3 - 2 * edge);
    if (weight === 0) continue;

    // Rekt de lichtverdeling op; zwart blijft zwart en wit blijft wit.
    const newL = L <= from ? (L * to) / from : 1 - ((1 - L) * (1 - to)) / (1 - from);
    writeLab(
      result,
      pixel * 4,
      L + (newL - L) * weight,
      a + shiftA * weight,
      b + shiftB * weight,
    );
  }

  return result;
}

const RECOLOR_PRESET = "Kleurvariant";

/** De gekozen kleur staat in de stijlnaam, zodat die in de Bibliotheek terug te zien is. */
export function recolorPreset(hex: string, sourcePreset: string) {
  return `${RECOLOR_PRESET} ${hex} · ${
    sourcePreset.replace(/^Kleurvariant #[0-9a-f]{6} · /, "") ||
    "Transparante achtergrond"
  }`;
}

export function recolorHexFromPreset(presetName: string) {
  return /^Kleurvariant (#[0-9a-f]{6}) /.exec(presetName)?.[1] ?? null;
}

/** De instellingen staan in de bestandsnaam van het kleurvoorbeeld. */
export function recolorFileName({ hex, depth, reach }: RecolorSettings) {
  return `kleur-${hex.slice(1)}-plooien${depth}-details${reach}.png`;
}

export type UsedColor = {
  hex: string;
  /** Ontbreken bij kleurvarianten van voordat ze werden bewaard. */
  depth: number | null;
  reach: number | null;
  colorName: string;
  sides: ("FRONT" | "BACK")[];
  approved: boolean;
  imageUrl: string;
};

/**
 * Kleuren waarin dit artikel al is omgekleurd, elke kleur één keer.
 * Goedgekeurde kleuren eerst; daarbinnen de volgorde van de foto's.
 */
export function usedColors(
  photos: {
    presetName: string;
    sourceFileName: string;
    pose: string;
    colorName: string;
    assetStatus: string;
    resultUrl: string | null;
  }[],
) {
  const used = new Map<string, UsedColor>();

  for (const photo of photos) {
    const hex = recolorHexFromPreset(photo.presetName);
    if (!hex) continue;
    const side = photo.pose === "BACK" ? "BACK" : "FRONT";
    const settings = /-plooien(\d+)-details(\d+)\.png$/.exec(photo.sourceFileName);
    const color = used.get(hex) ?? {
      hex,
      depth: null,
      reach: null,
      colorName: "",
      sides: [],
      approved: false,
      imageUrl: photo.resultUrl ?? "",
    };

    if (settings && color.depth === null) {
      color.depth = Number(settings[1]);
      color.reach = Number(settings[2]);
    }
    color.colorName ||= photo.colorName;
    color.approved ||= photo.assetStatus === "APPROVED";
    if (!color.sides.includes(side)) color.sides.push(side);
    used.set(hex, color);
  }

  return [...used.values()].sort(
    (first, second) => Number(second.approved) - Number(first.approved),
  );
}
