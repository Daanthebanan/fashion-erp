import Link from "next/link";
import styles from "./welcome.module.css";

const instagramUrl = "https://www.instagram.com/stitchfashionerp/";

const texts = {
  nl: {
    title: "Je hele collectie op één plek.",
    intro:
      "STiTch is software voor kledingmerken en importeurs. Je houdt artikelen, orders, inkoop, voorraad en facturen bij in één systeem, per kleur en per maat.",
    instagram: "Volg @stitchfashionerp",
    prices: { label: "Bekijk de prijzen", href: "/welkom/stitch-prijzen.pdf" },
    hint: "Meer weten? Stuur ons een bericht op Instagram.",
    login: "Inloggen",
    language: { label: "English", href: "/welkom/en", code: "en" },
    order: "Voorbeeld van een order",
    customer: "Boutique Voorbeeld",
    status: "Bevestigd",
    units: "Stuks",
    total: "43 stuks",
    rows: [
      { name: "Trui Lune", color: "Ecru", hex: "#efe6d6", sizes: [2, 4, 6, 4, 2] },
      { name: "Trui Lune", color: "Navy", hex: "#1f2f52", sizes: [1, 3, 5, 3, 1] },
      { name: "Jurk Mila", color: "Oker", hex: "#d9a441", sizes: [2, 4, 4, 2, 0] },
    ],
    featuresTitle: "Wat je met STiTch doet",
    features: [
      ["Orders per maat", "Vul aantallen in per kleur en maat en mail de bevestiging."],
      ["Inkoop die klopt", "Zie wat verkocht is, wat besteld is en wat je nog mist."],
      ["Voorraad en levering", "Boek ontvangsten en leveringen, ook in delen."],
      ["Facturen", "Met een QR-code waarmee je klant betaalt."],
      ["Packshots", "Maak van je eigen foto een packshot en pas de kleur aan."],
      ["Shopify", "Zet artikelen, prijzen, foto’s en voorraad door naar je winkel."],
    ],
  },
  en: {
    title: "Your whole collection in one place.",
    intro:
      "STiTch is software for clothing brands and importers. Keep articles, orders, purchasing, stock and invoices in one system, by colour and by size.",
    instagram: "Follow @stitchfashionerp",
    prices: { label: "See the prices", href: "/welkom/stitch-pricing.pdf" },
    hint: "Want to know more? Send us a message on Instagram.",
    login: "Log in",
    language: { label: "Nederlands", href: "/welkom", code: "nl" },
    order: "Example of an order",
    customer: "Example Boutique",
    status: "Confirmed",
    units: "Units",
    total: "43 units",
    rows: [
      { name: "Lune sweater", color: "Ecru", hex: "#efe6d6", sizes: [2, 4, 6, 4, 2] },
      { name: "Lune sweater", color: "Navy", hex: "#1f2f52", sizes: [1, 3, 5, 3, 1] },
      { name: "Mila dress", color: "Ochre", hex: "#d9a441", sizes: [2, 4, 4, 2, 0] },
    ],
    featuresTitle: "What you do with STiTch",
    features: [
      ["Orders by size", "Enter quantities by colour and size and email the confirmation."],
      ["Purchasing that adds up", "See what is sold, what is on order and what you still need."],
      ["Stock and delivery", "Book receipts and deliveries, in parts if needed."],
      ["Invoices", "With a QR code your customer can use to pay."],
      ["Packshots", "Turn your own photo into a packshot and change the colour."],
      ["Shopify", "Pass articles, prices, photos and stock on to your store."],
    ],
  },
} as const;

const sizes = ["XS", "S", "M", "L", "XL"];

export function WelcomePage({ language }: { language: keyof typeof texts }) {
  const t = texts[language];

  return (
    <main className={styles.page} lang={language}>
      <section className={styles.hero}>
        <header className={styles.header}>
          <span className={styles.brand}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/stitch-logo.png" alt="" width={44} height={44} />
            <strong>STiTch</strong> <span>Fashion ERP</span>
          </span>
          <nav className={styles.nav}>
            <Link href={t.language.href} hrefLang={t.language.code} lang={t.language.code}>
              {t.language.label}
            </Link>
            <Link href="/login" className={styles.login}>
              {t.login}
            </Link>
          </nav>
        </header>

        <div className={styles.columns}>
          <div>
            <h1>{t.title}</h1>
            <p className={styles.intro}>{t.intro}</p>
            <div className={styles.actions}>
              <a className={styles.instagram} href={instagramUrl} target="_blank" rel="noopener noreferrer">
                <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <rect x="3" y="3" width="18" height="18" rx="5" />
                  <circle cx="12" cy="12" r="4.2" />
                  <circle cx="17.3" cy="6.7" r="1.1" fill="currentColor" stroke="none" />
                </svg>
                {t.instagram}
              </a>
              <a className={styles.prices} href={t.prices.href} target="_blank" rel="noopener">
                {t.prices.label}
              </a>
            </div>
            <p className={styles.hint}>{t.hint}</p>
          </div>

          <figure className={styles.order} aria-label={t.order}>
            <div className={styles.orderHead}>
              <strong>{t.customer}</strong>
              <span>{t.status}</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th />
                  {sizes.map((size) => (
                    <th key={size}>{size}</th>
                  ))}
                  <th>{t.units}</th>
                </tr>
              </thead>
              <tbody>
                {t.rows.map((row) => (
                  <tr key={row.name + row.color}>
                    <th scope="row">
                      {row.name}
                      <small>
                        <i style={{ background: row.hex }} />
                        {row.color}
                      </small>
                    </th>
                    {row.sizes.map((quantity, index) => (
                      <td key={sizes[index]}>
                        <span>{quantity}</span>
                      </td>
                    ))}
                    <td>{row.sizes.reduce<number>((sum, quantity) => sum + quantity, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>{t.total}</p>
          </figure>
        </div>
        <div className={styles.thread} aria-hidden="true" />
      </section>

      <section className={styles.features}>
        <h2>{t.featuresTitle}</h2>
        <dl>
          {t.features.map(([name, description]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{description}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
