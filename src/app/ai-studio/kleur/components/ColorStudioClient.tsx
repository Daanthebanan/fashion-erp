"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { GeneratedAssetActions } from "../../product-studio/components/GeneratedAssetActions";
import studio from "../../ai-studio.module.css";
import styles from "./color-studio.module.css";
import {
  changeColorCodes,
  colorCodeKey,
  findColorCode,
  loadColorCodes,
  parseColorValue,
  type ColorCode,
} from "@/lib/ai-studio/color-codes";
import { COLOR_PALETTE, paletteHex } from "@/lib/ai-studio/color-palette";
import { sameColorName, type PhotoColor } from "@/lib/ai-studio/photo-color";
import {
  analyzeGarment,
  colorDistance,
  colorShades,
  DEFAULT_DEPTH,
  DEFAULT_REACH,
  garmentHex,
  hexToHsl,
  hslToHex,
  recolorFileName,
  recolorGarment,
  recolorHexFromPreset,
  usedColors,
  type GarmentAnalysis,
  type Hsl,
  type UsedColor,
} from "@/lib/ai-studio/recolor";
import { saveSourceImage } from "@/lib/ai-studio/upload-source-image";

type Packshot = {
  id: string;
  articleId: string;
  articleCode: string;
  articleName: string;
  type: string;
  status: string;
  assetStatus: string;
  versionNumber: number;
  resultUrl: string | null;
  pose: string;
  colorName: string;
  presetName: string;
  sourceFileName: string;
  /** Eigen upload uit het Media Center, geen versie uit AI Studio. */
  isUpload?: boolean;
  articleColors: Record<string, PhotoColor[]>;
};

type Result = {
  id: string;
  sourceUrl: string | null;
  resultUrl: string;
  colorName: string;
  isBack: boolean;
  targetHex: string;
  measuredHex: string;
};

const PREVIEW_SIZE = 900;
// Gelijk aan MAX_RECOLOR_SIZE op de server; packshots uit AI Studio zijn kleiner.
const FULL_SIZE = 2048;

const RECOLOR_EVERYTHING =
  "Laat ook knopen, biezen en andere details in de gekozen kleur meekleuren, maar houd het label zoals het is.";

function readError(body: unknown, fallback: string) {
  return body && typeof body === "object" && "error" in body
    ? String((body as { error?: unknown }).error ?? fallback)
    : fallback;
}

async function loadPackshots() {
  const response = await fetch("/api/ai-studio/jobs", { cache: "no-store" });
  const body = (await response.json().catch(() => null)) as unknown;
  if (!response.ok || !Array.isArray(body)) {
    throw new Error(readError(body, "De productfoto's konden niet worden geladen."));
  }
  return (body as Packshot[]).filter(
    (job) =>
      job.type === "PRODUCT_SHOT" &&
      job.status === "COMPLETED" &&
      job.resultUrl &&
      job.articleId,
  );
}

async function loadUploads(): Promise<Packshot[]> {
  const response = await fetch("/api/ai-studio/uploads", { cache: "no-store" });
  const body = (await response.json().catch(() => null)) as unknown;
  if (!response.ok || !Array.isArray(body)) {
    throw new Error(readError(body, "Je eigen uploads konden niet worden geladen."));
  }
  return (
    body as {
      id: string;
      articleId: string;
      articleCode: string;
      articleName: string;
      colorName: string;
      imageUrl: string;
      articleColors: PhotoColor[];
    }[]
  ).map(({ imageUrl, articleColors, ...upload }) => ({
    ...upload,
    type: "PRODUCT_SHOT",
    status: "COMPLETED",
    assetStatus: "",
    versionNumber: 0,
    resultUrl: imageUrl,
    pose: "FRONT",
    presetName: "",
    sourceFileName: "",
    isUpload: true,
    articleColors: { [upload.articleId]: articleColors },
  }));
}

