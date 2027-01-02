"use client";

import Link from "next/link";
import { useAccess } from "@/lib/access-client";
import { mayOpenPage } from "@/lib/auth/rights";
import { PageHeader } from "@/components/ui/page-header";
import styles from "./settings.module.css";

const settings = [
  {
    title: "EAN Center",
    description:
      "Importeer gekochte EAN-codes en beheer vrije, toegewezen en geblokkeerde codes.",
    href: "/instellingen/ean-center",
    label: "EAN-beheer",
  },
  {
    title: "Nummerreeksen",
    description:
      "Beheer voorstellen voor artikel-, order-, factuur- en overige documentnummers.",
    href: "/instellingen/nummerreeksen",
    label: "Nummerstructuur",
  },
  {
    title: "Import Center",
    description:
      "Importeer artikelen vanuit Excel of CSV en beheer toekomstige imports.",
    href: "/instellingen/import-center",
    label: "Artikelimport",
  },
  {
    title: "Bedrijfsinstellingen",
    description:
      "Beheer bedrijfsgegevens, bedrijfslogo, prijsinstellingen, nummerreeksen en documenten.",
    href: "/instellingen/bedrijf",
    label: "Bedrijfslogo & gegevens",
  },
  {
    title: "E-mail & documenten",
    description:
      "Beheer eigen afzenderadressen, handtekeningen en standaardinstellingen per documenttype.",
    href: "/instellingen/communicatie",
    label: "Communicatie",
  },
  {
    title: "STiTch-huisstijl",
    description:
      "Bekijk de vaste merk- en systeemhuisstijl van STiTch ERP Fashion Management.",
    href: "/instellingen/huisstijl",
    label: "Vaste systeemstijl",
  },
  {
    title: "Gebruikers en rechten",
    description:
      "Beheer gebruikers en eenvoudige standaardrollen.",
    href: "/instellingen/gebruikers",
    label: "Toegangsbeheer",
  },
  {
    title: "Klantomgeving",
    description:
      "Wholesale-klanten bekijken de collectie, hun prijzen en hun geschiedenis op stitchfashionerp.com/portal.",
    href: "/instellingen/klantomgeving",
    label: "B2B",
  },
  {
    title: "Verkoopvoorwaarden",
    description:
      "De voorwaarden waar klanten mee akkoord gaan en die achter de orderbevestiging staan.",
    href: "/instellingen/verkoopvoorwaarden",
    label: "Documenten",
  },
  {
    title: "Modules",
    description:
      "Schakel optionele onderdelen zoals Productie in of uit.",
    href: "/instellingen/modules",
    label: "Modulair",
  },
  {
    title: "Voorraadlocaties",
    description:
      "Beheer magazijn-, pick-, retour- en overige voorraadlocaties.",
    href: "/instellingen/voorraadlocaties",
    label: "Warehouse",
  },
  {
    title: "Stamgegevens",
    description:
      "Beheer categorieën, kleuren en maten.",
    href: "/instellingen/stamgegevens",
    label: "Artikelen",
  },
  {
    title: "Systeemcontrole",
    description:
      "Controleer de workflow van verkoop, facturatie, retouren, inkoop en historie.",
    href: "/systeemcontrole",
    label: "Workflowcontrole",
  },
  {
    title: "Back-up en herstel",
    description:
      "Exporteer en herstel de lokale STiTch-testgegevens.",
    href: "/instellingen/backup",
    label: "Dataveiligheid",
  },
  {
    title: "Exact Online Bridge",
    description:
      "Klantensynchronisatie, compacte boekingen en betaalstatus.",
    href: "/instellingen/exact-online",
    label: "Sandbox actief",
  },
  {
    title: "Shopify",
    description:
      "Artikelen, prijzen, foto's en voorraad naar de webshop.",
    href: "/instellingen/shopify",
    label: "Fase 1",
  },
];

export default function SettingsPage() {
  const access = useAccess();
  const visible = settings.filter(
    (setting) => !access || mayOpenPage(access.rights, setting.href),
  );

  return (
    <div>
      <PageHeader
        eyebrow="Beheer"
        title="Instellingen"
        description="Beheer STiTch ERP vanuit één overzicht."
      />

      <section className={styles.grid}>
        {visible.map((setting) => (
          <Link
            key={setting.title}
            href={setting.href}
            className={`content-card ${styles.card} ${styles.clickable}`}
          >
            <h2>{setting.title}</h2>
            <p>{setting.description}</p>
            <span>{setting.label} →</span>
          </Link>
        ))}
      </section>
    </div>
  );
}
