import Link from "next/link";
import {
  colorKey,
  loadPortalCatalog,
  loadPortalColorImages,
  loadPortalProfile,
  requirePortalCustomer,
} from "@/lib/portal/server";
import { formatMoney, formatMonth } from "@/lib/portal/i18n";
import styles from "../../portal-app.module.css";

function matches(text: string, query: string) {
  const haystack = text.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

export default async function PortalCollectionPage({
  searchParams,
}: {
  searchParams: Promise<{
    zoek?: string;
    collectie?: string;
    categorie?: string;
    kleur?: string;
    merk?: string;
    levering?: string;
  }>;
}) {
  const params = await searchParams;
  const context = await requirePortalCustomer();
  const { t, language } = context;
  const profile = await loadPortalProfile(context);
  const [articles, colorImages] = await Promise.all([
    loadPortalCatalog(context, profile),
    loadPortalColorImages(context),
  ]);

  const productsWithColorPhotos = new Set([...colorImages.keys()].map((key) => key.split("|")[0]));

  // Elke kleur van een artikel is een eigen tegel, zoals in de webshop.
  const tiles = articles.flatMap((article) => {
    const colorsOfArticle = article.colors.length ? article.colors : [""];
    return colorsOfArticle.map((colorName) => {
      const variants = article.variants.filter((variant) => !colorName || variant.color === colorName);
      const prices = variants.map((variant) => variant.price);
      const soldOutCount = variants.filter((variant) => variant.soldOut).length;
      return {
        key: `${article.id}-${colorName}`,
        article,
        color: colorName,
        // Heeft het artikel foto's per kleur, dan nooit de foto van een andere
        // kleur tonen; alleen zonder kleurfoto's de hoofdfoto.
        imageUrl: colorName
          ? colorImages.get(colorKey(article.id, colorName)) ??
            (productsWithColorPhotos.has(article.id) ? "" : article.imageUrl)
          : article.imageUrl,
        price: prices.length ? Math.min(...prices) : article.price,
        soldOut: variants.length > 0 && soldOutCount === variants.length,
        partlySoldOut: soldOutCount > 0 && soldOutCount < variants.length,
        // Nog maar 10 stuks of minder over, alle maten samen (telt de getoonde
        // aantallen per maat; per maat tonen we er hooguit 10).
        almostSoldOut:
          soldOutCount < variants.length &&
          variants.reduce((sum, variant) => sum + (variant.soldOut ? 0 : variant.available), 0) <= 10,
        // Op voorraad: er ligt nu al iets. Pre-order: besteld, nog niet binnen.
        inStock: variants.some((variant) => variant.inStock > 0),
        preOrder: variants.some((variant) => variant.preOrder && !variant.soldOut),
        expectedDate:
          variants
            .filter((variant) => variant.preOrder && variant.expectedDate)
            .map((variant) => variant.expectedDate as string)
            .sort()[0] ?? null,
      };
    });
  });

  const collections = [...new Set(articles.map((item) => item.collection).filter(Boolean))].sort();
  const categories = [...new Set(articles.map((item) => item.category).filter(Boolean))].sort();
  // Merken zonder onderscheid in hoofdletters ("Ophea", "OPHEA" en "ophea" is één merk).
  const brandKey = (value: string) => value.trim().toLowerCase();
  const brandNames = new Map<string, string>();
  for (const item of articles) {
    const key = brandKey(item.brand);
    if (key && !brandNames.has(key)) brandNames.set(key, item.brand.trim());
  }
  const brands = [...brandNames.entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([key, name]) => ({ key, name }));
  const showBrands = brands.length > 1;
  const colors = [...new Set(articles.flatMap((item) => item.colors).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, language),
  );
  const query = String(params.zoek ?? "").trim();
  const collection = String(params.collectie ?? "");
  const category = String(params.categorie ?? "");
  const color = String(params.kleur ?? "");
  const delivery = params.levering === "voorraad" || params.levering === "preorder" ? params.levering : "";
  const brand = String(params.merk ?? "");

  const visible = tiles.filter(
    ({ article: item, color: tileColor, inStock, preOrder }) =>
      (!delivery || (delivery === "voorraad" ? inStock : preOrder)) &&
      (!query || matches(`${item.code} ${item.name} ${tileColor}`, query)) &&
      (!collection || item.collection === collection) &&
      (!category || item.category === category) &&
      (!color || tileColor === color) &&
      (!brand || brandKey(item.brand) === brand),
  );

  return (
    <>
      <h1 className={styles.pageTitle}>{t("navCollection")}</h1>
      <p className={styles.pageIntro}>
        {visible.length} {t("articles")}
      </p>

      <form className={styles.filters} method="get">
        <label>
          {t("search")}
          <input className={styles.input} name="zoek" defaultValue={query} />
        </label>
        {showBrands && (
          <label>
            {t("brand")}
            <select className={styles.select} name="merk" defaultValue={brand}>
              <option value="">{t("allBrands")}</option>
              {brands.map((value) => (
                <option key={value.key} value={value.key}>
                  {value.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          {t("collection")}
          <select className={styles.select} name="collectie" defaultValue={collection}>
            <option value="">{t("allCollections")}</option>
            {collections.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("category")}
          <select className={styles.select} name="categorie" defaultValue={category}>
            <option value="">{t("allCategories")}</option>
            {categories.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("color")}
          <select className={styles.select} name="kleur" defaultValue={color}>
            <option value="">{t("allColors")}</option>
            {colors.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("availability")}
          <select className={styles.select} name="levering" defaultValue={delivery}>
            <option value="">{t("allAvailability")}</option>
            <option value="voorraad">{t("inStockLabel")}</option>
            <option value="preorder">{t("preOrderLabel")}</option>
          </select>
        </label>
        <button className={styles.button} type="submit">
          {t("search")}
        </button>
      </form>

      {visible.length === 0 ? (
        <p className={styles.muted}>{t("noArticles")}</p>
      ) : (
        <div className={styles.grid}>
          {visible.map((tile) => {
            const item = tile.article;
            return (
            <Link
              key={tile.key}
              className={styles.tile}
              href={`/portal/artikel/${item.id}${tile.color ? `?kleur=${encodeURIComponent(tile.color)}` : ""}`}
            >
              <div className={styles.tileImage}>
                {tile.imageUrl ? (
                  <img src={tile.imageUrl} alt={`${item.name} ${tile.color}`} loading="lazy" />
                ) : (
                  <div className={styles.noImage}>
                    {item.code}
                    {tile.color ? ` · ${tile.color}` : ""}
                  </div>
                )}
                {tile.soldOut ? (
                  <span className={styles.badge}>{t("soldOut")}</span>
                ) : tile.partlySoldOut ? (
                  <span className={`${styles.badge} ${styles.badgeWarning}`}>
                    {t("partlySoldOut")}
                  </span>
                ) : null}
                {!tile.soldOut && tile.almostSoldOut ? (
                  // Bijna op: in oranje in plaats van "Op voorraad" of "Pre-order".
                  <span className={`${styles.stockBadge} ${styles.stockLow}`}>{t("almostSoldOut")}</span>
                ) : (
                  !tile.soldOut &&
                  (tile.inStock || tile.preOrder) && (
                    <span className={`${styles.stockBadge} ${tile.inStock ? styles.stockIn : styles.stockPre}`}>
                      {tile.inStock
                        ? t("inStockLabel")
                        : tile.expectedDate
                          ? `${t("preOrderLabel")} · ${formatMonth(tile.expectedDate, language)}`
                          : t("preOrderLabel")}
                    </span>
                  )
                )}
              </div>
              <div className={styles.tileBody}>
                <span className={styles.tileCode}>
                  {showBrands && item.brand ? `${brandNames.get(brandKey(item.brand)) ?? item.brand} · ` : ""}
                  {item.code}
                </span>
                <span className={styles.tileName}>{item.name}</span>
                <span className={styles.tileCode}>{tile.color}</span>
                <span className={styles.tilePrice}>
                  {formatMoney(tile.price, language)}{" "}
                  <span className={styles.muted}>{t("exclVat")}</span>
                </span>
                {item.recommendedRetailPrice > 0 && (
                  <span className={styles.tileRrp}>
                    {t("rrp")}: {formatMoney(item.recommendedRetailPrice, language)}
                  </span>
                )}
              </div>
            </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
