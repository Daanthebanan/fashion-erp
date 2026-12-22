import { ModelStudioClient } from "./components/ModelStudioClient";
import styles from "../ai-studio.module.css";

type PageProps = {
  searchParams: Promise<{
    packshots?: string;
  }>;
};

export default async function ModelStudioPage({ searchParams }: PageProps) {
  const { packshots } = await searchParams;
  const initialPackshotIds = (packshots ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  return (
    <>
      <header className={styles.hero}>
        <div className={styles.heroText}>
          <p className={styles.eyebrow}>Fotoshoots met vaste modellen</p>
          <h1 className={styles.title}>Model Studio</h1>
          <p className={styles.description}>
            Laat een vast Ophea-model een outfit van goedgekeurde packshots
            dragen, standaard van voren, opzij en van achteren, op een
            locatie naar keuze. Goedgekeurde modelfoto&apos;s komen in de
            Bibliotheek en in het Media Center van elk artikel uit de outfit.
          </p>
        </div>
      </header>

      <ModelStudioClient initialPackshotIds={initialPackshotIds} />
    </>
  );
}
