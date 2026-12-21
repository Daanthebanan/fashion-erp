import styles from "../ai-studio.module.css";

export default function AiStudioSettingsPage() {
  return (
    <>
      <header className={styles.hero}>
        <div className={styles.heroText}>
          <p className={styles.eyebrow}>
            Configuratie
          </p>
          <h1 className={styles.title}>
            AI Studio-instellingen
          </h1>
          <p className={styles.description}>
            De providerinstellingen en standaardpresets worden in
            een latere run centraal opgeslagen.
          </p>
        </div>
      </header>

      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <div>
            <h2 className={styles.cardTitle}>
              Moduleconfiguratie
            </h2>
            <p className={styles.cardDescription}>
              Overzicht van de voorbereide AI Studio-onderdelen.
            </p>
          </div>
        </div>

        <div className={styles.cardBody}>
          <div className={styles.settingsList}>
            <div className={styles.settingRow}>
              <div>
                <strong>Beeldprovider</strong>
                <span>
                  OpenAI maakt de packshots (beeldmodel gpt-image-2.6).
                </span>
              </div>
              <div className={styles.pill}>Gekoppeld</div>
            </div>

            <div className={styles.settingRow}>
              <div>
                <strong>Bestandsopslag</strong>
                <span>
                  Bronfoto's en resultaten staan centraal opgeslagen
                  in Supabase Storage.
                </span>
              </div>
              <div className={styles.pill}>Actief</div>
            </div>

            <div className={styles.settingRow}>
              <div>
                <strong>Artikelkoppeling</strong>
                <span>
                  Een goedgekeurd beeld wordt de hoofdafbeelding in
                  het Media Center van het artikel.
                </span>
              </div>
              <div className={styles.pill}>Actief</div>
            </div>

            <div className={styles.settingRow}>
              <div>
                <strong>Model Studio</strong>
                <span>
                  Modelfoto's maken is nog niet beschikbaar.
                </span>
              </div>
              <div className={styles.pill}>Nog niet beschikbaar</div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
