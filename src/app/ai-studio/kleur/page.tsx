import { ColorStudioClient } from "./components/ColorStudioClient";
import styles from "../ai-studio.module.css";

export default function ColorStudioPage() {
  return (
    <>
      <header className={styles.hero}>
        <div className={styles.heroText}>
          <p className={styles.eyebrow}>Nog geen sample? Toch een foto</p>
          <h1 className={styles.title}>Kleur aanpassen</h1>
          <p className={styles.description}>
            Kies een bestaande productfoto en stel de kleur precies in. Het
            voorbeeld verandert direct mee en kost niets; pas bij Genereren
            maakt de AI er een nieuwe packshot van.
          </p>
        </div>
      </header>

      <ColorStudioClient />
    </>
  );
}
