import { packshotSide } from "@/lib/ai-studio/model-studio";
import { sameColorName } from "@/lib/ai-studio/photo-color";
import type { AiArticleMediaGroup, GroupableAiAsset } from "./group-ai-assets";

export type LibraryArticle = {
  id: string;
  code: string;
  name: string;
  status: string;
  /** Kleuren die echt gemaakt worden; van elk is een voor- en achterkant nodig. */
  colors: string[];
};

type LibraryPhoto = GroupableAiAsset & {
  type: string;
  pose: string;
  colorName: string;
};

type Side = "FRONT" | "BACK";

export type PhotoStatus = {
  complete: boolean;
  needed: number;
  present: number;
  missing: {
    color: string;
    sides: Side[];
    /** Al gemaakt, maar nog niet goedgekeurd. */
    toApprove: Side[];
  }[];
  /** Goedgekeurde packshots zonder kleur; die tellen nog niet mee. */
  withoutColor: number;
};

/**
 * Compleet: van elke kleur een goedgekeurde packshot van voor- en achterkant.
 * Modelfoto's en foto's zonder ingevulde kleur tellen niet mee.
 */
export function photoStatus(
  colors: string[],
  photos: LibraryPhoto[],
): PhotoStatus {
  const packshots = photos.filter(
    (photo) => photo.type === "PRODUCT_SHOT" && photo.resultUrl,
  );
  const has = (color: string, side: Side, approved: boolean) =>
    packshots.some(
      (photo) =>
        (photo.assetStatus === "APPROVED") === approved &&
        packshotSide(photo.pose) === side &&
        sameColorName(photo.colorName, color),
    );

  const missing = colors.flatMap((color) => {
    const sides = (["FRONT", "BACK"] as const).filter(
      (side) => !has(color, side, true),
    );
    return sides.length > 0
      ? [{ color, sides, toApprove: sides.filter((side) => has(color, side, false)) }]
      : [];
  });
  const needed = colors.length * 2;

  return {
    complete: needed > 0 && missing.length === 0,
    needed,
    present:
      needed - missing.reduce((total, { sides }) => total + sides.length, 0),
    missing,
    withoutColor: packshots.filter(
      (photo) => photo.assetStatus === "APPROVED" && !photo.colorName,
    ).length,
  };
}

const SIDE_LABELS = { FRONT: "voorkant", BACK: "achterkant" };

/** "Navy: voor- en achterkant" of "Navy: achterkant (nog goedkeuren)". */
export function missingLabel({
  color,
  sides,
  toApprove,
}: PhotoStatus["missing"][number]) {
  const what =
    sides.length === 2 ? "voor- en achterkant" : SIDE_LABELS[sides[0]];
  const note =
    toApprove.length === 0
      ? ""
      : toApprove.length === sides.length
        ? " (nog goedkeuren)"
        : ` (${SIDE_LABELS[toApprove[0]]} nog goedkeuren)`;
  return `${color}: ${what}${note}`;
}

export type LibraryEntry<TAsset extends GroupableAiAsset> = LibraryArticle & {
  /** Foto's uit AI Studio; null als die er niet zijn. */
  group: AiArticleMediaGroup<TAsset> | null;
  /** Zelf geüploade foto, alleen als er geen AI-foto is. */
  uploadUrl: string | null;
  /** null als het artikel niet meer bestaat. */
  photos: PhotoStatus | null;
};

export const STATUS_FILTERS = ["Alle", "Actief", "Concept", "Inactief"] as const;
export const PHOTO_FILTERS = ["Alle", "Met foto", "Zonder foto"] as const;

export const COMPLETE_FILTERS = ["Alle", "Compleet", "Onvolledig"] as const;

export type CompleteFilter = (typeof COMPLETE_FILTERS)[number];
export type StatusFilter = (typeof STATUS_FILTERS)[number];
export type PhotoFilter = (typeof PHOTO_FILTERS)[number];

export type LibraryFilter = {
  status: StatusFilter;
  photo: PhotoFilter;
  complete: CompleteFilter;
  query: string;
};

export function hasPhoto(entry: LibraryEntry<GroupableAiAsset>) {
  return entry.group !== null || entry.uploadUrl !== null;
}

/**
 * Alle artikelen met hun foto's, ook artikelen zonder foto. Foto's van een
 * artikel dat niet meer bestaat blijven zichtbaar, maar dan zonder status.
 */
export function libraryEntries<TAsset extends LibraryPhoto>(
  articles: LibraryArticle[],
  groups: AiArticleMediaGroup<TAsset>[],
  uploads: Record<string, string>,
): LibraryEntry<TAsset>[] {
  const byProduct = new Map(groups.map((group) => [group.productId, group]));
  const known = new Set(articles.map((article) => article.id));

  return [
    ...articles.map((article) => {
      const group = byProduct.get(article.id) ?? null;
      return {
        id: article.id,
        code: article.code,
        name: article.name,
        status: article.status,
        colors: article.colors,
        photos: photoStatus(article.colors, group?.versionHistory ?? []),
        group,
        uploadUrl: group ? null : (uploads[article.id] ?? null),
      };
    }),
    ...groups
      .filter((group) => !known.has(group.productId))
      .map((group) => ({
        id: group.productId,
        code: group.articleCode,
        name: group.articleName,
        status: "",
        colors: [],
        photos: null,
        group,
        uploadUrl: null,
      })),
  ].sort((first, second) =>
    second.code.localeCompare(first.code, "nl", {
      numeric: true,
      sensitivity: "base",
    }),
  );
}

export function filterLibrary<TAsset extends GroupableAiAsset>(
  entries: LibraryEntry<TAsset>[],
  { status, photo, complete, query }: LibraryFilter,
) {
  const search = query.trim().toLocaleLowerCase("nl-NL");

  return entries.filter(
    (entry) =>
      (status === "Alle" || entry.status === status) &&
      (photo === "Alle" || hasPhoto(entry) === (photo === "Met foto")) &&
      (complete === "Alle" ||
        entry.photos?.complete === (complete === "Compleet")) &&
      (!search ||
        [entry.code, entry.name].some((value) =>
          value.toLocaleLowerCase("nl-NL").includes(search),
        )),
  );
}
