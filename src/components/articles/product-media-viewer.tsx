"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import styles from "./product-media-viewer.module.css";

type Item = {
  assetId: string;
  name: string;
  versionNumber: number;
  signedUrl: string | null;
  isPrimary: boolean;
};

/**
 * Foto's op de artikelkaart, alleen om te bekijken: de hoofdafbeelding groot,
 * de rest klein eronder. Klik op een foto om hem groot te zien. Aanpassen,
 * verplaatsen en verwijderen gebeurt in de bibliotheek.
 */
export function ProductMediaViewer({
  productId,
  productName,
  layout = "all",
}: {
  productId: string;
  productName: string;
  /** "main": alleen de hoofdafbeelding; "strip": alleen de andere foto's over de volle breedte. */
  layout?: "all" | "main" | "strip";
}) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/media/products/${encodeURIComponent(productId)}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : []))
      .then((body: unknown) => {
        if (active) setItems(Array.isArray(body) ? (body as Item[]).filter((item) => item.signedUrl) : []);
      })
      .catch(() => active && setItems([]));
    return () => {
      active = false;
    };
  }, [productId]);

  const photos = items
    ? [...items].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
    : [];

  const close = useCallback(() => setOpen(null), []);
  const step = useCallback(
    (delta: number) =>
      setOpen((current) => (current === null ? null : (current + delta + photos.length) % photos.length)),
    [photos.length],
  );

  useEffect(() => {
    if (open === null) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") close();
      if (event.key === "ArrowRight") step(1);
      if (event.key === "ArrowLeft") step(-1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, step]);

  if (items === null) return layout === "strip" ? null : <p className={styles.muted}>Foto&apos;s laden…</p>;

  const [main, ...rest] = photos;
  if (layout === "strip" && rest.length === 0) return null;
  const showMain = layout !== "strip";
  const showThumbs = layout !== "main";

  return (
    <div className={`${styles.viewer} ${layout === "strip" ? `content-card ${styles.strip}` : ""}`}>
      {main ? (
        <>
          {showMain && (
          <button type="button" className={styles.main} onClick={() => setOpen(0)} aria-label="Hoofdafbeelding groot bekijken">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={main.signedUrl ?? ""} alt={`${productName} – hoofdafbeelding`} />
          </button>
          )}
          {showThumbs && rest.length > 0 && (
            <div className={styles.thumbs}>
              {rest.map((item, index) => (
                <button
                  key={item.assetId}
                  type="button"
                  className={styles.thumb}
                  onClick={() => setOpen(index + 1)}
                  aria-label={`Foto ${index + 2} groot bekijken`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={item.signedUrl ?? ""} alt={`${productName} – foto ${index + 2}`} loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <p className={styles.muted}>Nog geen foto&apos;s.</p>
      )}

      {showMain && (
      <Link className={styles.manage} href={`/ai-studio/bibliotheek/${encodeURIComponent(productId)}`}>
        Foto&apos;s beheren in de bibliotheek →
      </Link>
      )}

      {open !== null && photos[open] && (
        <div className={styles.lightbox} role="dialog" aria-modal="true" aria-label="Foto groot" onClick={close}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photos[open].signedUrl ?? ""}
            alt={`${productName} – foto ${open + 1}`}
            onClick={(event) => event.stopPropagation()}
          />
          <button type="button" className={styles.close} onClick={close} aria-label="Sluiten">
            ×
          </button>
          {photos.length > 1 && (
            <>
              <button
                type="button"
                className={`${styles.nav} ${styles.prev}`}
                onClick={(event) => {
                  event.stopPropagation();
                  step(-1);
                }}
                aria-label="Vorige foto"
              >
                ‹
              </button>
              <button
                type="button"
                className={`${styles.nav} ${styles.next}`}
                onClick={(event) => {
                  event.stopPropagation();
                  step(1);
                }}
                aria-label="Volgende foto"
              >
                ›
              </button>
              <span className={styles.counter}>
                {open + 1} / {photos.length}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}
