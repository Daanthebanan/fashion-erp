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

/** Vaste keuze per foto: wisselt per shoot en binnen een shoot per pose. */
function pickForShot(options: string[], shootId: string, pose: string) {
  let hash = 0;
  for (const character of shootId) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  const poseIndex = Math.max(
    0,
    MODEL_SHOT_POSES.findIndex((item) => item.value === pose),
  );
  return options[(hash + poseIndex) % options.length];
}

/**
 * Kiest per fotoshoot en pose een andere uitdrukking, zodat een model niet op
 * elke foto dezelfde lach van de voorbeeldfoto krijgt.
 */
export function modelExpression(shootId: string, pose: string) {
  return pickForShot(MODEL_EXPRESSIONS, shootId, pose);
}

export const MODEL_SHOT_LOCATIONS: {
  value: string;
  label: string;
  prompt: string;
  /** Freestyle-houdingen die bij de scène passen. */
  actions?: string[];
  /** Zittende houdingen; niet voor de achterkant, want dan valt de kleding weg. */
  seated?: string[];
}[] = [
  {
    value: "studio",
    label: "Studio, lichtgrijze achtergrond",
    prompt:
      "A clean photo studio with a seamless light warm-grey backdrop and soft, even fashion lighting.",
    actions: [
      "taking a relaxed step through the studio, caught mid-movement",
      "standing with the weight on one hip, one hand loosely on the waist",
      "turning gently so the fabric moves a little",
      "standing with ankles loosely crossed, one hand touching the hair",
    ],
    seated: ["sitting upright on a simple light wooden stool, legs elegantly to one side"],
  },
  {
    value: "amsterdam-street",
    label: "Amsterdamse gracht",
    prompt:
      "Outdoors along an Amsterdam canal with brick facades and bridges, soft natural daylight, background gently out of focus.",
    actions: [
      "walking relaxed along the canal, caught mid-step",
      "leaning lightly against the railing of a canal bridge, one hand on the railing",
      "standing beside a parked Dutch bicycle with one hand on the saddle, weight on one leg",
      "pausing on the quay with one leg slightly forward, one hand touching the hair",
    ],
    seated: [
      "sitting casually on the steps of a canal house, one leg extended",
    ],
  },
  {
    value: "city-street",
    label: "Stadsstraat",
    prompt:
      "A stylish European city street with stone pavement and shop fronts, natural daylight, background gently out of focus.",
    actions: [
      "walking confidently down the street, caught mid-step with natural arm swing",
      "crossing the street while glancing aside",
      "leaning with one shoulder against a stone wall, ankles loosely crossed",
      "pausing in front of a shop window with the weight on one hip",
    ],
  },
  {
    value: "beach",
    label: "Strand en duinen",
    prompt:
      "A calm North Sea beach with dunes and soft golden-hour light, background gently out of focus.",
    actions: [
      "strolling over the sand, caught mid-step, hair moving gently in the wind",
      "standing with the weight on one leg, one hand brushing windblown hair from the face",
      "walking slowly along the waterline, looking out over the sea",
      "turning mid-walk with a light movement in the fabric",
    ],
    seated: [
      "sitting relaxed on the edge of a low dune, one knee raised",
    ],
  },
  {
    value: "interior",
    label: "Licht interieur",
    prompt:
      "A bright, minimal Scandinavian-style interior with natural window light, neutral tones and a few plants.",
    actions: [
      "leaning casually against the window frame, arms relaxed",
      "walking through the room, caught mid-step",
      "standing by a wooden table with one hand resting on it, weight on one hip",
      "leaning lightly against a door post with ankles crossed",
    ],
    seated: [
      "sitting upright on the edge of a simple wooden chair, legs elegantly to one side",
    ],
  },
  {
    value: "cafe",
    label: "Café-terras",
    prompt:
      "A sunny café terrace with bistro chairs and warm natural light, background gently out of focus.",
    actions: [
      "standing next to a bistro table with one hand on the back of a chair",
      "walking past the terrace tables, caught mid-step",
      "leaning lightly against the café doorway, ankles crossed",
    ],
    seated: [
      "sitting on a bistro chair turned towards the camera and away from the table, legs crossed, outfit unobstructed",
    ],
  },
  {
    value: "nature",
    label: "Park en natuur",
    prompt:
      "A green park with trees and soft dappled daylight, background gently out of focus.",
    actions: [
      "strolling along a park path, caught mid-step",
      "leaning with one shoulder against a tree trunk",
      "pausing on the path with the weight on one leg, looking aside",
      "walking through the grass with a light movement in the fabric",
    ],
    seated: [
      "sitting relaxed on a wooden park bench, turned towards the camera",
    ],
  },
];

