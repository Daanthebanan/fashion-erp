"use client";

import { useState } from "react";
import styles from "./article-media-library.module.css";

type Article = { id: string; code: string; name: string };

export type MovedPhoto = {
  articleId: string;
  articleCode: string;
  articleName: string;
  versionNumber: number;
  colorCleared: boolean;
  wasPrimary: boolean;
  promoted: boolean;
  modelShots: number;
};

function errorText(body: unknown, fallback: string) {
  return body && typeof body === "object" && "error" in body
    ? String((body as { error?: unknown }).error ?? fallback)
    : fallback;
}

/** Voor een packshot die bij het verkeerde artikel is gemaakt. */
export function MoveToArticle({
  jobId,
  articleId,
  isPrimary,
  onMoved,
}: {
  jobId: string;
  articleId: string;
  isPrimary: boolean;
  onMoved: (moved: MovedPhoto) => void;
}) {
  const [articles, setArticles] = useState<Article[] | null>(null);
  const [open, setOpen] = useState(false);
  const [targetId, setTargetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function show() {
    setOpen(true);
    setError("");
    if (articles) return;
    try {
      const response = await fetch("/api/articles", { cache: "no-store" });
      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok || !Array.isArray(body)) {
        throw new Error(errorText(body, "De artikelen konden niet worden geladen."));
      }
      setArticles(
        (body as Article[])
          .filter((article) => article.id !== articleId)
          .sort((first, second) => first.name.localeCompare(second.name, "nl")),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Laden is mislukt.");
    }
  }

  async function move() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        `/api/ai-studio/jobs/${encodeURIComponent(jobId)}/article`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ articleId: targetId }),
        },
      );
      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok || !body) {
        throw new Error(errorText(body, "De foto kon niet worden verplaatst."));
      }
      onMoved(body as MovedPhoto);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Verplaatsen is mislukt.");
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        type="button"
        className={styles.secondaryButton}
        onClick={() => void show()}
      >
        Verplaats naar ander artikel
      </button>
    );
  }

  return (
    <div className={styles.moveBox}>
      <label className={styles.colorField}>
        <span>Verplaats naar</span>
        <select
          value={targetId}
          disabled={!articles || busy}
          onChange={(event) => setTargetId(event.target.value)}
        >
          <option value="">
            {articles || error ? "Kies het juiste artikel" : "Artikelen laden..."}
          </option>
          {articles?.map((article) => (
            <option key={article.id} value={article.id}>
              {article.name} · {article.code}
            </option>
          ))}
        </select>
      </label>
      {isPrimary && (
        <p>
          Dit is nu de hoofdafbeelding. Na het verplaatsen neemt de volgende
          packshot van dit artikel dat over, als die er is.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.primaryButton}
          disabled={!targetId || busy}
          onClick={() => void move()}
        >
          {busy ? "Verplaatsen..." : "Verplaats foto"}
        </button>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={busy}
          onClick={() => setOpen(false)}
        >
          Annuleren
        </button>
      </div>
    </div>
  );
}
