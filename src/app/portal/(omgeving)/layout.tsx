import type { ReactNode } from "react";
import Link from "next/link";
import { getPortalContext } from "@/lib/portal/server";
import { portalLogout, portalSetLanguage, portalSwitchCompany } from "../actions";
import { LanguageButton, PortalNav } from "./portal-nav";
import styles from "../portal-app.module.css";

export const dynamic = "force-dynamic";

export default async function PortalLayout({ children }: { children: ReactNode }) {
  const context = await getPortalContext();
  const { t, active, memberships, language } = context;

  return (
    <div className={styles.shell}>
      <header className={styles.topbar}>
        <div className={styles.topbarInner}>
          <Link className={styles.brand} href="/portal">
            {active?.displayName ?? t("portalName")}
          </Link>

          {active && (
            <PortalNav
              items={[
                { href: "/portal", label: t("navHome"), exact: true },
                { href: "/portal/collectie", label: t("navCollection") },
                { href: "/portal/geschiedenis", label: t("navHistory") },
                { href: "/portal/account", label: t("navAccount") },
                { href: "/portal/winkelmand", label: t("navCart") },
              ]}
            />
          )}

          <div className={styles.topbarRight}>
            {active && <span className={styles.customerName}>{active.customerName}</span>}

            {memberships.length > 1 && (
              <form action={portalSwitchCompany}>
                <label className={styles.customerName} htmlFor="portal-company">
                  {t("switchCompany")}
                </label>
                <select
                  id="portal-company"
                  className={styles.topbarSelect}
                  name="organizationId"
                  defaultValue={active?.organizationId}
                >
                  {memberships.map((item) => (
                    <option key={item.organizationId} value={item.organizationId}>
                      {item.displayName}
                    </option>
                  ))}
                </select>
                <button className={styles.topbarButton} type="submit">
                  OK
                </button>
              </form>
            )}

            <LanguageButton
              action={portalSetLanguage}
              next={language === "nl" ? "en" : "nl"}
              label={language === "nl" ? "EN" : "NL"}
              title={t("language")}
              className={styles.topbarButton}
            />

            <form action={portalLogout}>
              <button className={styles.topbarButton} type="submit">
                {t("logout")}
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        {active ? children : <div className={styles.notice}>{t("noAccess")}</div>}
      </main>
      <footer className={styles.footer}>
        <Link href="/portal/voorwaarden">{t("termsTitle")}</Link> · {t("poweredBy")}
      </footer>
    </div>
  );
}
