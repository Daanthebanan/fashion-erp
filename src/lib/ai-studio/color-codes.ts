import { normalizeHex } from "./recolor";

/** Een eigen kleurcode, bijvoorbeeld "Pantone 19-4052 TCX". */
export type ColorCode = { code: string; hex: string };

const STORAGE_KEY = "stitch-ai-color-codes-v1";

function toHex(channels: number[]) {
  return `#${channels
    .map((channel) =>
      Math.round(Math.min(255, Math.max(0, channel)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** CIE Lab (D50), zoals op kleurkaarten en in Pantone Connect. */
function labToHex(lightness: number, a: number, b: number) {
  const fy = (lightness + 16) / 116;
  const expand = (value: number) =>
    value ** 3 > 216 / 24389 ? value ** 3 : (116 * value - 16) / (24389 / 27);
  const x = 0.96422 * expand(fy + a / 500);
  const y = expand(fy);
  const z = 0.82521 * expand(fy - b / 200);
  return toHex(
    [
      3.1338561 * x - 1.6168667 * y - 0.4906146 * z,
      -0.9787684 * x + 1.9161415 * y + 0.033454 * z,
      0.0719453 * x - 0.2289914 * y + 1.4052427 * z,
    ].map((linear) => {
      const channel = Math.min(1, Math.max(0, linear));
      return (
        255 *
        (channel <= 0.0031308
          ? channel * 12.92
          : 1.055 * channel ** (1 / 2.4) - 0.055)
      );
    }),
  );
}

/**
 * Leest een kleurwaarde: HEX, RGB, CMYK of LAB. Geeft null als het geen
 * waarde is maar een naam of code, zoals een Pantone-nummer.
 */
export function parseColorValue(input: string) {
  const value = input.trim().toLowerCase();
  // Zonder # is drie tekens te dubbelzinnig: 186 kan ook een Pantone-nummer zijn.
  if (value.startsWith("#") || /^[0-9a-f]{6}$/.test(value)) {
    return normalizeHex(value);
  }

  const match = /^(rgb|cmyk|lab)?\s*[:(]?\s*([-\d.,;\s%/]+?)\s*\)?$/.exec(value);
  if (!match) return null;
  // "20,5 1,2 -15,3": een komma tussen cijfers zonder spatie is dan een decimaal.
  const text = /\d,\d/.test(match[2]) && /\d\s+-?\d|;/.test(match[2])
    ? match[2].replace(/(\d),(\d)/g, "$1.$2")
    : match[2];
  const parts = text.split(/[\s,;/%]+/).filter(Boolean);
  const numbers = parts.map(Number);
  if (numbers.some((number) => !Number.isFinite(number))) return null;
  const within = (from: number, to: number) =>
    numbers.every((number) => number >= from && number <= to);

  if (match[1] === "lab") {
    return numbers.length === 3 &&
      numbers[0] >= 0 &&
      numbers[0] <= 100 &&
      within(-128, 128)
      ? labToHex(numbers[0], numbers[1], numbers[2])
      : null;
  }
  if (match[1] === "cmyk") {
    if (numbers.length !== 4 || !within(0, 100)) return null;
    const black = 1 - numbers[3] / 100;
    return toHex(numbers.slice(0, 3).map((ink) => 255 * (1 - ink / 100) * black));
  }
  return numbers.length === 3 && within(0, 255) ? toHex(numbers) : null;
}

/** "Pantone 19-4052 TCX", "19-4052tcx" en "19 4052 TCX" zijn dezelfde code. */
export function colorCodeKey(code: string) {
  return code
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^PANTONE(?=.)/, "");
}

export function findColorCode(codes: ColorCode[], input: string) {
  const key = colorCodeKey(input);
  return key ? codes.find((item) => colorCodeKey(item.code) === key) : undefined;
}

export async function loadColorCodes(): Promise<ColorCode[]> {
  const response = await fetch("/api/shared-state", { cache: "no-store" });
  if (!response.ok) throw new Error("Je kleurcodes konden niet worden geladen.");
  const body = (await response.json()) as {
    items?: { key: string; value: string }[];
  };
  const stored = body.items?.find((item) => item.key === STORAGE_KEY);
  if (!stored) return [];
  const codes = JSON.parse(stored.value) as unknown;
  return (Array.isArray(codes) ? codes : []).flatMap((item) => {
    const hex = normalizeHex(String(item?.hex ?? ""));
    const code = String(item?.code ?? "").trim();
    return hex && code ? [{ code, hex }] : [];
  });
}

/**
 * Haalt eerst de actuele lijst op, zodat een code die iemand anders intussen
 * heeft toegevoegd niet verdwijnt.
 */
export async function changeColorCodes(
  change: (codes: ColorCode[]) => ColorCode[],
) {
  const next = change(await loadColorCodes()).sort((first, second) =>
    first.code.localeCompare(second.code, "nl", { numeric: true }),
  );
  const response = await fetch("/api/shared-state", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: STORAGE_KEY, value: JSON.stringify(next) }),
  });
  if (!response.ok) throw new Error("De kleurcode kon niet worden opgeslagen.");
  return next;
}
