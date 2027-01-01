import Link from "next/link";
import { notFound } from "next/navigation";
import {
  loadPortalArticleImages,
  loadPortalCatalog,
  loadPortalProfile,
  requirePortalCustomer,
} from "@/lib/portal/server";
import { ArticleGallery } from "./article-gallery";
import { OrderMatrix } from "./order-matrix";
import { formatMoney, formatMonth } from "@/lib/portal/i18n";
import styles from "../../../portal-app.module.css";

export default async function PortalArticlePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ kleur?: string }>;
}) {
  const { id } = await params;
  const { kleur } = await searchParams;
  const context = await requirePortalCustomer();
  const { t, language } = context;
  const profile = await loadPortalProfile(context);
  const articles = await loadPortalCatalog(context, profile);
  const article = articles.find((item) => item.id === id);
  if (!article) notFound();
  const images = await loadPortalArticleImages(context, article.id);
  // De gekozen kleur (uit de collectie of de kleurknoppen); anders de eerste.
  const selectedColor = article.colors.includes(String(kleur ?? "")) ? String(kleur) : (article.colors[0] ?? "");
  const colorVariants = article.variants.filter((variant) => !selectedColor || variant.color === selectedColor);
  const colorPrice = colorVariants.length
    ? Math.min(...colorVariants.map((variant) => variant.price))
    : article.price;

  const discount = Number(profile.customer.discountPercentage) || 0;

  return (
    <>
      <p style={{ margin: "0 0 12px" }}>
        <Link className={styles.tableLink} href="/portal/collectie">
          ← {t("back")}
        </Link>
      </p>

      <div className={styles.articleLayout}>
        <ArticleGallery
          images={images}
          key={selectedColor}
          colors={article.colors}
          color={selectedColor}
          baseHref={`/portal/artikel/${article.id}`}
          fallbackUrl={article.imageUrl}
          alt={article.name}
          colorLabel={t("color")}
          code={article.code}
        />

        <section className={styles.card}>
          <span className={styles.tileCode}>{article.code}</span>
          <h1 className={styles.pageTitle}>{article.name}</h1>

          <div className={styles.priceLarge}>
            {formatMoney(colorPrice, language)}{" "}
            <span className={styles.muted}>{t("exclVat")}</span>
          </div>
          <div className={styles.muted}>
            {t("yourPrice")}
            {discount > 0 && `, ${t("discountIncluded", { percentage: discount.toLocaleString(language === "en" ? "en-GB" : "nl-NL") })}`}
          </div>

          <dl className={styles.facts}>
            {article.recommendedRetailPrice > 0 && (
              <>
                <dt>{t("rrp")}</dt>
                <dd>{formatMoney(article.recommendedRetailPrice, language)}</dd>
              </>
            )}
            {article.collection && (
              <>
                <dt>{t("collection")}</dt>
                <dd>{article.collection}</dd>
              </>
            )}
            {article.category && (
              <>
                <dt>{t("category")}</dt>
                <dd>{article.category}</dd>
              </>
            )}
            {article.material && (
              <>
                <dt>{t("material")}</dt>
                <dd>{article.material}</dd>
              </>
            )}
            {article.fit && (
              <>
                <dt>{t("fit")}</dt>
                <dd>{article.fit}</dd>
              </>
            )}
          </dl>

          {article.description && <p style={{ fontSize: 14 }}>{article.description}</p>}

          <h2 className={styles.cardTitle} style={{ marginTop: 20 }}>
            {t("available")}
          </h2>
          <OrderMatrix
            organizationId={context.active.organizationId}
            article={{ id: article.id, code: article.code, name: article.name, imageUrl: article.imageUrl }}
            color={selectedColor}
            sizes={article.sizes}
            variants={colorVariants.map((variant) => ({
              id: variant.id,
              size: variant.size,
              available: variant.available,
              soldOut: variant.soldOut,
              price: variant.price,
              inStock: variant.inStock,
              preOrder: variant.preOrder,
              expected: formatMonth(variant.expectedDate, language),
            }))}
            maxVisible={profile.settings.maxVisiblePerSize}
            language={language}
            texts={{
              size: t("size"),
              available: t("available"),
              soldOut: t("soldOut"),
              addToCart: t("addToCart"),
              added: t("addedToCart"),
              pieces: t("pieces"),
              toCart: t("navCart"),
              addedShort: t("addedShort"),
              chooseQuantity: t("chooseQuantity"),
              delivery: t("availability"),
              inStock: t("inStockLabel"),
              preOrder: t("preOrderLabel"),
            }}
          />
        </section>
      </div>
    </>
  );
}
