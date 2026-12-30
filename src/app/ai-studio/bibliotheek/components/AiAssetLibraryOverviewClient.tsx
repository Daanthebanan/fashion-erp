"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  expandOutfitAssets,
  groupAiAssetsByArticle,
} from "@/lib/media/group-ai-assets";
import {
  parseOutfitArticles,
  type OutfitArticle,
} from "@/lib/ai-studio/model-studio";
import {
  COMPLETE_FILTERS,
  filterLibrary,
  hasPhoto,
  libraryEntries,
  missingLabel,
  type CompleteFilter,
  PHOTO_FILTERS,
  STATUS_FILTERS,
  type LibraryArticle,
  type PhotoFilter,
  type StatusFilter,
} from "@/lib/media/library-overview";
import { sameColorName } from "@/lib/ai-studio/photo-color";
import styles from "./library-overview.module.css";

const PAGE_SIZE = 25;

type OverviewAsset = {
  id: string;
  articleId: string;
  articleCode: string;
  articleName: string;
  type: string;
  pose: string;
  colorName: string;
  status: string;
  outfitArticles: OutfitArticle[];
  resultUrl: string | null;
  isPrimary: boolean;
  versionNumber: number;
  assetStatus: string;
  completedAt: string;
  updatedAt: string;
  createdAt: string;
};

function text(value: unknown) {
  return String(value ?? "").trim();
}

function normalizeAsset(
  value: unknown,
): OverviewAsset | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const row = value as Record<string, unknown>;

  const id = text(row.id);
  const articleId = text(
    row.articleId ?? row.productId,
  );
  const articleCode = text(row.articleCode);
  const articleName = text(row.articleName);

  if (
    !id ||
    !articleId ||
    !articleCode ||
    !articleName
  ) {
    return null;
  }

  return {
    id,
    articleId,
    articleCode,
    articleName,
    type: text(row.type) || "PRODUCT_SHOT",
    pose: text(row.pose),
    colorName: text(row.colorName),
    status: text(row.status),
    outfitArticles: parseOutfitArticles(
      row.outfitArticles,
    ),
    resultUrl:
      typeof row.resultUrl === "string"
        ? row.resultUrl
        : null,
    isPrimary: Boolean(row.isPrimary),
    versionNumber: Math.max(
      1,
      Number(row.versionNumber ?? 1),
    ),
    assetStatus: text(row.assetStatus),
    completedAt: text(row.completedAt),
    updatedAt: text(row.updatedAt),
    createdAt: text(row.createdAt),
  };
}

/** Zonder kleuren waarvan geen enkele maat wordt gemaakt. */
function producedColors(row: Record<string, unknown>) {
  const variants = (Array.isArray(row.variants) ? row.variants : []) as {
    color?: unknown;
    notProduced?: unknown;
  }[];

  return (Array.isArray(row.colors) ? row.colors : [])
    .map(text)
    .filter((color) => {
      const sizes = variants.filter((variant) =>
        sameColorName(text(variant.color), color),
      );
      return (
        color &&
        (sizes.length === 0 ||
          sizes.some((variant) => variant.notProduced !== true))
      );
    });
}

function normalizeArticle(value: unknown): LibraryArticle | null {
  const row = (value ?? {}) as Record<string, unknown>;
  const id = text(row.id);

  return id
    ? {
        id,
        code: text(row.code),
        name: text(row.name),
        status: text(row.status) || "Actief",
        colors: producedColors(row),
      }
    : null;
}

async function loadList(url: string, fallback: string): Promise<unknown[]> {
  const response = await fetch(url, { cache: "no-store" });
  const body = (await response.json().catch(() => null)) as unknown;

  if (!response.ok || !Array.isArray(body)) {
    throw new Error(readError(body, fallback));
  }

  return body;
}

