import type { Metadata } from "next";
import { WelcomePage } from "./welcome-page";

export const metadata: Metadata = {
  title: { absolute: "STiTch Fashion ERP | Software voor kledingmerken en importeurs" },
  description:
    "Artikelen, orders, inkoop, voorraad en facturen in één systeem, per kleur en per maat. Voor kledingmerken en importeurs.",
  alternates: { canonical: "/welkom", languages: { nl: "/welkom", en: "/welkom/en" } },
  metadataBase: new URL("https://www.stitchfashionerp.com"),
};

export default function Page() {
  return <WelcomePage language="nl" />;
}
