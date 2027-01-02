import { requirePortalCustomer } from "@/lib/portal/server";
import { isSalesTermsHeading, salesTermsParagraphs } from "@/lib/legal/sales-terms";
import { loadSalesTerms } from "@/lib/legal/sales-terms-server";
import { getAdminClient } from "@/lib/supabase/admin";
import styles from "../../portal-app.module.css";

export default async function PortalTermsPage() {
  const { t, active } = await requirePortalCustomer();
  const terms = await loadSalesTerms(getAdminClient(), active.organizationId);

  return (
    <>
      <h1 className={styles.pageTitle}>{t("termsTitle")}</h1>
      <p className={styles.pageIntro}>
        {terms ? `${t("termsIntro")} ${t("termsDutchOnly")}` : t("errorTermsMissing")}
      </p>
      {terms && <section className={styles.card} style={{ maxWidth: 820, lineHeight: 1.6 }}>
        <h2 className={styles.cardTitle}>{terms.title}</h2>
        {salesTermsParagraphs(terms.body).map((block, index) =>
          isSalesTermsHeading(block) ? (
            <h3 key={index} style={{ margin: "22px 0 6px", fontSize: 15 }}>
              {block}
            </h3>
          ) : (
            <p key={index} style={{ margin: "0 0 10px", fontSize: 14 }}>
              {block}
            </p>
          ),
        )}
      </section>}
    </>
  );
}