/** Zelf geüploade foto's van artikelen waar AI Studio niets van heeft. */
async function loadUploads(productIds: string[]) {
  if (productIds.length === 0) {
    return {};
  }

  const response = await fetch("/api/media/products/primary", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ productIds }),
  });

  if (!response.ok) {
    throw new Error("Uploads laden is mislukt.");
  }

  const body = (await response.json()) as Record<string, { imageUrl?: string }>;

  return Object.fromEntries(
    Object.entries(body).flatMap(([id, image]) =>
      image.imageUrl ? [[id, image.imageUrl]] : [],
    ),
  );
}

function readError(
  body: unknown,
  fallback: string,
) {
  if (
    body &&
    typeof body === "object" &&
    "error" in body
  ) {
    return text(
      (body as { error?: unknown }).error,
    ) || fallback;
  }

  return fallback;
}

/** De packshot die een artikel in een fotoshoot vertegenwoordigt. */
function shootPackshot(
  assets: OverviewAsset[],
): OverviewAsset | null {
  const approved = assets.filter(
    (asset) =>
      asset.type === "PRODUCT_SHOT" &&
      asset.assetStatus === "APPROVED" &&
      Boolean(asset.resultUrl),
  );

  return (
    approved.find((asset) => asset.isPrimary) ??
    approved[0] ??
    null
  );
}

