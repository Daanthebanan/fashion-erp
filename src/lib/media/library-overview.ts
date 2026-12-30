import type { AiArticleMediaGroup, GroupableAiAsset } from "./group-ai-assets";

export type LibraryArticle = {
  id: string;
  code: string;
  name: string;
  status: string;
};

export type LibraryEntry<TAsset extends GroupableAiAsset> = LibraryArticle & {
  /** Foto's uit AI Studio; null als die er niet zijn. */
  group: AiArticleMediaGroup<TAsset> | null;
  /** Zelf geüploade foto, alleen als er geen AI-foto is. */
  uploadUrl: string | null;
};

export const STATUS_FILTERS = ["Alle", "Actief", "Concept", "Inactief"] as const;
export const PHOTO_FILTERS = ["Alle", "Met foto", "Zonder foto"] as const;

export type StatusFilter = (typeof STATUS_FILTERS)[number];
export type PhotoFilter = (typeof PHOTO_FILTERS)[number];

export type LibraryFilter = {
  status: StatusFilter;
  photo: PhotoFilter;
  query: string;
};

export function hasPhoto(entry: LibraryEntry<GroupableAiAsset>) {
  return entry.group !== null || entry.uploadUrl !== null;
}

/**
 * Alle artikelen met hun foto's, ook artikelen zonder foto. Foto's van een
 * artikel dat niet meer bestaat blijven zichtbaar, maar dan zonder status.
 */
export function libraryEntries<TAsset extends GroupableAiAsset>(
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
  { status, photo, query }: LibraryFilter,
) {
  const search = query.trim().toLocaleLowerCase("nl-NL");

  return entries.filter(
    (entry) =>
      (status === "Alle" || entry.status === status) &&
      (photo === "Alle" || hasPhoto(entry) === (photo === "Met foto")) &&
      (!search ||
        [entry.code, entry.name].some((value) =>
          value.toLocaleLowerCase("nl-NL").includes(search),
        )),
  );
}
