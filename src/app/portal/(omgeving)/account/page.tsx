import { loadMarketingOptIn, loadPortalProfile, requirePortalCustomer } from "@/lib/portal/server";
import { MarketingToggle } from "./marketing-toggle";
import { portalSetLanguage } from "../../actions";
import { PortalPasswordForm } from "./password-form";
import styles from "../../portal-app.module.css";

function address(parts: {
  street: string;
  houseNumber: string;
  houseNumberAddition: string;
  postalCode: string;
  city: string;
  country: string;
}) {
  const line1 = [parts.street, `${parts.houseNumber}${parts.houseNumberAddition}`].filter((v) => v.trim()).join(" ");
  const line2 = [parts.postalCode, parts.city].filter(Boolean).join(" ");
  return [line1, line2, parts.country].filter((v) => v.trim()).join(", ") || "—";
}

export default async function PortalAccountPage() {
  const context = await requirePortalCustomer();
  const { t, language } = context;
  const profile = await loadPortalProfile(context);
  const customer = profile.customer;
  const company = profile.organization.name;

  const rows: [string, string][] = [
    [t("customerNumber"), customer.customerNumber],
    [t("companyData"), customer.companyName],
    [t("contactPerson"), customer.contactPerson],
    [t("email"), customer.email],
    [t("phone"), customer.phone],
    [t("address"), address(customer)],
    ...(customer.deliveryAddress
      ? ([[t("deliveryAddress"), address(customer.deliveryAddress)]] as [string, string][])
      : []),
    [t("vatNumber"), customer.vatNumber],
    [t("cocNumber"), customer.chamberOfCommerceNumber],
    [t("paymentTerm"), `${customer.paymentDays} ${t("days")}`],
  ];

  return (
    <>
      <h1 className={styles.pageTitle}>{t("navAccount")}</h1>
      <p className={styles.pageIntro}>{t("readOnlyNote", { company })}</p>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("companyData")}</h2>
        <dl className={styles.facts}>
          {rows.map(([label, value]) => (
            <div key={label} style={{ display: "contents" }}>
              <dt>{label}</dt>
              <dd>{value || "—"}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>{t("languageSetting")}</h2>
        <form action={portalSetLanguage} style={{ display: "flex", gap: 8 }}>
          <input type="hidden" name="back" value="/portal/account" />
          <select className={styles.select} name="language" defaultValue={language}>
            <option value="nl">Nederlands</option>
            <option value="en">English</option>
          </select>
          <button className={styles.button} type="submit">
            {t("save")}
          </button>
        </form>
      </section>

      <MarketingToggle
        initial={await loadMarketingOptIn(context)}
        texts={{
          title: t("marketingTitle"),
          on: t("marketingOn"),
          off: t("marketingOff"),
          subscribe: t("marketingSubscribe"),
          unsubscribe: t("marketingUnsubscribe"),
          terms: t("termsTitle"),
          failed: t("marketingFailed"),
        }}
      />

      <PortalPasswordForm
        texts={{
          title: t("changePassword"),
          newPassword: t("newPassword"),
          repeatPassword: t("repeatPassword"),
          save: t("save"),
          tooShort: t("passwordTooShort"),
          mismatch: t("passwordMismatch"),
          changed: t("passwordChanged"),
          failed: t("passwordFailed"),
          note: t("passwordNote"),
        }}
      />

      {(profile.organization.email || profile.organization.phone) && (
        <section className={styles.card}>
          <h2 className={styles.cardTitle}>
            {t("contactSupplier")} {company}
          </h2>
          <dl className={styles.facts}>
            {profile.organization.email && (
              <>
                <dt>{t("email")}</dt>
                <dd>
                  <a className={styles.tableLink} href={`mailto:${profile.organization.email}`}>
                    {profile.organization.email}
                  </a>
                </dd>
              </>
            )}
            {profile.organization.phone && (
              <>
                <dt>{t("phone")}</dt>
                <dd>{profile.organization.phone}</dd>
              </>
            )}
          </dl>
        </section>
      )}
    </>
  );
}