export function AiAssetLibraryOverviewClient() {
  const router = useRouter();
  const [selected, setSelected] = useState<
    string[]
  >([]);
  const [assets, setAssets] = useState<
    OverviewAsset[]
  >([]);
  const [articles, setArticles] = useState<
    LibraryArticle[]
  >([]);
  const [uploads, setUploads] = useState<
    Record<string, string>
  >({});
  const [uploadsFailed, setUploadsFailed] =
    useState(false);
  const [status, setStatus] =
    useState<StatusFilter>("Alle");
  const [photo, setPhoto] =
    useState<PhotoFilter>("Alle");
  const [complete, setComplete] =
    useState<CompleteFilter>("Alle");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError("");

      try {
        const [body, articleRows] = await Promise.all([
          loadList(
            "/api/ai-studio/jobs",
            "De beeldbank kon niet worden geladen.",
          ),
          loadList(
            "/api/articles",
            "De artikelen konden niet worden geladen.",
          ),
        ]);

        const normalized = body
          .filter(
            (row) =>
              (row as { assetStatus?: unknown } | null)
                ?.assetStatus !== "REJECTED",
          )
          .map(normalizeAsset)
          .filter(
            (
              asset,
            ): asset is OverviewAsset =>
              asset !== null &&
              Boolean(asset.resultUrl),
          );

        const loadedArticles = articleRows
          .map(normalizeArticle)
          .filter(
            (article): article is LibraryArticle =>
              article !== null,
          );
        const withAiPhoto = new Set(
          expandOutfitAssets(normalized).map(
            (asset) => asset.articleId,
          ),
        );
        // Lukt dit niet, dan is de rest nog wel bruikbaar.
        const loadedUploads = await loadUploads(
          loadedArticles
            .filter((article) => !withAiPhoto.has(article.id))
            .map((article) => article.id),
        ).catch(() => null);

        if (!cancelled) {
          setAssets(normalized);
          setArticles(loadedArticles);
          setUploads(loadedUploads ?? {});
          setUploadsFailed(loadedUploads === null);

          // Uit het adres, zodat ook de terugknop de gekozen lijst teruggeeft.
          const params = new URLSearchParams(window.location.search);
          setStatus(
            STATUS_FILTERS.find((option) => option === params.get("status")) ??
              "Alle",
          );
          setComplete(
            COMPLETE_FILTERS.find(
              (option) => option === params.get("compleet"),
            ) ?? "Alle",
          );
          setPhoto(
            PHOTO_FILTERS.find((option) => option === params.get("foto")) ??
              "Alle",
          );
        }
      } catch (caughtError) {
        if (!cancelled) {
          setError(
            caughtError instanceof Error
              ? caughtError.message
              : "De beeldbank kon niet worden geladen.",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, []);

  const groups = useMemo(
    () =>
      groupAiAssetsByArticle(
        expandOutfitAssets(assets),
      ),
    [assets],
  );

  // Gekozen artikelen (productId) met hun goedgekeurde packshot.
  const packshotByProduct = useMemo(
    () =>
      new Map(
        groups.map((group) => [
          group.productId,
          shootPackshot(group.versionHistory),
        ]),
      ),
    [groups],
  );

  function toggleSelected(productId: string) {
    setSelected((current) =>
      current.includes(productId)
        ? current.filter((id) => id !== productId)
        : [...current, productId],
    );
  }

  function goToShoot() {
    const ids = selected
      .map(
        (productId) =>
          packshotByProduct.get(productId)?.id,
      )
      .filter(Boolean);

    if (ids.length === 0) {
      return;
    }

    router.push(
      `/ai-studio/model-studio?packshots=${ids
        .map((id) => encodeURIComponent(String(id)))
        .join(",")}`,
    );
  }

  const entries = useMemo(
    () => libraryEntries(articles, groups, uploads),
    [articles, groups, uploads],
  );

  const filteredEntries = useMemo(
    () => filterLibrary(entries, { status, photo, complete, query }),
    [entries, status, photo, complete, query],
  );

  /** Bewaart de keuze in het adres, zodat terugkomen dezelfde lijst geeft. */
  function chooseFilter(
    nextStatus: StatusFilter,
    nextPhoto: PhotoFilter,
    nextComplete: CompleteFilter,
  ) {
    setStatus(nextStatus);
    setPhoto(nextPhoto);
    setComplete(nextComplete);
    setPage(1);

    const params = new URLSearchParams();
    if (nextStatus !== "Alle") params.set("status", nextStatus);
    if (nextPhoto !== "Alle") params.set("foto", nextPhoto);
    if (nextComplete !== "Alle") params.set("compleet", nextComplete);
    const search = params.toString();
    window.history.replaceState(
      null,
      "",
      search ? `?${search}` : window.location.pathname,
    );
  }

  const totalPages = Math.max(
    1,
    Math.ceil(
      filteredEntries.length / PAGE_SIZE,
    ),
  );

  const safePage = Math.min(page, totalPages);

  const visibleEntries = filteredEntries.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  useEffect(() => {
    setPage(1);
  }, [query]);

  if (loading) {
    return (
      <div className={styles.state}>
        <div>
          <strong>Beeldbank laden</strong>
          <p>
            De artikelen en hoofdafbeeldingen
            worden verzameld.
          </p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className={`${styles.state} ${styles.error}`}
      >
        <div>
          <strong>
            Beeldbank laden is mislukt
          </strong>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  return (
    <section className={styles.overview}>
      <div className={styles.toolbar}>
        <div className={styles.toolbarCopy}>
          <strong>
            {filteredEntries.length}{" "}
            {filteredEntries.length === 1
              ? "artikel"
              : "artikelen"}
          </strong>
          <span>
            Maximaal 25 artikelen per pagina,
            nieuwste artikelnummers eerst.
          </span>
        </div>

        <label className={styles.searchField}>
          <span>Zoeken</span>
          <input
            className={styles.searchInput}
            type="search"
            value={query}
            placeholder="Artikelnummer of productnaam"
            onChange={(event) =>
              setQuery(event.target.value)
            }
          />
        </label>
      </div>

      <div className={styles.filters}>
        <div
          className={styles.filterGroup}
          role="group"
          aria-label="Status van het artikel"
        >
          {STATUS_FILTERS.map((option) => (
            <button
              key={option}
              type="button"
              className={`${styles.filterButton} ${
                option === status ? styles.filterActive : ""
              }`}
              aria-pressed={option === status}
              onClick={() => chooseFilter(option, photo, complete)}
            >
              {option === "Alle" ? "Alle statussen" : option}
              <span>
                {
                  filterLibrary(entries, {
                    status: option,
                    photo,
                    complete,
                    query,
                  }).length
                }
              </span>
            </button>
          ))}
        </div>

        <div
          className={styles.filterGroup}
          role="group"
          aria-label="Foto aanwezig"
        >
          {PHOTO_FILTERS.map((option) => (
            <button
              key={option}
              type="button"
              className={`${styles.filterButton} ${
                option === photo ? styles.filterActive : ""
              }`}
              aria-pressed={option === photo}
              onClick={() => chooseFilter(status, option, complete)}
            >
              {option === "Alle" ? "Met en zonder foto" : option}
              <span>
                {
                  filterLibrary(entries, {
                    status,
                    photo: option,
                    complete,
                    query,
                  }).length
                }
              </span>
            </button>
          ))}
        </div>

        <div
          className={styles.filterGroup}
          role="group"
          aria-label="Foto's per kleur compleet"
        >
          {COMPLETE_FILTERS.map((option) => (
            <button
              key={option}
              type="button"
              className={`${styles.filterButton} ${
                option === complete ? styles.filterActive : ""
              }`}
              aria-pressed={option === complete}
              onClick={() => chooseFilter(status, photo, option)}
            >
              {option !== "Alle" && (
                <i
                  className={`${styles.statusDot} ${
                    option === "Compleet" ? styles.dotComplete : styles.dotMissing
                  }`}
                />
              )}
              {option === "Alle" ? "Compleet en onvolledig" : option}
              <span>
                {
                  filterLibrary(entries, {
                    status,
                    photo,
                    complete: option,
                    query,
                  }).length
                }
              </span>
            </button>
          ))}
        </div>

        <p className={styles.filterNote}>
          Groen: van elke kleur is een goedgekeurde packshot van de voor- en
          achterkant. Rood: er mist er nog minstens één.
        </p>

        {uploadsFailed && (
          <p className={styles.filterNote}>
            Zelf geüploade foto&apos;s konden niet worden geladen. Artikelen met
            alleen een eigen upload staan nu bij Zonder foto.
          </p>
        )}
      </div>

      <div className={styles.shootBar}>
        <span>
          {selected.length === 0
            ? "Vink artikelen met een goedgekeurde packshot aan om ze samen als outfit te laten fotograferen."
            : `${selected.length} ${
                selected.length === 1
                  ? "artikel"
                  : "artikelen"
              } gekozen voor de fotoshoot`}
        </span>
        <div className={styles.shootBarActions}>
          {selected.length > 0 && (
            <button
              type="button"
              className={styles.pageButton}
              onClick={() => setSelected([])}
            >
              Wissen
            </button>
          )}
          <button
            type="button"
            className={styles.shootButton}
            disabled={selected.length === 0}
            onClick={goToShoot}
          >
            Naar fotoshoot
          </button>
        </div>
      </div>

      {visibleEntries.length === 0 ? (
        <div className={styles.state}>
          <div>
            <strong>
              Geen artikelen gevonden
            </strong>
            <p>
              Pas de filters of de zoekopdracht
              aan.
            </p>
          </div>
        </div>
      ) : (
        <div className={styles.grid}>
          {visibleEntries.map((entry) => {
            const group = entry.group;
            const coverUrl =
              (
                group?.primaryAsset ??
                group?.galleryAssets[0] ??
                group?.versionHistory[0]
              )?.resultUrl ?? entry.uploadUrl;

            const packshot =
              packshotByProduct.get(
                entry.id,
              );
            const isSelected = selected.includes(
              entry.id,
            );

            return (
              <div
                key={entry.id}
                className={`${styles.cardWrap} ${
                  isSelected
                    ? styles.cardSelected
                    : ""
                }`}
              >
              {packshot && (
                <label
                  className={styles.selectBox}
                  title="Kies voor fotoshoot"
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() =>
                      toggleSelected(
                        entry.id,
                      )
                    }
                    aria-label={`${entry.code} kiezen voor fotoshoot`}
                  />
                </label>
              )}
              <Link
                href={
                  group
                    ? `/ai-studio/bibliotheek/${encodeURIComponent(entry.id)}`
                    : hasPhoto(entry)
                      ? `/artikelen/${encodeURIComponent(entry.id)}`
                      : `/ai-studio/workspace?artikel=${encodeURIComponent(entry.id)}`
                }
                className={styles.card}
              >
                <div
                  className={styles.imageFrame}
                >
                  {coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={coverUrl}
                      alt={`${entry.code} · ${entry.name}`}
                      className={styles.image}
                    />
                  ) : (
                    <div
                      className={
                        styles.placeholder
                      }
                    >
                      Nog geen afbeelding
                    </div>
                  )}

                  {group?.primaryAsset && (
                    <span
                      className={
                        styles.primaryBadge
                      }
                    >
                      Hoofdafbeelding
                    </span>
                  )}
                </div>

                <div className={styles.content}>
                  <div
                    className={styles.identity}
                  >
                    <strong>
                      {entry.name}
                    </strong>
                    <span>
                      {entry.code}
                      {entry.status &&
                        entry.status !== "Actief" &&
                        ` · ${entry.status}`}
                    </span>
                  </div>

                  {entry.photos && (
                    <div className={styles.photoStatus}>
                      <strong>
                        <i
                          className={`${styles.statusDot} ${
                            entry.photos.complete
                              ? styles.dotComplete
                              : styles.dotMissing
                          }`}
                        />
                        {entry.photos.needed === 0
                          ? "Nog geen kleuren ingevuld"
                          : entry.photos.complete
                            ? "Compleet"
                            : `${entry.photos.present} van ${entry.photos.needed} foto's`}
                      </strong>
                      {entry.photos.missing.map((item) => (
                        <span key={item.color}>{missingLabel(item)}</span>
                      ))}
                      {!entry.photos.complete &&
                        entry.photos.withoutColor > 0 && (
                          <em>
                            {entry.photos.withoutColor === 1
                              ? "1 foto heeft nog geen kleur"
                              : `${entry.photos.withoutColor} foto's hebben nog geen kleur`}
                          </em>
                        )}
                    </div>
                  )}

                  <div className={styles.meta}>
                    <span>
                      {group
                        ? `${group.totalAssets} ${
                            group.totalAssets === 1
                              ? "afbeelding"
                              : "afbeeldingen"
                          }`
                        : hasPhoto(entry)
                          ? "Eigen upload"
                          : "Geen foto"}
                    </span>

                    <span
                      className={
                        styles.openLabel
                      }
                    >
                      {hasPhoto(entry)
                        ? "Openen →"
                        : "Packshot maken →"}
                    </span>
                  </div>
                </div>
              </Link>
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <nav
          className={styles.pagination}
          aria-label="Paginering beeldbank"
        >
          <button
            type="button"
            className={styles.pageButton}
            disabled={safePage <= 1}
            onClick={() =>
              setPage((current) =>
                Math.max(1, current - 1),
              )
            }
          >
            Vorige
          </button>

          {Array.from(
            { length: totalPages },
            (_, index) => index + 1,
          ).map((pageNumber) => (
            <button
              key={pageNumber}
              type="button"
              className={`${styles.pageNumber} ${
                pageNumber === safePage
                  ? styles.pageNumberActive
                  : ""
              }`}
              onClick={() =>
                setPage(pageNumber)
              }
              aria-current={
                pageNumber === safePage
                  ? "page"
                  : undefined
              }
            >
              {pageNumber}
            </button>
          ))}

          <button
            type="button"
            className={styles.pageButton}
            disabled={safePage >= totalPages}
            onClick={() =>
              setPage((current) =>
                Math.min(
                  totalPages,
                  current + 1,
                ),
              )
            }
          >
            Volgende
          </button>
        </nav>
      )}
    </section>
  );
}
