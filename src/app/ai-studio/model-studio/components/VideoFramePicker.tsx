"use client";

import { useEffect, useState } from "react";
import { extractVideoFrames, type VideoFrame } from "@/lib/ai-studio/video-frames";
import base from "../../ai-studio.module.css";
import styles from "./model-studio.module.css";

const FRAME_COUNT = 12;

/** Toont beelden uit een filmpje; alleen de gekozen beelden worden modelfoto's. */
export function VideoFramePicker({
  video,
  maxFrames,
  disabled,
  onUse,
  onCancel,
}: {
  video: File;
  maxFrames: number;
  disabled: boolean;
  onUse: (files: File[]) => void;
  onCancel: () => void;
}) {
  const [frames, setFrames] = useState<VideoFrame[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [done, setDone] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    let urls: string[] = [];
    extractVideoFrames(video, FRAME_COUNT, setDone, controller.signal)
      .then((found) => {
        urls = found.map((frame) => frame.url);
        if (controller.signal.aborted) urls.forEach((url) => URL.revokeObjectURL(url));
        else setFrames(found);
      })
      .catch((caught) => {
        if (controller.signal.aborted) return;
        setError(caught instanceof Error ? caught.message : "Het filmpje kon niet worden gelezen.");
      });
    return () => {
      controller.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [video]);

  return (
    <div className={styles.framePicker}>
      {error ? (
        <p className={base.fieldError}>{error}</p>
      ) : frames.length === 0 ? (
        <span className={styles.hint} role="status">
          Beelden uit het filmpje halen… {done} van {FRAME_COUNT}
        </span>
      ) : (
        <>
          <span className={styles.hint}>
            Kies maximaal {maxFrames} {maxFrames === 1 ? "beeld" : "beelden"}: scherp, gezicht van
            voren en opzij, en ten voeten uit. Het filmpje zelf wordt niet bewaard.
          </span>
          <div className={styles.frameGrid}>
            {frames.map((frame, index) => {
              const checked = chosen.includes(frame.id);
              return (
                <label key={frame.id} className={checked ? styles.frameChosen : undefined}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={frame.url} alt={`Beeld ${index + 1} uit het filmpje`} />
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled || (!checked && chosen.length >= maxFrames)}
                    aria-label={`Beeld ${index + 1} gebruiken`}
                    onChange={() =>
                      setChosen((current) =>
                        checked
                          ? current.filter((id) => id !== frame.id)
                          : [...current, frame.id],
                      )
                    }
                  />
                </label>
              );
            })}
          </div>
        </>
      )}
      <div className={styles.formActions}>
        <button
          type="button"
          className={base.secondaryButton}
          disabled={disabled}
          onClick={onCancel}
        >
          {error ? "Sluiten" : "Annuleren"}
        </button>
        {frames.length > 0 && (
          <button
            type="button"
            className={base.primaryButton}
            disabled={disabled || chosen.length === 0}
            onClick={() =>
              onUse(
                frames.filter((frame) => chosen.includes(frame.id)).map((frame) => frame.file),
              )
            }
          >
            {disabled
              ? "Bezig…"
              : `${chosen.length || ""} ${chosen.length === 1 ? "beeld" : "beelden"} gebruiken`.trim()}
          </button>
        )}
      </div>
    </div>
  );
}
