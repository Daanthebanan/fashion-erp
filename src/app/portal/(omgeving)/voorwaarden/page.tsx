import { requirePortalCustomer } from "@/lib/portal/server";
import { SALES_TERMS_TEXT, SALES_TERMS_TITLE } from "@/lib/legal/sales-terms";
import styles from "../../portal-app.module.css";

export default async function PortalTermsPage() {
  const { t } = await requirePortalCustomer();
  const blocks = SALES_TERMS_TEXT.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);

  return (
    <>
      <h1 className={styles.pageTitle}>{t("termsTitle")}</h1>
      <p className={styles.pageIntro}>
        {t("termsIntro")} {t("termsDutchOnly")}
      </p>
      <section className={styles.card} style={{ maxWidth: 820, lineHeight: 1.6 }}>
        <h2 className={styles.cardTitle}>{SALES_TERMS_TITLE}</h2>
        {blocks.map((block, index) =>
          /^Artikel \d+/.test(block) ? (
            <h3 key={index} style={{ margin: "22px 0 6px", fontSize: 15 }}>
              {block}
            </h3>
          ) : (
            <p key={index} style={{ margin: "0 0 10px", fontSize: 14 }}>
              {block}
            </p>
          ),
        )}
      </section>
    </>
  );
}