const FREE_ACTIONS = [
  "walking naturally through the scene, caught mid-step",
  "leaning lightly against something that belongs in the scene",
  "pausing with the weight on one leg, one hand touching the hair",
  "standing relaxed with a slight turn of the body, looking aside",
];

const SCENE_VIEWS: Record<ModelShotPose, string> = {
  FRONT:
    "Camera view: from the front. The front of the outfit faces the camera, the body may be turned slightly.",
  SIDE: "Camera view: from the side, about 90 degrees, showing the side silhouette, fit and length of the outfit.",
  BACK: "Camera view: from behind, so the back of the outfit is fully visible; the head may be turned slightly over the shoulder. Only show back details that are visible in the supplied product images; do not invent new ones.",
};

export type PoseStyle = "UPRIGHT" | "FREESTYLE";

export const POSE_STYLES: { value: PoseStyle; label: string; hint: string }[] = [
  {
    value: "UPRIGHT",
    label: "Rechtop",
    hint: "Het model staat rustig rechtop, op elke locatie.",
  },
  {
    value: "FREESTYLE",
    label: "Freestyle",
    hint: "Elke foto krijgt een andere losse pose die bij de locatie past, zoals lopen, leunen of zitten.",
  },
];

/** De presetnaam van een modelfoto legt locatie en pose vast, bijv. "Café-terras · Freestyle". */
export function shootPresetName(locationName: string, style: PoseStyle) {
  return `${locationName} · ${POSE_STYLES.find((item) => item.value === style)!.label}`;
}

/** Fotoshoots van vóór deze keuze gelden als rechtop. */
export function poseStyleFromPreset(presetName: string): PoseStyle {
  return presetName.endsWith(" · Freestyle") ? "FREESTYLE" : "UPRIGHT";
}

/** Rechtop en rustig, of een losse houding die bij de scène past. */
export function modelPosePrompt(
  style: PoseStyle,
  location: string,
  pose: string,
  shootId: string,
) {
  const view = MODEL_SHOT_POSES.find((item) => item.value === pose) ?? MODEL_SHOT_POSES[0];
  if (style === "UPRIGHT") return view.prompt;

  const scene = MODEL_SHOT_LOCATIONS.find((item) => item.value === location);
  const actions = scene?.actions ?? FREE_ACTIONS;
  const options = view.value === "BACK" ? actions : [...actions, ...(scene?.seated ?? [])];
  return [
    SCENE_VIEWS[view.value],
    `Body pose: ${pickForShot(options, shootId, view.value)}. It must look like a natural, candid lifestyle moment, not a stiff upright catalogue pose, with anatomically correct hands and limbs.`,
    "Arms, hair, furniture and props must not cover the outfit; its shape, length and details stay clearly readable. An additional user instruction about the pose takes priority.",
  ].join(" ");
}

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
  /** Kleur van dit kledingstuk op de foto; leeg = nog niet ingevuld. */
  colorId?: string;
  colorName?: string;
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
        colorId: String(row.colorId ?? "").trim(),
        colorName: String(row.colorName ?? "").trim(),
      };
    })
    .filter((item) => item.id);
}
