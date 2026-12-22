"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import base from "../../ai-studio.module.css";
import styles from "./model-studio.module.css";

const ZOOM_LEVELS = [1, 1.5, 2, 3, 4];

/** Foto groot bekijken: klik op een plek om daar in te zoomen, scroll om te schuiven. */
export function PhotoViewer({
  url,
  title,
  onClose,
}: {
  url: string;
  title: string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  // Punt van de foto (0 tot 1) dat na het zoomen in het midden komt.
  const focusRef = useRef({ x: 0.5, y: 0.5 });
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  useLayoutEffect(() => {
    const area = areaRef.current;
    const image = area?.querySelector("img");
    if (!area || !image) return;
    area.scrollLeft =
      image.offsetLeft + image.offsetWidth * focusRef.current.x - area.clientWidth / 2;
    area.scrollTop =
      image.offsetTop + image.offsetHeight * focusRef.current.y - area.clientHeight / 2;
  }, [zoom]);

  function step(direction: 1 | -1) {
    const area = areaRef.current;
    const image = area?.querySelector("img");
    if (area && image) {
      focusRef.current = {
        x: (area.scrollLeft + area.clientWidth / 2 - image.offsetLeft) / image.offsetWidth,
        y: (area.scrollTop + area.clientHeight / 2 - image.offsetTop) / image.offsetHeight,
      };
    }
    const next = ZOOM_LEVELS[ZOOM_LEVELS.indexOf(zoom) + direction];
    if (next) setZoom(next);
  }

  return (
    <dialog ref={dialogRef} className={styles.viewer} aria-label={title} onClose={onClose}>
      <div className={styles.viewerBar}>
        <strong>{title}</strong>
        <span className={styles.viewerButtons}>
          <button
            type="button"
            className={base.secondaryButton}
            aria-label="Uitzoomen"
            disabled={zoom === ZOOM_LEVELS[0]}
            onClick={() => step(-1)}
          >
            −
          </button>
          <span aria-live="polite">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className={base.secondaryButton}
            aria-label="Inzoomen"
            disabled={zoom === ZOOM_LEVELS[ZOOM_LEVELS.length - 1]}
            onClick={() => step(1)}
          >
            +
          </button>
          <button
            type="button"
            className={base.secondaryButton}
            onClick={() => dialogRef.current?.close()}
          >
            Sluiten
          </button>
        </span>
      </div>
      <div ref={areaRef} className={styles.viewerArea}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={title}
          style={{ height: `${zoom * 100}%`, cursor: zoom === 1 ? "zoom-in" : "zoom-out" }}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            focusRef.current = {
              x: (event.clientX - box.left) / box.width,
              y: (event.clientY - box.top) / box.height,
            };
            setZoom(zoom === 1 ? 3 : 1);
          }}
        />
      </div>
    </dialog>
  );
}
