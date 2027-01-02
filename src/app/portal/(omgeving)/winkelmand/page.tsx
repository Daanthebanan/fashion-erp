import {
  colorKey,
  loadPortalCatalog,
  loadPortalColorImages,
  loadPortalProfile,
  requirePortalCustomer,
} from "@/lib/portal/server";
import { earliestDeliveryDate } from "@/lib/portal/delivery-date";
import { loadMarketingOptIn } from "@/lib/portal/server";
import { formatDate } from "@/lib/portal/i18n";
import { loadSalesTerms } from "@/lib/legal/sales-terms-server";
import { getAdminClient } from "@/lib/supabase/admin";
import { CartView, type Suggestion } from "./cart-view";
import styles from "../../portal-app.module.css";

export default async function PortalCartPage() {
  const context = await requirePortalCustomer();
  const { t, language } = context;
  const profile = await loadPortalProfile(context);
  const [catalog, colorImages] = await Promise.all([
    loadPortalCatalog(context, profile),
    loadPortalColorImages(context),
  ]);
  const earliest = earliestDeliveryDate();
  const [marketingOptedIn, terms] = await Promise.all([
    loadMarketingOptIn(context),
    loadSalesTerms(getAdminClient(), context.active.organizationId),
  ]);

  // Foto per artikel en kleur (voorkant), vers opgehaald: links in de browser
  // verlopen na een uur.
  const productsWithColorPhotos = new Set([...colorImages.keys()].map((key) => key.split("|")[0]));
  const images: Record<string, string> = {};
  const sizeOrder: Record<string, string[]> = {};
  const details: Record<string, { brand: string; season: string; rrp: number; colorCode: string }> = {};
  const tiles: Suggestion[] = [];
  for (const article of catalog) {
    sizeOrder[article.id] = article.sizes;
    for (const color of article.colors) {
      const url =
        colorImages.get(colorKey(article.id, color)) ??
        (productsWithColorPhotos.has(article.id) ? "" : article.imageUrl);
      images[colorKey(article.id, color)] = url;
      const variants = article.variants.filter((variant) => variant.color === color);
      details[colorKey(article.id, color)] = {
        brand: article.brand,
        season: article.collection,
        rrp: article.recommendedRetailPrice,
        colorCode: variants.find((variant) => variant.colorCode)?.colorCode ?? "",
      };
      if (!variants.length || variants.every((variant) => variant.soldOut)) continue;
      tiles.push({
        productId: article.id,
        collection: article.collection,
        name: article.name,
        color,
        price: Math.min(...variants.map((variant) => variant.price)),
        imageUrl: url,
      });
    }
  }

  return (
    <>
      <h1 className={styles.pageTitle}>{t("navCart")}</h1>
      <CartView
        organizationId={context.active.organizationId}
        language={language}
        earliestDate={earliest}
        shippingFreeFrom={profile.settings.shippingFreeFrom}
        shippingCosts={profile.settings.shippingCosts}
        images={images}
        sizeOrder={sizeOrder}
        details={details}
        suggestions={tiles}
        marketingOptedIn={marketingOptedIn}
        termsVersionId={terms?.id ?? ""}
        texts={{
          empty: t("cartEmpty"),
          termsAccept: t("termsAccept"),
          signature: t("signature"),
          signatureHint: t("signatureHint"),
          signatureClear: t("signatureClear"),
          signerName: t("signerName"),
          errorSignature: t("errorSignature"),
          termsLink: t("termsLink"),
          errorTerms: t("errorTerms"),
          errorTermsChanged: t("errorTermsChanged"),
          errorTermsMissing: t("errorTermsMissing"),
          marketingOptIn: t("marketingOptIn"),
          continueShopping: t("continueShopping"),
          remove: t("remove"),
          color: t("color"),
          size: t("size"),
          quantity: t("quantity"),
          unitPrice: t("unitPrice"),
          total: t("total"),
          subtotal: t("subtotal"),
          shipping: t("shipping"),
          free: t("freeShipping"),
          freeReached: t("freeShippingReached"),
          freeProgress: t("freeShippingProgress", { amount: "{amount}" }),
          vat: t("vat"),
          deliveryDate: t("deliveryDate"),
          earliest: t("earliestDate", { date: formatDate(earliest, language) }),
          notes: t("notes"),
          place: t("placeOrder"),
          placing: t("placing"),
          exclVat: t("exclVat"),
          errorEmpty: t("errorEmpty"),
          errorDate: t("errorDate", { date: formatDate(earliest, language) }),
          errorNotEnough: t("errorNotEnough"),
          errorUnavailable: t("errorUnavailable"),
          errorGeneric: t("errorGeneric"),
          completeOrder: t("completeOrder"),
          completeOrderIntro: t("completeOrderIntro"),
          itemsInCart: t("itemsInCart", { count: "{count}" }),
          pieces: t("pieces"),
          amount: t("total"),
          brand: t("brand"),
          season: t("collection"),
          colorCode: t("colorCode"),
          salesPrice: t("yourPrice"),
          rrp: t("rrpShort"),
        }}
      />
    </>
  );
}
