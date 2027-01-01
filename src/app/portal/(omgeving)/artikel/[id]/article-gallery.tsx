"use client";

import Link from "next/link";
import { useState } from "react";
import styles from "../../../portal-app.module.css";

type Image = { url: string; color: string; role: string; side: "FRONT" | "BACK"; ai: boolean };

/**
 * Per kleur alleen: packshot voorkant, packshot achterkant en één
 * AI-modelfoto. Is bij geen enkele packshot een achterkant aangegeven, dan
 * geldt de tweede packshot als achterkant.
 */
function showcase(images: Image[]) {
  const packshots = images.filter((image) => image.role === "PACKSHOT");
  const front = packshots.find((image) => image.side === "FRONT");
  const back =
    packshots.find((image) => image.side === "BACK") ??
    (packshots.some((image) => image.side === "BACK") ? undefined : packshots.filter((image) => image !== front)[0]);
  const model = images.find((image) => image.role === "MODEL" && image.ai);
  return [front, back, model].filter((image): image is Image => Boolean(image));
}

/**
 * Productpagina zoals in de webshop: grote foto met kleine foto's eronder en
 * kleurknoppen. De gekozen kleur staat in het adres (?kleur=), zodat ook de
 * maten en prijzen op de pagina bij die kleur horen.
 */
export function ArticleGallery({
  images,
  colors,
  color,
  baseHref,
  fallbackUrl,
  alt,
  colorLabel,
  code,
}: {
  images: Image[];
  colors: string[];
  color: string;
  baseHref: string;
  fallbackUrl: string;
  alt: string;
  colorLabel: string;
  code: string;
}) {
  const [index, setIndex] = useState(0);

  const hasColorPhotos = images.some((image) => image.color);
  // Nooit de foto van een andere kleur. Zonder foto's per kleur: dezelfde
  // keuze uit de foto's zonder kleur.
  const visible = showcase(hasColorPhotos ? images.filter((image) => image.color === color) : images);
  const main =
    visible[Math.min(index, Math.max(visible.length - 1, 0))]?.url ?? (hasColorPhotos ? "" : fallbackUrl);

  return (
    <div>
      <div className={styles.articleImage}>
        {main ? (
          <img src={main} alt={`${alt}${color ? ` – ${color}` : ""}`} />
        ) : (
          <div className={styles.noImage}>
            {code}
            {color ? ` · ${color}` : ""}
          </div>
        )}
      </div>

      {visible.length > 1 && (
        <div className={styles.thumbs}>
          {visible.map((image, position) => (
            <button
              key={`${image.url}-${position}`}
              type="button"
              className={`${styles.thumb} ${position === index ? styles.thumbActive : ""}`}
              onClick={() => setIndex(position)}
              aria-label={`${alt} ${position + 1}`}
            >
              <img src={image.url} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}

      {colors.length > 1 && (
        <div style={{ marginTop: 12 }}>
          <div className={styles.muted} style={{ marginBottom: 6 }}>
            {colorLabel}: <strong style={{ color: "var(--text-primary)" }}>{color}</strong>
          </div>
          <div className={styles.swatches}>
            {colors.map((value) => (
              <Link
                key={value}
                href={`${baseHref}?kleur=${encodeURIComponent(value)}`}
                className={`${styles.swatch} ${value === color ? styles.swatchActive : ""}`}
                aria-current={value === color ? "true" : undefined}
                scroll={false}
              >
                {value}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