/** Zonder maxSize zo groot als de foto naar de AI gaat. */
async function analyzeImage(url: string, maxSize = FULL_SIZE) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("De foto kon niet worden geladen. Ververs de pagina.");
  }
  const bitmap = await createImageBitmap(await response.blob());
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Je browser kan deze foto niet bewerken.");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  return analyzeGarment(data, canvas.width, canvas.height);
}

function paint(
  canvas: HTMLCanvasElement,
  analysis: GarmentAnalysis,
  settings: { hex: string; depth: number; reach: number },
) {
  canvas.width = analysis.width;
  canvas.height = analysis.height;
  canvas
    .getContext("2d")
    ?.putImageData(
      new ImageData(
        recolorGarment(analysis, settings),
        analysis.width,
        analysis.height,
      ),
      0,
      0,
    );
}

export function ColorStudioClient() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [aiPackshots, setPackshots] = useState<Packshot[]>([]);
  const [uploads, setUploads] = useState<Packshot[]>([]);
  const [uploadSide, setUploadSide] = useState("FRONT");
  const packshots = useMemo(
    () => [...aiPackshots, ...uploads],
    [aiPackshots, uploads],
  );
  const [loading, setLoading] = useState(true);
  const [articleId, setArticleId] = useState("");
  const [photoId, setPhotoId] = useState("");
  const [analysis, setAnalysis] = useState<{
    photoId: string;
    data: GarmentAnalysis;
  } | null>(null);

  const [hex, setHex] = useState("#1b2a4a");
  // Apart van hex: bij grijs of wit zou de tint anders steeds terugspringen.
  const [hsl, setHsl] = useState<Hsl>(() => hexToHsl("#1b2a4a"));
  const [depth, setDepth] = useState(DEFAULT_DEPTH);
  const [reach, setReach] = useState(DEFAULT_REACH);
  const [colorName, setColorName] = useState("");
  const [instructions, setInstructions] = useState("");

  const [codes, setCodes] = useState<ColorCode[]>([]);
  const [codeInput, setCodeInput] = useState("");
  const [codeMessage, setCodeMessage] = useState("");
  const [codeName, setCodeName] = useState("");
  const [savingCode, setSavingCode] = useState(false);

  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const [jobs, ownUploads, savedCodes] = await Promise.allSettled([
        loadPackshots(),
        loadUploads(),
        loadColorCodes(),
      ]);
      if (cancelled) return;

      if (jobs.status === "fulfilled") {
        setPackshots(jobs.value);
      } else {
        setError(jobs.reason instanceof Error ? jobs.reason.message : "Laden is mislukt.");
      }
      // Zonder uploads is de rest van het scherm gewoon bruikbaar.
      if (ownUploads.status === "fulfilled") setUploads(ownUploads.value);
      if (savedCodes.status === "fulfilled") setCodes(savedCodes.value);
      else setCodeMessage("Je eigen kleurcodes konden niet worden geladen.");
      setLoading(false);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const articles = useMemo(
    () =>
      [
        ...new Map(
          packshots.map((photo) => [
            photo.articleId,
            { id: photo.articleId, code: photo.articleCode, name: photo.articleName },
          ]),
        ).values(),
      ].sort((first, second) => first.name.localeCompare(second.name, "nl")),
    [packshots],
  );

  const photos = useMemo(
    () =>
      packshots
        .filter((photo) => photo.articleId === articleId)
        // Goedgekeurde foto's eerst; daarbinnen de nieuwste.
        .sort(
          (first, second) =>
            Number(second.assetStatus === "APPROVED") -
            Number(first.assetStatus === "APPROVED"),
        ),
    [packshots, articleId],
  );

  const earlierColors = useMemo(() => usedColors(photos), [photos]);

  const photo = photos.find((item) => item.id === photoId) ?? null;
  const photoUrl = photo?.resultUrl ?? "";
  const articleColors = photo?.articleColors[photo.articleId] ?? [];
  const ready = analysis !== null && analysis.photoId === photoId;
  const unsuitable = ready && !analysis.data.isolated;
  const isBack = (photo?.isUpload ? uploadSide : photo?.pose) === "BACK";

  useEffect(() => {
    if (!photoId || !photoUrl) return;
    let cancelled = false;

    analyzeImage(photoUrl, PREVIEW_SIZE)
      .then((data) => {
        if (!cancelled) setAnalysis({ photoId, data });
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : "Laden is mislukt.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [photoId, photoUrl]);

  useEffect(() => {
    if (!canvasRef.current || !analysis || analysis.photoId !== photoId) return;
    paint(canvasRef.current, analysis.data, { hex, depth, reach });
  }, [analysis, photoId, hex, depth, reach]);

  function chooseHex(next: string) {
    setHex(next);
    setHsl(hexToHsl(next));
    setCodeMessage("");
  }

  function changeHsl(change: Partial<Hsl>) {
    const next = { ...hsl, ...change };
    setHsl(next);
    setHex(hslToHex(next));
    setCodeMessage("");
  }

  function choosePhoto(id: string) {
    setPhotoId(id);
    setUploadSide("FRONT");
    setResult(null);
    setError("");
  }

  function chooseNamedColor(name: string, value: string) {
    chooseHex(value);
    const match = articleColors.find((color) => sameColorName(color.name, name));
    if (match) setColorName(match.name);
  }

  function chooseUsedColor(color: UsedColor) {
    chooseHex(color.hex);
    if (color.depth !== null) setDepth(color.depth);
    if (color.reach !== null) setReach(color.reach);
    setColorName(
      articleColors.find((item) => sameColorName(item.name, color.colorName))?.name ?? "",
    );
  }

  /** Eigen code bij deze kleurwaarde, bijvoorbeeld een Pantone-nummer. */
  function codeFor(value: string) {
    return codes.find((item) => item.hex === value)?.code ?? "";
  }

  function applyCode() {
    const input = codeInput.trim();
    if (!input) return;
    const saved = findColorCode(codes, input);
    const value = saved?.hex ?? parseColorValue(input);

    if (value) {
      chooseHex(value);
      setCodeMessage(saved ? `${saved.code} gekozen uit je codelijst.` : `Kleur ${value} gekozen.`);
      return;
    }

    setCodeName(input);
    setCodeMessage(
      `${input} staat nog niet in je codelijst. Vul hier de HEX-, RGB-, CMYK- of LAB-waarde in die op je kleurkaart of in Pantone Connect staat en klik daarna hieronder op Bewaar code.`,
    );
  }

  async function saveCode() {
    const code = codeName.trim();
    if (!code) return;
    const existing = findColorCode(codes, code);
    if (
      existing &&
      existing.hex !== hex &&
      !window.confirm(`${existing.code} bestaat al als ${existing.hex}. Vervangen door ${hex}?`)
    ) {
      return;
    }

    setSavingCode(true);
    try {
      const key = colorCodeKey(code);
      setCodes(
        await changeColorCodes((current) => [
          ...current.filter((item) => colorCodeKey(item.code) !== key),
          { code, hex },
        ]),
      );
      setCodeMessage(`${code} is bewaard als ${hex}.`);
      setCodeName("");
    } catch (caught) {
      setCodeMessage(caught instanceof Error ? caught.message : "Bewaren is mislukt.");
    } finally {
      setSavingCode(false);
    }
  }

  async function removeCode(code: string) {
    if (!window.confirm(`${code} uit je codelijst verwijderen?`)) return;
    setSavingCode(true);
    try {
      const key = colorCodeKey(code);
      setCodes(
        await changeColorCodes((current) =>
          current.filter((item) => colorCodeKey(item.code) !== key),
        ),
      );
      setCodeMessage(`${code} is verwijderd.`);
    } catch (caught) {
      setCodeMessage(caught instanceof Error ? caught.message : "Verwijderen is mislukt.");
    } finally {
      setSavingCode(false);
    }
  }

  async function generate() {
    if (!photo || !photoUrl) return;
    setError("");
    setResult(null);
    setBusy("Kleurvoorbeeld opslaan...");

    try {
      const canvas = document.createElement("canvas");
      paint(canvas, await analyzeImage(photoUrl), { hex, depth, reach });
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) throw new Error("Het kleurvoorbeeld kon niet worden gemaakt.");

      const job = await saveSourceImage(
        new File([blob], recolorFileName({ hex, depth, reach }), {
          type: "image/png",
        }),
        {
          articleId: photo.articleId,
          color: colorName,
          instructions:
            reach >= 100
              ? `${RECOLOR_EVERYTHING} ${instructions}`.trim()
              : instructions,
          ...(photo.isUpload
            ? { recolorAssetId: photo.id, side: uploadSide }
            : { recolorJobId: photo.id }),
          recolorHex: hex,
        },
      );

      setBusy("De AI maakt je packshot. Dit duurt meestal een minuut...");
      const response = await fetch(
        `/api/ai-studio/jobs/${encodeURIComponent(String(job.id))}/generate`,
        { method: "POST" },
      );
      const body = (await response.json().catch(() => null)) as {
        resultUrl?: string;
        sourceUrl?: string | null;
      } | null;
      if (!response.ok || !body?.resultUrl) {
        throw new Error(readError(body, "De packshot kon niet worden gemaakt."));
      }

      // Alleen ter controle; lukt meten niet, dan blijft de foto bruikbaar.
      const measuredHex = await analyzeImage(body.resultUrl, PREVIEW_SIZE)
        .then(garmentHex)
        .catch(() => "");
      setResult({
        id: String(job.id),
        sourceUrl: body.sourceUrl ?? null,
        resultUrl: body.resultUrl,
        colorName,
        isBack,
        targetHex: hex,
        measuredHex,
      });

      // Zet de nieuwe kleur in de lijst voor de andere kant. Lukt dat niet,
      // dan staat hij er na verversen; de foto zelf is al klaar.
      await loadPackshots()
        .then(setPackshots)
        .catch(() => null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Genereren is mislukt.");
    } finally {
      setBusy("");
    }
  }

  const sliders: {
    label: string;
    value: number;
    max: number;
    unit: string;
    hint?: string;
    change: (value: number) => void;
  }[] = [
    { label: "Kleurtint", value: hsl.hue, max: 360, unit: "°", change: (hue) => changeHsl({ hue }) },
    { label: "Verzadiging", value: hsl.saturation, max: 100, unit: "%", change: (saturation) => changeHsl({ saturation }) },
    { label: "Licht / donker", value: hsl.lightness, max: 100, unit: "%", change: (lightness) => changeHsl({ lightness }) },
    { label: "Plooien en schaduw", value: depth, max: 200, unit: "%", hint: "Hoe sterk de plooien en schaduwen van de stof te zien zijn.", change: setDepth },
    { label: "Details meekleuren", value: reach, max: 100, unit: "%", hint: "Hoe hoger, hoe meer details meekleuren. Op 100% kleurt de AI ook knopen en biezen mee.", change: setReach },
  ];

  return (
    <div className={styles.layout}>
      <div className={styles.column}>
        <article className={studio.card}>
          <div className={studio.cardHeader}>
            <h2 className={studio.cardTitle}>1. Kies een productfoto</h2>
          </div>
          <div className={studio.cardBody}>
            <label className={studio.field}>
              <span className={studio.fieldLabel}>Artikel</span>
              <select
                className={studio.select}
                value={articleId}
                disabled={loading || Boolean(busy)}
                onChange={(event) => {
                  setArticleId(event.target.value);
                  setColorName("");
                  choosePhoto("");
                }}
              >
                <option value="">
                  {loading ? "Foto's laden..." : "Selecteer een artikel"}
                </option>
                {articles.map((article) => (
                  <option key={article.id} value={article.id}>
                    {article.name} · {article.code}
                  </option>
                ))}
              </select>
            </label>

            {photos.length > 0 && (
              <div className={styles.photos}>
                {photos.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`${styles.photo} ${item.id === photoId ? styles.selected : ""}`}
                    aria-pressed={item.id === photoId}
                    disabled={Boolean(busy)}
                    onClick={() => choosePhoto(item.id)}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={item.resultUrl ?? ""} alt="" loading="lazy" />
                    <span>
                      {item.colorName || "Kleur onbekend"} ·{" "}
                      {item.isUpload
                        ? "eigen upload"
                        : `${item.pose === "BACK" ? "achter" : "voor"} · v${item.versionNumber}`}
                      {recolorHexFromPreset(item.presetName) && (
                        <span className={styles.photoColor}>
                          <span
                            className={styles.dot}
                            style={{
                              background: recolorHexFromPreset(item.presetName) ?? "",
                            }}
                          />
                          {recolorHexFromPreset(item.presetName)}
                        </span>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </article>

        {photo && (
          <article className={`${studio.card} ${styles.preview}`}>
            <div className={`${studio.cardHeader} ${styles.previewTitle}`}>
              <h2 className={studio.cardTitle}>Voorbeeld</h2>
            </div>
            <div className={studio.cardBody}>
              {unsuitable && (
                <div className={`${studio.errorNotice} ${styles.unsuitable}`}>
                  Op deze foto staat het kledingstuk niet los van de achtergrond,
                  dus die kleurt mee. Maak er eerst een packshot van in de{" "}
                  <Link
                    href={`/ai-studio/workspace?artikel=${encodeURIComponent(photo.articleId)}`}
                  >
                    Workspace
                  </Link>
                  ; die kun je daarna hier omkleuren.
                </div>
              )}
              <div className={styles.comparison}>
                <figure>
                  <div className={styles.frame}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photoUrl} alt={`Originele foto van ${photo.articleName}`} />
                  </div>
                  <figcaption>Origineel</figcaption>
                </figure>
                <figure>
                  <div className={styles.frame}>
                    <canvas
                      ref={canvasRef}
                      hidden={!ready}
                      role="img"
                      aria-label={`${photo.articleName} in kleur ${hex}`}
                    />
                    {!ready && !error && <span className={studio.fieldHint}>Laden...</span>}
                  </div>
                  <figcaption>Jouw kleur · {hex}</figcaption>
                </figure>
              </div>
            </div>
          </article>
        )}
      </div>

      <div className={styles.column}>
        <article className={studio.card}>
          <div className={studio.cardHeader}>
            <h2 className={studio.cardTitle}>2. Kies en verfijn de kleur</h2>
          </div>
          <div className={studio.cardBody}>
            <div className={styles.current}>
              <input
                type="color"
                className={styles.currentSwatch}
                value={hex}
                onChange={(event) => chooseHex(event.target.value)}
                aria-label="Kleurkiezer openen"
                title="Klik voor de kleurkiezer"
              />
              <div>
                <strong>{hex}</strong>
                <div className={studio.fieldHint}>
                  Klik op het vlak voor de kleurkiezer, of kies hieronder.
                </div>
              </div>
            </div>

            {earlierColors.length > 0 && (
              <div className={styles.used}>
                <p className={styles.groupLabel}>Eerder gebruikt bij dit artikel</p>
                <div className={styles.usedList}>
                  {earlierColors.map((color) => (
                    <button
                      key={color.hex}
                      type="button"
                      className={`${styles.usedColor} ${color.hex === hex ? styles.selected : ""}`}
                      disabled={!photo || Boolean(busy)}
                      onClick={() => chooseUsedColor(color)}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={color.imageUrl} alt="" loading="lazy" />
                      <span>
                        <strong className={styles.photoColor}>
                          <span className={styles.dot} style={{ background: color.hex }} />
                          {color.hex}
                        </strong>
                        {[
                          codeFor(color.hex),
                          color.colorName,
                          color.sides.length === 2
                            ? "voor en achter"
                            : color.sides[0] === "BACK"
                              ? "alleen achter"
                              : "alleen voor",
                          color.approved ? "goedgekeurd" : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </button>
                  ))}
                </div>
                <p className={studio.fieldHint}>
                  Andere kant in dezelfde kleur? Kies links die foto en klik
                  hier op de kleur.
                </p>
              </div>
            )}

            <form
              className={styles.row}
              onSubmit={(event) => {
                event.preventDefault();
                applyCode();
              }}
            >
              <input
                className={styles.input}
                value={codeInput}
                onChange={(event) => setCodeInput(event.target.value)}
                aria-label="Kleurcode"
                placeholder="Pantone-code, #1b2a4a, rgb, cmyk of lab"
              />
              <button type="submit" className={studio.secondaryButton}>
                Gebruik code
              </button>
            </form>
            {codeMessage && (
              <p className={studio.fieldHint} role="status">
                {codeMessage}
              </p>
            )}

            {COLOR_PALETTE.map((group) => (
              <div key={group.label}>
                <p className={styles.groupLabel}>{group.label}</p>
                <div className={styles.swatches}>
                  {group.colors.map((color) => (
                    <button
                      key={color.name}
                      type="button"
                      className={`${styles.swatch} ${color.hex === hex ? styles.swatchActive : ""}`}
                      style={{ background: color.hex }}
                      title={color.name}
                      aria-label={color.name}
                      onClick={() => chooseNamedColor(color.name, color.hex)}
                    />
                  ))}
                </div>
              </div>
            ))}

            <p className={styles.groupLabel}>Lichter en donkerder</p>
            <div className={styles.swatches}>
              {colorShades(hex).map((shade, index) => (
                <button
                  key={index}
                  type="button"
                  className={`${styles.swatch} ${shade === hex ? styles.swatchActive : ""}`}
                  style={{ background: shade }}
                  title={shade}
                  aria-label={`Tint ${shade}`}
                  onClick={() => chooseHex(shade)}
                />
              ))}
            </div>

            {sliders.map((slider) => (
              <label key={slider.label} className={styles.slider} title={slider.hint}>
                <span>{slider.label}</span>
                <input
                  type="range"
                  min={0}
                  max={slider.max}
                  value={Math.round(slider.value)}
                  onChange={(event) => slider.change(Number(event.target.value))}
                />
                <output>
                  {Math.round(slider.value)}
                  {slider.unit}
                </output>
              </label>
            ))}

            <p className={styles.groupLabel}>Mijn kleurcodes</p>
            {codes.length > 0 && (
              <div className={styles.swatches}>
                {codes.map((item) => (
                  <span key={item.code} className={styles.code}>
                    <button type="button" onClick={() => chooseHex(item.hex)}>
                      <span className={styles.dot} style={{ background: item.hex }} />
                      {item.code}
                    </button>
                    <button
                      type="button"
                      aria-label={`${item.code} verwijderen`}
                      disabled={savingCode}
                      onClick={() => void removeCode(item.code)}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
            <form
              className={styles.row}
              style={{ marginTop: 8 }}
              onSubmit={(event) => {
                event.preventDefault();
                void saveCode();
              }}
            >
              <input
                className={styles.input}
                value={codeName}
                maxLength={60}
                onChange={(event) => setCodeName(event.target.value)}
                aria-label="Naam voor deze kleurcode"
                placeholder="Bijvoorbeeld Pantone 19-4052 TCX"
              />
              <button
                type="submit"
                className={studio.secondaryButton}
                disabled={savingCode || !codeName.trim()}
              >
                Bewaar code
              </button>
            </form>
            <p className={studio.fieldHint}>
              Bewaart {hex} onder deze code, voor iedereen in je bedrijf.
            </p>
          </div>
        </article>

        <article className={studio.card}>
          <div className={studio.cardHeader}>
            <h2 className={studio.cardTitle}>3. Genereer de packshot</h2>
          </div>
          <div className={`${studio.cardBody} ${styles.result}`}>
            {photo?.isUpload && (
              <label className={studio.field}>
                <span className={studio.fieldLabel}>Zijde op de foto</span>
                <select
                  className={studio.select}
                  value={uploadSide}
                  disabled={Boolean(busy)}
                  onChange={(event) => setUploadSide(event.target.value)}
                >
                  <option value="FRONT">Voorkant</option>
                  <option value="BACK">Achterkant</option>
                </select>
              </label>
            )}

            <label className={studio.field}>
              <span className={studio.fieldLabel}>Kleur van het artikel</span>
              <select
                className={studio.select}
                value={colorName}
                disabled={!photo || Boolean(busy)}
                onChange={(event) => {
                  setColorName(event.target.value);
                  const value = paletteHex(event.target.value);
                  if (value) chooseHex(value);
                }}
              >
                <option value="">
                  {photo ? "Nog niet koppelen aan een kleur" : "Kies eerst een productfoto"}
                </option>
                {articleColors.map((color) => (
                  <option key={color.name} value={color.name}>
                    {color.name}
                  </option>
                ))}
              </select>
              <span className={studio.fieldHint}>
                Hier staan de kleuren van het artikel. Mist er een, voeg die dan
                eerst toe bij het artikel.
              </span>
            </label>

            <label className={studio.field}>
              <span className={studio.fieldLabel}>Aanvullende instructie</span>
              <textarea
                className={studio.textarea}
                value={instructions}
                disabled={Boolean(busy)}
                onChange={(event) => setInstructions(event.target.value)}
                placeholder="Bijvoorbeeld: laat ook de knopen in dezelfde kleur meekleuren."
              />
            </label>

            <p className={studio.fieldHint}>
              {reach >= 100
                ? "Knopen en biezen kleuren mee; het label blijft zoals het is."
                : "Knopen, biezen en label houden hun eigen kleur, ook als ze in het voorbeeld meekleuren. Moeten knopen en biezen wel mee, zet Details meekleuren dan op 100%."}
            </p>

            <button
              type="button"
              className={studio.primaryButton}
              disabled={!ready || unsuitable || Boolean(busy)}
              onClick={() => void generate()}
            >
              {busy ? "Bezig..." : colorName ? `Genereer in ${colorName}` : "Genereer in deze kleur"}
            </button>
            <p className={studio.fieldHint} role="status">
              {busy || "Elke keer genereren kost tegoed, net als een gewone packshot."}
            </p>

            {error && <div className={studio.errorNotice}>{error}</div>}

            {result && photo && (
              <>
                <div className={styles.frame}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={result.resultUrl}
                    alt={`${photo.articleName} in ${result.colorName || result.targetHex}`}
                  />
                </div>
                {result.measuredHex && (
                  <div className={styles.row}>
                    <span className={styles.dot} style={{ background: result.targetHex }} />
                    Gekozen {result.targetHex}
                    <span className={styles.dot} style={{ background: result.measuredHex }} />
                    Op de foto {result.measuredHex}
                    <span className={studio.fieldHint}>
                      {colorDistance(result.targetHex, result.measuredHex) < 0.035
                        ? "De kleur klopt goed."
                        : "De AI wijkt zichtbaar af. Genereer opnieuw of geef het aan in de instructie."}
                    </span>
                  </div>
                )}
                <GeneratedAssetActions
                  key={result.id}
                  jobId={result.id}
                  articleId={photo.articleId}
                  articleCode={photo.articleCode}
                  colorName={result.colorName}
                  isBack={result.isBack}
                  sourceUrl={result.sourceUrl}
                  resultUrl={result.resultUrl}
                />
              </>
            )}
          </div>
        </article>
      </div>
    </div>
  );
}
