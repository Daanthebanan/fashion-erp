import type { Metadata } from "next";
import { WelcomePage } from "../welcome-page";

export const metadata: Metadata = {
  title: { absolute: "STiTch Fashion ERP | Software for clothing brands and importers" },
  description:
    "Articles, orders, purchasing, stock and invoices in one system, by colour and by size. For clothing brands and importers.",
  alternates: { canonical: "/welkom/en", languages: { nl: "/welkom", en: "/welkom/en" } },
  metadataBase: new URL("https://www.stitchfashionerp.com"),
};

export default function Page() {
  return <WelcomePage language="en" />;
}
