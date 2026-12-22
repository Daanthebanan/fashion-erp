/** Gedeelde keuzes voor Model Studio (client en server). */

export type ModelShotPose = "FRONT" | "SIDE" | "BACK";

export const MODEL_SHOT_POSES: {
  value: ModelShotPose;
  label: string;
  prompt: string;
}[] = [
  {
    value: "FRONT",
    label: "Voorkant",
    prompt:
      "Full-body front view: the model faces the camera, standing naturally with relaxed arms so the front of the outfit is fully visible.",
  },
  {
    value: "SIDE",
    label: "Zijkant",
    prompt:
      "Full-body side view: the model stands in profile (about 90 degrees), showing the side silhouette, fit and length of the outfit.",
  },
  {
    value: "BACK",
    label: "Achterkant",
    prompt:
      "Full-body back view: the model faces away from the camera so the back of the outfit is fully visible. Only show back details that are visible in the supplied product images; do not invent new ones.",
  },
];

const MODEL_EXPRESSIONS = [
  "calm and self-assured, mouth closed, with a soft look into the camera",
  "a subtle, warm smile with closed lips",
  "relaxed and thoughtful, looking just past the camera, mouth closed",
  "a light, spontaneous smile that just shows some teeth, relaxed eyes",
  "neutral and confident fashion-editorial look, relaxed lips",
  "friendly and at ease, a hint of a smile, head tilted very slightly",
];

/**
 * Kiest per fotoshoot en pose een andere uitdrukking, zodat een model niet op
 * elke foto dezelfde lach van de voorbeeldfoto krijgt.
 */
export function modelExpression(shootId: string, pose: string) {
  let hash = 0;
  for (const character of shootId) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  const poseIndex = Math.max(
    0,
    MODEL_SHOT_POSES.findIndex((item) => item.value === pose),
  );
  return MODEL_EXPRESSIONS[(hash + poseIndex) % MODEL_EXPRESSIONS.length];
}

export const MODEL_SHOT_LOCATIONS: {
  value: string;
  label: string;
  prompt: string;
}[] = [
  {
    value: "studio",
    label: "Studio, lichtgrijze achtergrond",
    prompt:
      "A clean photo studio with a seamless light warm-grey backdrop and soft, even fashion lighting.",
  },
  {
    value: "amsterdam-street",
    label: "Amsterdamse gracht",
    prompt:
      "Outdoors along an Amsterdam canal with brick facades and bridges, soft natural daylight, background gently out of focus.",
  },
  {
    value: "city-street",
    label: "Stadsstraat",
    prompt:
      "A stylish European city street with stone pavement and shop fronts, natural daylight, background gently out of focus.",
  },
  {
    value: "beach",
    label: "Strand en duinen",
    prompt:
      "A calm North Sea beach with dunes and soft golden-hour light, background gently out of focus.",
  },
  {
    value: "interior",
    label: "Licht interieur",
    prompt:
      "A bright, minimal Scandinavian-style interior with natural window light, neutral tones and a few plants.",
  },
  {
    value: "cafe",
    label: "Café-terras",
    prompt:
      "A sunny café terrace with bistro chairs and warm natural light, background gently out of focus.",
  },
  {
    value: "nature",
    label: "Park en natuur",
    prompt:
      "A green park with trees and soft dappled daylight, background gently out of focus.",
  },
];

/** Referentiefoto's per vast model; allemaal gaan ze mee bij het genereren. */
export const MAX_MODEL_PHOTOS = 5;

export type PackshotSide = "FRONT" | "BACK";

/**
 * Bij een packshot (PRODUCT_SHOT) legt `pose` vast welke kant te zien is.
 * Oudere packshots zonder waarde gelden als voorkant.
 */
export function packshotSide(pose: unknown): PackshotSide {
  return pose === "BACK" ? "BACK" : "FRONT";
}

/** De packshotkanten die elk kledingstuk moet hebben voor deze pose. */
export function requiredSide(pose: ModelShotPose): PackshotSide {
  return pose === "BACK" ? "BACK" : "FRONT";
}

export function poseLabel(pose: string) {
  return MODEL_SHOT_POSES.find((item) => item.value === pose)?.label ?? pose;
}

export function locationLabel(location: string) {
  return (
    MODEL_SHOT_LOCATIONS.find((item) => item.value === location)?.label ??
    location
  );
}

export type OutfitArticle = {
  id: string;
  code: string;
  name: string;
};

export function parseOutfitArticles(value: unknown): OutfitArticle[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => {
      const row = (item ?? {}) as Record<string, unknown>;
      return {
        id: String(row.id ?? "").trim(),
        code: String(row.code ?? "").trim(),
        name: String(row.name ?? "").trim(),
      };
    })
    .filter((item) => item.id);
}
