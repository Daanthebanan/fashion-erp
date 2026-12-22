"use client";

import { useState } from "react";
import base from "../../ai-studio.module.css";
import styles from "./model-studio.module.css";

/** Feedback in eigen woorden; levert een nieuwe versie van dezelfde pose op. */
export function ShotFeedback({
  disabled,
  onSubmit,
}: {
  disabled: boolean;
  onSubmit: (comment: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        className={base.secondaryButton}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        Feedback geven
      </button>
    );
  }

  return (
    <form
      className={styles.feedback}
      onSubmit={async (event) => {
        event.preventDefault();
        setSending(true);
        const started = await onSubmit(comment.trim());
        setSending(false);
        if (started) {
          setComment("");
          setOpen(false);
        }
      }}
    >
      <textarea
        className={base.textarea}
        value={comment}
        maxLength={1000}
        aria-label="Wat moet er anders?"
        placeholder="Bijvoorbeeld: het truitje mag iets strakker langs het lijf lopen."
        onChange={(event) => setComment(event.target.value)}
      />
      <div className={styles.shotActions}>
        <button
          type="submit"
          className={base.primaryButton}
          disabled={disabled || sending || !comment.trim()}
        >
          Nieuwe versie maken
        </button>
        <button type="button" className={base.secondaryButton} onClick={() => setOpen(false)}>
          Annuleren
        </button>
      </div>
    </form>
  );
}
