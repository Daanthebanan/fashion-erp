"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  MAX_MODEL_PHOTOS,
  MODEL_SHOT_LOCATIONS,
  MODEL_SHOT_POSES,
  POSE_STYLES,
  locationLabel,
  packshotSide,
  poseLabel,
  poseStyleFromPreset,
  requiredSide,
  type ModelShotPose,
  type OutfitArticle,
  type PoseStyle,
} from "@/lib/ai-studio/model-studio";
import { photoColorKey, type PhotoColor } from "@/lib/ai-studio/photo-color";
import base from "../../ai-studio.module.css";
import styles from "./model-studio.module.css";
import { PhotoViewer } from "./PhotoViewer";
import { ShotFeedback } from "./ShotFeedback";
import { VideoFramePicker } from "./VideoFramePicker";

type StudioModel = {
  id: string;
  name: string;
  description: string;
  photos: { name: string; url: string | null }[];
  active: boolean;
};

type StudioJob = {
  id: string;
  articleId: string;
  articleCode: string;
  articleName: string;
  type: string;
  status: string;
  presetName: string;
  instructions: string;
  resultUrl: string | null;
  errorMessage: string;
  versionNumber: number;
  assetStatus: string;
  isPrimary: boolean;
  createdAt: string;
  updatedAt: string;
  modelId: string;
  shootId: string;
  pose: string;
  shootLocation: string;
  outfitArticles: OutfitArticle[];
  colorId: string;
  colorName: string;
  articleColors: Record<string, PhotoColor[]>;
};

const jobColorKey = (job: StudioJob) =>
  photoColorKey({ id: job.colorId, name: job.colorName });

function readError(body: unknown, fallback: string) {
  if (body && typeof body === "object" && "error" in body) {
    return String((body as { error?: unknown }).error ?? fallback);
  }
  return fallback;
}

/** Verkleint een foto in de browser, zodat de upload onder de limiet van Vercel blijft. */
async function shrinkPhoto(file: File) {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error(`${file.name} kan niet als afbeelding worden geopend.`);
  const scale = Math.min(1, 1536 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const drawing = canvas.getContext("2d");
  if (!drawing) throw new Error("De foto kon niet worden verkleind.");
  drawing.fillStyle = "#fff";
  drawing.fillRect(0, 0, canvas.width, canvas.height);
  drawing.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.9),
  );
  if (!blob) throw new Error("De foto kon niet worden verkleind.");
  return new File([blob], "photo.jpg", { type: "image/jpeg" });
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("nl-NL", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function statusLabel(job: StudioJob) {
  if (job.status === "COMPLETED") {
    if (job.assetStatus === "REJECTED") return "Afgekeurd";
    return job.assetStatus === "APPROVED" ? "Goedgekeurd" : "Te beoordelen";
  }
  if (job.status === "PROCESSING") return "Bezig met genereren";
  if (job.status === "FAILED") return "Mislukt";
  return "Nog niet gegenereerd";
}

type StudioData = {
  jobs: StudioJob[];
  models: StudioModel[];
  migrationMessage: string;
  error: string;
};

async function fetchStudioData(): Promise<StudioData> {
  const data: StudioData = { jobs: [], models: [], migrationMessage: "", error: "" };
  try {
    const [jobsResponse, modelsResponse] = await Promise.all([
      fetch("/api/ai-studio/jobs", { cache: "no-store" }),
      fetch("/api/ai-studio/models", { cache: "no-store" }),
    ]);
    const jobsBody = (await jobsResponse.json().catch(() => null)) as unknown;
    const modelsBody = (await modelsResponse.json().catch(() => null)) as unknown;

    if (!jobsResponse.ok) {
      throw new Error(readError(jobsBody, "De AI-opdrachten konden niet worden geladen."));
    }
    data.jobs = Array.isArray(jobsBody) ? (jobsBody as StudioJob[]) : [];

    if (modelsResponse.ok && Array.isArray(modelsBody)) {
      data.models = modelsBody as StudioModel[];
    } else if (modelsBody && typeof modelsBody === "object" && "migrationRequired" in modelsBody) {
      data.migrationMessage = readError(modelsBody, "");
    } else {
      throw new Error(readError(modelsBody, "De modellen konden niet worden geladen."));
    }
  } catch (caught) {
    data.error = caught instanceof Error ? caught.message : "Laden is mislukt.";
  }
  return data;
}

export function ModelStudioClient({
  initialPackshotIds,
}: {
  initialPackshotIds: string[];
}) {
  const [jobs, setJobs] = useState<StudioJob[]>([]);
  const [models, setModels] = useState<StudioModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationMessage, setMigrationMessage] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  // Nieuwe fotoshoot
  const [packshotIds, setPackshotIds] = useState<string[]>(initialPackshotIds);
  const [modelId, setModelId] = useState("");
  const [poses, setPoses] = useState<ModelShotPose[]>(["FRONT", "SIDE", "BACK"]);
  const [poseStyle, setPoseStyle] = useState<PoseStyle>("UPRIGHT");
  const [location, setLocation] = useState(MODEL_SHOT_LOCATIONS[0].value);
  const [instructions, setInstructions] = useState("");
  const [starting, setStarting] = useState(false);
  const [generatingIds, setGeneratingIds] = useState<Set<string>>(new Set());
  const [approvingId, setApprovingId] = useState("");

  // Nieuw model
  const [modelName, setModelName] = useState("");
  const [modelDescription, setModelDescription] = useState("");
  const [modelFiles, setModelFiles] = useState<File[]>([]);
  // Filmpje waaruit beelden worden gekozen; zonder modelId voor een nieuw model.
  const [video, setVideo] = useState<{ modelId: string; file: File } | null>(null);
  const [showRejected, setShowRejected] = useState(false);
  const [viewed, setViewed] = useState<{ url: string; title: string } | null>(null);
  const [lastCost, setLastCost] = useState<number | null>(null);
  const [savingModel, setSavingModel] = useState(false);
  const [modelFormOpen, setModelFormOpen] = useState(false);
  const [editing, setEditing] = useState<{
    id: string;
    name: string;
    description: string;
  } | null>(null);

  const applyStudioData = useCallback((data: StudioData) => {
    setJobs(data.jobs);
    setModels(data.models);
    setMigrationMessage(data.migrationMessage);
    setError(data.error);
    setLoading(false);
  }, []);

  const load = useCallback(async () => {
    applyStudioData(await fetchStudioData());
  }, [applyStudioData]);

  useEffect(() => {
    let active = true;
    fetchStudioData().then((data) => {
      if (active) applyStudioData(data);
    });
    return () => {
      active = false;
    };
  }, [applyStudioData]);

  const activeModels = useMemo(() => models.filter((model) => model.active), [models]);

  // Standaard het eerste actieve model.
  const chosenModelId = activeModels.some((model) => model.id === modelId)
    ? modelId
    : (activeModels[0]?.id ?? "");

  const approvedPackshots = useMemo(
    () =>
      jobs
        .filter(
          (job) =>
            job.type === "PRODUCT_SHOT" &&
            job.status === "COMPLETED" &&
            job.assetStatus === "APPROVED" &&
            Boolean(job.resultUrl),
        )
        .sort((a, b) =>
          a.articleCode.localeCompare(b.articleCode, "nl", { numeric: true }) ||
          Number(b.isPrimary) - Number(a.isPrimary) ||
          b.versionNumber - a.versionNumber,
        ),
    [jobs],
  );

  const selectedPackshots = packshotIds
    .map((id) => approvedPackshots.find((job) => job.id === id))
    .filter((job): job is StudioJob => Boolean(job));
  const missingPackshots = loading
    ? 0
    : packshotIds.length - selectedPackshots.length;

  // Per kledingstuk de voor- en achterkant. Is er maar één kant gekozen, dan
  // komt de andere kant er vanzelf bij als daar een goedgekeurde packshot van is
  // in dezelfde kleur. Zonder ingevulde kleur kan dat alleen als het artikel
  // niet meer dan één kleur heeft; anders zou het een gok zijn.
  const outfit = [...new Set(selectedPackshots.map((job) => job.articleId))].map(
    (articleId) => {
      const chosen = selectedPackshots.filter((job) => job.articleId === articleId);
      const article = chosen[0];
      const colorKey = jobColorKey(article);
      const mayComplete =
        colorKey !== "" || (article.articleColors?.[articleId] ?? []).length < 2;
      const pick = (side: "FRONT" | "BACK") => {
        const matches = (job: StudioJob) =>
          job.articleId === articleId && packshotSide(job.pose) === side;
        return (
          chosen.find(matches) ??
          (mayComplete
            ? approvedPackshots.find((job) => matches(job) && jobColorKey(job) === colorKey)
            : undefined) ??
          null
        );
      };
      return {
        article,
        mixedColors: chosen.some((job) => jobColorKey(job) !== colorKey),
        colorUnknown: colorKey === "" && !mayComplete,
        front: pick("FRONT"),
        back: pick("BACK"),
      };
    },
  );
  const shootPackshotIds = [
    ...new Set([
      ...selectedPackshots.map((job) => job.id),
      ...outfit.flatMap(({ front, back }) =>
        [front?.id, back?.id].filter((id): id is string => Boolean(id)),
      ),
    ]),
  ];
  const missingFor = (pose: ModelShotPose) =>
    outfit
      .filter((item) => !(requiredSide(pose) === "BACK" ? item.back : item.front))
      .map((item) => item.article.articleName);
  const chosenPoses = poses.filter((pose) => missingFor(pose).length === 0);
  const mixedColors = outfit
    .filter((item) => item.mixedColors)
    .map((item) => item.article.articleName);
  const unknownColors = outfit
    .filter((item) => item.colorUnknown && !(item.front && item.back))
    .map((item) => item.article.articleName);
  const missingFronts = missingFor("FRONT");
  const missingBacks = missingFor("BACK");

  const shoots = useMemo(() => {
    const groups = new Map<string, StudioJob[]>();
    for (const job of jobs) {
      if (job.type !== "MODEL_SHOT") continue;
      if (job.assetStatus === "REJECTED" && !showRejected) continue;
      const key = job.shootId || job.id;
      groups.set(key, [...(groups.get(key) ?? []), job]);
    }
    const order = MODEL_SHOT_POSES.map((pose) => pose.value as string);
    return [...groups.entries()]
      .map(([key, items]) => ({
        key,
        jobs: items.sort(
          (a, b) =>
            order.indexOf(a.pose) - order.indexOf(b.pose) ||
            b.versionNumber - a.versionNumber,
        ),
        createdAt: items.reduce(
          (latest, item) => (item.createdAt > latest ? item.createdAt : latest),
          "",
        ),
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [jobs, showRejected]);
  const rejectedCount = jobs.filter(
    (job) => job.type === "MODEL_SHOT" && job.assetStatus === "REJECTED",
  ).length;

  const modelNameById = useMemo(
    () => new Map(models.map((model) => [model.id, model.name])),
    [models],
  );

  function replaceModel(saved: StudioModel) {
    setModels((current) =>
      [...current.filter((item) => item.id !== saved.id), saved].sort((a, b) =>
        a.name.localeCompare(b.name, "nl"),
      ),
    );
  }

  async function uploadPhotos(model: StudioModel, files: File[]) {
    if (model.photos.length + files.length > MAX_MODEL_PHOTOS) {
      throw new Error(`Een model kan maximaal ${MAX_MODEL_PHOTOS} foto's hebben.`);
    }
    for (const file of files) {
      const form = new FormData();
      form.set("photo", await shrinkPhoto(file));
      const response = await fetch(
        `/api/ai-studio/models/${encodeURIComponent(model.id)}/photos`,
        { method: "POST", body: form },
      );
      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) throw new Error(readError(body, `${file.name} uploaden is mislukt.`));
      replaceModel(body as StudioModel);
    }
  }

  async function saveModel(event: React.FormEvent) {
    event.preventDefault();
    setSavingModel(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/ai-studio/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: modelName, description: modelDescription }),
      });
      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) throw new Error(readError(body, "Het model kon niet worden opgeslagen."));
      const saved = body as StudioModel;
      const files = modelFiles;
      replaceModel(saved);
      setModelId(saved.id);
      setModelName("");
      setModelDescription("");
      setModelFiles([]);
      setModelFormOpen(false);
      await uploadPhotos(saved, files);
      setMessage(`Model ${saved.name} is vastgelegd.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Opslaan is mislukt.");
    } finally {
      setSavingModel(false);
    }
  }

  async function saveModelDetails(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setSavingModel(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        `/api/ai-studio/models/${encodeURIComponent(editing.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: editing.name, description: editing.description }),
        },
      );
      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) throw new Error(readError(body, "Het model kon niet worden bijgewerkt."));
      const saved = body as StudioModel;
      replaceModel(saved);
      setEditing(null);
      setMessage(`Model ${saved.name} is bijgewerkt.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Bijwerken is mislukt.");
    } finally {
      setSavingModel(false);
    }
  }

  async function addPhotos(model: StudioModel, files: File[]) {
    if (files.length === 0) return false;
    setSavingModel(true);
    setError("");
    setMessage("");
    try {
      await uploadPhotos(model, files);
      setMessage(`Foto's toegevoegd aan ${model.name}.`);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Uploaden is mislukt.");
      return false;
    } finally {
      setSavingModel(false);
    }
  }

  async function deletePhoto(model: StudioModel, photoName: string) {
    if (!window.confirm(`Deze foto van ${model.name} verwijderen?`)) return;
    setError("");
    const response = await fetch(
      `/api/ai-studio/models/${encodeURIComponent(model.id)}/photos?name=${encodeURIComponent(photoName)}`,
      { method: "DELETE" },
    );
    const body = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) {
      setError(readError(body, "De foto kon niet worden verwijderd."));
      return;
    }
    replaceModel(body as StudioModel);
  }

  async function deleteModel(model: StudioModel) {
    if (
      !window.confirm(
        `Model ${model.name} verwijderen? Bestaande modelfoto's blijven bewaard.`,
      )
    ) {
      return;
    }
    setError("");
    const response = await fetch(`/api/ai-studio/models/${encodeURIComponent(model.id)}`, {
      method: "DELETE",
    });
    const body = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) {
      setError(readError(body, "Het model kon niet worden verwijderd."));
      return;
    }
    setModels((current) => current.filter((item) => item.id !== model.id));
    if (modelId === model.id) setModelId("");
  }

  async function generate(jobIds: string[]) {
    setGeneratingIds((current) => new Set([...current, ...jobIds]));
    setJobs((current) =>
      current.map((job) =>
        jobIds.includes(job.id) ? { ...job, status: "PROCESSING", errorMessage: "" } : job,
      ),
    );

    setLastCost(null);
    const failures: string[] = [];
    await Promise.all(
      jobIds.map(async (jobId) => {
        try {
          const response = await fetch(
            `/api/ai-studio/jobs/${encodeURIComponent(jobId)}/generate`,
            { method: "POST" },
          );
          const body = (await response.json().catch(() => null)) as unknown;
          if (!response.ok) {
            throw new Error(readError(body, "Genereren is mislukt."));
          }
          const cost = (body as { costUsd?: unknown } | null)?.costUsd;
          if (typeof cost === "number") setLastCost((current) => (current ?? 0) + cost);
        } catch (caught) {
          failures.push(caught instanceof Error ? caught.message : "Genereren is mislukt.");
        } finally {
          setGeneratingIds((current) => {
            const next = new Set(current);
            next.delete(jobId);
            return next;
          });
        }
      }),
    );

    await load();
    if (failures.length > 0) {
      setError(`${failures.length} foto('s) mislukt: ${failures[0]}`);
    }
  }

  async function startShoot() {
    const count = chosenPoses.length;
    if (
      !window.confirm(
        `Dit maakt ${count} modelfoto${count === 1 ? "" : "'s"} met OpenAI en kost tegoed. Doorgaan?`,
      )
    ) {
      return;
    }

    setStarting(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/ai-studio/shoots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modelId: chosenModelId,
          packshotJobIds: shootPackshotIds,
          poses: chosenPoses,
          poseStyle,
          location,
          instructions,
        }),
      });
      const body = (await response.json().catch(() => null)) as
        | { shootId: string; jobs: { id: string }[] }
        | { error?: string }
        | null;
      if (!response.ok || !body || !("jobs" in body)) {
        throw new Error(readError(body, "De fotoshoot kon niet worden aangemaakt."));
      }
      setMessage("De fotoshoot is gestart. Dit duurt per foto ongeveer een minuut.");
      await load();
      setStarting(false);
      await generate(body.jobs.map((job) => job.id));
      setMessage("De fotoshoot is klaar. Beoordeel de foto's hieronder.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "De fotoshoot is mislukt.");
    } finally {
      setStarting(false);
    }
  }

  /** Geeft true terug zodra de nieuwe versie is aangemaakt; genereren loopt daarna door. */
  async function requestVersion(job: StudioJob, comment: string) {
    if (
      !window.confirm(
        "Dit maakt 1 nieuwe versie van deze foto met OpenAI en kost tegoed. Doorgaan?",
      )
    ) {
      return false;
    }
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        `/api/ai-studio/jobs/${encodeURIComponent(job.id)}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ comment }),
        },
      );
      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) throw new Error(readError(body, "De feedback kon niet worden verwerkt."));
      const nextJobId = String((body as { nextJobId?: unknown } | null)?.nextJobId ?? "");
      if (!nextJobId) throw new Error("Er is geen nieuwe versie aangemaakt.");
      await load();
      setMessage("De nieuwe versie wordt gemaakt. De huidige foto blijft bewaard.");
      void generate([nextJobId]);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "De feedback kon niet worden verwerkt.");
      return false;
    }
  }

  async function setApproval(
    job: StudioJob,
    assetStatus: "APPROVED" | "CONCEPT" | "REJECTED",
  ) {
    const approved = assetStatus === "APPROVED";
    setApprovingId(job.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        `/api/ai-studio/jobs/${encodeURIComponent(job.id)}/approval`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            approved,
            rejected: assetStatus === "REJECTED",
            makePrimary: false,
          }),
        },
      );
      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) throw new Error(readError(body, "Bijwerken is mislukt."));
      setJobs((current) =>
        current.map((item) =>
          item.id === job.id
            ? { ...item, assetStatus }
            : item,
        ),
      );
      const articles = job.outfitArticles.map((article) => article.code).join(", ");
      setMessage(
        approved
          ? `Modelfoto (${poseLabel(job.pose).toLocaleLowerCase("nl-NL")}) goedgekeurd en toegevoegd aan het Media Center van ${articles || job.articleCode}.`
          : assetStatus === "REJECTED"
            ? "Foto afgekeurd. Onder Fotoshoots kun je afgekeurde foto's tonen en terugzetten."
            : job.assetStatus === "REJECTED"
              ? "De foto is teruggezet en kan weer worden beoordeeld."
              : "Goedkeuring ingetrokken; de foto is uit het Media Center gehaald.",
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Bijwerken is mislukt.");
    } finally {
      setApprovingId("");
    }
  }

  async function deleteShot(job: StudioJob) {
    if (!window.confirm("Deze foto definitief verwijderen? Dit kan niet ongedaan worden gemaakt.")) {
      return;
    }
    setApprovingId(job.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/ai-studio/jobs/${encodeURIComponent(job.id)}/delete`, {
        method: "DELETE",
      });
      const body = (await response.json().catch(() => null)) as unknown;
      if (!response.ok) throw new Error(readError(body, "Verwijderen is mislukt."));
      setJobs((current) => current.filter((item) => item.id !== job.id));
      setMessage("De foto is verwijderd.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Verwijderen is mislukt.");
    } finally {
      setApprovingId("");
    }
  }

  function togglePose(pose: ModelShotPose) {
    setPoses((current) =>
      current.includes(pose)
        ? current.filter((item) => item !== pose)
        : MODEL_SHOT_POSES.map((item) => item.value).filter(
            (value) => value === pose || current.includes(value),
          ),
    );
  }

  const canStart =
    !migrationMessage &&
    !starting &&
    selectedPackshots.length > 0 &&
    mixedColors.length === 0 &&
    Boolean(chosenModelId) &&
    chosenPoses.length > 0 &&
    (location !== "custom" || instructions.trim().length > 0);

  if (loading) {
    return (
      <div className={styles.state}>
        <div className={base.spinner} />
        <strong>Model Studio laden</strong>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      {migrationMessage && <div className={base.errorNotice}>{migrationMessage}</div>}
      {error && <div className={base.errorNotice}>{error}</div>}
      {message && <div className={base.successNotice}>{message}</div>}
      {lastCost !== null && (
        <div className={base.notice}>
          Kosten van de laatste generatie: $
          {lastCost.toLocaleString("nl-NL", {
            minimumFractionDigits: 3,
            maximumFractionDigits: 3,
          })}{" "}
          (berekend uit het verbruik dat OpenAI meldt, exclusief btw).
        </div>
      )}

      <section className={base.workspace}>
        <article className={base.card}>
          <div className={base.cardHeader}>
            <div>
              <h2 className={base.cardTitle}>Nieuwe fotoshoot</h2>
              <p className={base.cardDescription}>
                Per pose wordt één modelfoto gemaakt met dezelfde persoon en dezelfde outfit.
              </p>
            </div>
          </div>

          <div className={`${base.cardBody} ${styles.steps}`}>
            <div className={styles.step}>
              <div className={styles.stepTitle}>
                <span className={styles.stepNumber}>1</span>
                <strong>Outfit</strong>
              </div>

              {outfit.length > 0 ? (
                <div className={styles.outfit}>
                  {outfit.map(({ article, front, back }) => (
                    <div key={article.articleId} className={styles.outfitItem}>
                      <span className={styles.outfitThumbs}>
                        {[front, back].map((job) =>
                          job ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              key={job.id}
                              src={job.resultUrl ?? ""}
                              alt={`${job.articleName}, ${
                                packshotSide(job.pose) === "BACK" ? "achterkant" : "voorkant"
                              }`}
                            />
                          ) : null,
                        )}
                      </span>
                      <div>
                        <strong>{article.articleName}</strong>
                        <span>
                          {article.articleCode}
                          {article.colorName ? ` · ${article.colorName}` : ""}
                        </span>
                        <span>
                          {front && back
                            ? "Voor- en achterkant"
                            : front
                              ? "Alleen voorkant"
                              : "Alleen achterkant"}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={styles.removeButton}
                        aria-label={`${article.articleName} uit de outfit halen`}
                        onClick={() =>
                          setPackshotIds((current) =>
                            current.filter(
                              (id) =>
                                jobs.find((job) => job.id === id)?.articleId !==
                                article.articleId,
                            ),
                          )
                        }
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className={styles.hint}>
                  Nog geen packshots gekozen. Vink in de{" "}
                  <Link href="/ai-studio/bibliotheek">Bibliotheek</Link> één of meer artikelen
                  aan en klik op <em>Naar fotoshoot</em>, of voeg hieronder een packshot toe.
                </p>
              )}

              {missingPackshots > 0 && (
                <p className={base.fieldError}>
                  {missingPackshots} gekozen packshot
                  {missingPackshots === 1 ? " is" : "s zijn"} niet (meer) goedgekeurd en
                  overgeslagen.
                </p>
              )}

              {mixedColors.length > 0 && (
                <p className={base.fieldError}>
                  Van {mixedColors.join(", ")} zijn packshots in verschillende kleuren gekozen.
                  Haal het artikel uit de outfit en kies één kleur, of vul de kleur in de
                  Bibliotheek in.
                </p>
              )}

              {unknownColors.length > 0 && (
                <p className={styles.hint}>
                  Van {unknownColors.join(", ")} is de kleur nog niet ingevuld. Vul die in de{" "}
                  <Link href="/ai-studio/bibliotheek">Bibliotheek</Link> in, dan komt de andere
                  kant er vanzelf bij.
                </p>
              )}

              <label className={base.field}>
                <span className={base.fieldLabel}>Packshot toevoegen</span>
                <select
                  className={base.select}
                  value=""
                  onChange={(event) => {
                    const id = event.target.value;
                    if (id) setPackshotIds((current) => [...new Set([...current, id])]);
                  }}
                >
                  <option value="">
                    {approvedPackshots.length === 0
                      ? "Nog geen goedgekeurde packshots"
                      : "Kies een goedgekeurde packshot"}
                  </option>
                  {approvedPackshots
                    .filter((job) => !packshotIds.includes(job.id))
                    .map((job) => (
                      <option key={job.id} value={job.id}>
                        {job.articleCode} · {job.articleName} · v{job.versionNumber}
                        {job.colorName ? ` · ${job.colorName}` : ""}
                        {packshotSide(job.pose) === "BACK" ? " · achterkant" : ""}
                        {job.isPrimary ? " (hoofdafbeelding)" : ""}
                      </option>
                    ))}
                </select>
              </label>
            </div>

            <div className={styles.step}>
              <div className={styles.stepTitle}>
                <span className={styles.stepNumber}>2</span>
                <strong>Model</strong>
              </div>
              {activeModels.length === 0 ? (
                <p className={styles.hint}>
                  Leg eerst een model vast in het blok <em>Modellen</em>.
                </p>
              ) : (
                <div className={styles.modelChoices}>
                  {activeModels.map((model) => (
                    <label
                      key={model.id}
                      className={`${styles.modelChoice} ${
                        chosenModelId === model.id ? styles.modelChoiceActive : ""
                      }`}
                    >
                      <input
                        type="radio"
                        name="model"
                        value={model.id}
                        checked={chosenModelId === model.id}
                        onChange={() => setModelId(model.id)}
                      />
                      {model.photos[0]?.url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={model.photos[0].url} alt={model.name} />
                      ) : (
                        <span className={styles.modelInitial}>{model.name.slice(0, 1)}</span>
                      )}
                      <span>{model.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className={styles.step}>
              <div className={styles.stepTitle}>
                <span className={styles.stepNumber}>3</span>
                <strong>Aanzicht en pose</strong>
              </div>
              <span className={base.fieldLabel}>Aanzicht</span>
              <div className={styles.poseChoices}>
                {MODEL_SHOT_POSES.map((pose) => (
                  <label key={pose.value} className={styles.poseChoice}>
                    <input
                      type="checkbox"
                      checked={chosenPoses.includes(pose.value)}
                      disabled={missingFor(pose.value).length > 0}
                      onChange={() => togglePose(pose.value)}
                    />
                    {pose.label}
                  </label>
                ))}
              </div>
              {missingFronts.length > 0 && (
                <p className={styles.hint}>
                  Voorkant en zijkant kunnen nog niet: er is geen goedgekeurde packshot van de
                  voorkant van {missingFronts.join(", ")}.
                </p>
              )}
              {missingBacks.length > 0 && (
                <p className={styles.hint}>
                  Achterkant kan nog niet: er is geen goedgekeurde packshot van de achterkant van{" "}
                  {missingBacks.join(", ")}. Maak die in de{" "}
                  <Link href="/ai-studio/workspace">Workspace</Link> met zijde{" "}
                  <em>Achterkant</em>, of markeer een bestaande packshot in de{" "}
                  <Link href="/ai-studio/bibliotheek">Bibliotheek</Link>.
                </p>
              )}
              <span className={base.fieldLabel}>Pose</span>
              <div className={styles.poseChoices} role="radiogroup" aria-label="Pose">
                {POSE_STYLES.map((style) => (
                  <label key={style.value} className={styles.poseChoice}>
                    <input
                      type="radio"
                      name="pose-style"
                      checked={poseStyle === style.value}
                      onChange={() => setPoseStyle(style.value)}
                    />
                    {style.label}
                  </label>
                ))}
              </div>
              <p className={styles.hint}>
                {POSE_STYLES.find((style) => style.value === poseStyle)?.hint}
              </p>
            </div>

            <div className={styles.step}>
              <div className={styles.stepTitle}>
                <span className={styles.stepNumber}>4</span>
                <strong>Locatie</strong>
              </div>
              <div className={base.formGrid}>
                <label className={base.field}>
                  <span className={base.fieldLabel}>Achtergrond</span>
                  <select
                    className={base.select}
                    value={location}
                    onChange={(event) => setLocation(event.target.value)}
                  >
                    {MODEL_SHOT_LOCATIONS.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                    <option value="custom">Eigen locatie (beschrijf hieronder)</option>
                  </select>
                </label>
                <label className={`${base.field} ${base.fieldFull}`}>
                  <span className={base.fieldLabel}>
                    {location === "custom" ? "Beschrijf de locatie" : "Extra instructie (optioneel)"}
                  </span>
                  <textarea
                    className={base.textarea}
                    value={instructions}
                    maxLength={1500}
                    onChange={(event) => setInstructions(event.target.value)}
                    placeholder={
                      location === "custom"
                        ? "Bijvoorbeeld: zonnige Provençaalse binnenplaats met lavendel."
                        : "Bijvoorbeeld: handen in de zakken, lichte glimlach, haar los."
                    }
                  />
                </label>
              </div>
            </div>

            <div className={styles.startRow}>
              <span>
                {chosenPoses.length} foto{chosenPoses.length === 1 ? "" : "'s"} · elke foto kost
                OpenAI-tegoed
              </span>
              <button
                type="button"
                className={base.primaryButton}
                disabled={!canStart}
                onClick={() => void startShoot()}
              >
                {starting
                  ? "Fotoshoot starten…"
                  : `Fotoshoot maken (${chosenPoses.length} foto${chosenPoses.length === 1 ? "" : "'s"})`}
              </button>
            </div>
          </div>
        </article>

        <aside className={base.card}>
          <div className={base.cardHeader}>
            <div>
              <h2 className={base.cardTitle}>Modellen</h2>
              <p className={base.cardDescription}>
                Vaste personen voor elke shoot, zodat de collectie consistent oogt.
              </p>
            </div>
          </div>
          <div className={`${base.cardBody} ${styles.modelList}`}>
            {models.length === 0 && !migrationMessage && (
              <p className={styles.hint}>Nog geen modellen vastgelegd.</p>
            )}
            {activeModels.map((model) => (
              <div key={model.id} className={styles.modelCard}>
                {editing?.id === model.id ? (
                  <form
                    className={styles.modelEdit}
                    onSubmit={(event) => void saveModelDetails(event)}
                  >
                    <label className={base.field}>
                      <span className={base.fieldLabel}>Naam</span>
                      <input
                        className={base.input}
                        value={editing.name}
                        maxLength={80}
                        required
                        autoFocus
                        onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                      />
                    </label>
                    <label className={base.field}>
                      <span className={base.fieldLabel}>Omschrijving (optioneel)</span>
                      <textarea
                        className={base.textarea}
                        value={editing.description}
                        maxLength={1000}
                        onChange={(event) =>
                          setEditing({ ...editing, description: event.target.value })
                        }
                      />
                    </label>
                    <div className={styles.formActions}>
                      <button
                        type="button"
                        className={base.secondaryButton}
                        onClick={() => setEditing(null)}
                      >
                        Annuleren
                      </button>
                      <button
                        type="submit"
                        className={base.primaryButton}
                        disabled={savingModel || !editing.name.trim()}
                      >
                        Opslaan
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className={styles.modelHeading}>
                    <div>
                      <strong>{model.name}</strong>
                      <span>{model.description || "Alleen foto's"}</span>
                    </div>
                    <span className={styles.modelButtons}>
                      <button
                        type="button"
                        className={styles.renameButton}
                        aria-label={`Naam van ${model.name} wijzigen`}
                        onClick={() =>
                          setEditing({
                            id: model.id,
                            name: model.name,
                            description: model.description,
                          })
                        }
                      >
                        Naam wijzigen
                      </button>
                      <button
                        type="button"
                        className={styles.removeButton}
                        aria-label={`Model ${model.name} verwijderen`}
                        onClick={() => void deleteModel(model)}
                      >
                        ×
                      </button>
                    </span>
                  </div>
                )}
                <div className={styles.modelPhotos}>
                  {model.photos.map((photo, index) => (
                    <div key={photo.name}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photo.url ?? ""} alt={`${model.name}, foto ${index + 1}`} />
                      <button
                        type="button"
                        aria-label={`Foto ${index + 1} van ${model.name} verwijderen`}
                        onClick={() => void deletePhoto(model, photo.name)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {model.photos.length < MAX_MODEL_PHOTOS && (
                    <label className={styles.addPhoto}>
                      {savingModel ? "Bezig…" : "+ Foto's"}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        disabled={savingModel}
                        aria-label={`Foto's toevoegen aan ${model.name}`}
                        onChange={(event) => {
                          const files = [...(event.target.files ?? [])];
                          event.target.value = "";
                          void addPhotos(model, files);
                        }}
                      />
                    </label>
                  )}
                  {model.photos.length < MAX_MODEL_PHOTOS && (
                    <label className={styles.addPhoto}>
                      + Filmpje
                      <input
                        type="file"
                        accept="video/*"
                        disabled={savingModel}
                        aria-label={`Beelden uit een filmpje toevoegen aan ${model.name}`}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = "";
                          if (file) setVideo({ modelId: model.id, file });
                        }}
                      />
                    </label>
                  )}
                </div>
                {video?.modelId === model.id && (
                  <VideoFramePicker
                    key={`${video.file.name}-${video.file.lastModified}`}
                    video={video.file}
                    maxFrames={MAX_MODEL_PHOTOS - model.photos.length}
                    disabled={savingModel}
                    onCancel={() => setVideo(null)}
                    onUse={async (files) => {
                      if (await addPhotos(model, files)) setVideo(null);
                    }}
                  />
                )}
                {model.photos.length < 3 && (
                  <span className={styles.hint}>
                    {model.photos.length === 0
                      ? "Zonder foto's kan het gezicht per shoot verschillen."
                      : "Met 3 of meer foto's lijkt het model beter."}
                  </span>
                )}
              </div>
            ))}

            {modelFormOpen ? (
              <form className={styles.modelForm} onSubmit={(event) => void saveModel(event)}>
                <label className={base.field}>
                  <span className={base.fieldLabel}>Naam</span>
                  <input
                    className={base.input}
                    value={modelName}
                    maxLength={80}
                    onChange={(event) => setModelName(event.target.value)}
                    placeholder="Bijvoorbeeld: Sanne"
                    required
                  />
                </label>
                <div className={base.field}>
                  <span className={base.fieldLabel}>
                    Foto&apos;s of filmpje (maximaal {MAX_MODEL_PHOTOS} beelden)
                  </span>
                  <div className={styles.modelPhotos}>
                    <label className={styles.addPhoto}>
                      + Foto&apos;s
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        aria-label="Foto's voor het nieuwe model"
                        onChange={(event) => {
                          const files = [...(event.target.files ?? [])];
                          event.target.value = "";
                          setModelFiles((current) => [...current, ...files]);
                        }}
                      />
                    </label>
                    {modelFiles.length < MAX_MODEL_PHOTOS && (
                      <label className={styles.addPhoto}>
                        + Filmpje
                        <input
                          type="file"
                          accept="video/*"
                          aria-label="Filmpje voor het nieuwe model"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = "";
                            if (file) setVideo({ modelId: "", file });
                          }}
                        />
                      </label>
                    )}
                  </div>
                  {modelFiles.length > 0 && (
                    <span
                      className={
                        modelFiles.length > MAX_MODEL_PHOTOS ? base.fieldError : base.fieldHint
                      }
                    >
                      {modelFiles.length} {modelFiles.length === 1 ? "beeld" : "beelden"} gekozen
                      {modelFiles.length > MAX_MODEL_PHOTOS
                        ? ` (maximaal ${MAX_MODEL_PHOTOS})`
                        : ""}{" "}
                      <button
                        type="button"
                        className={styles.renameButton}
                        onClick={() => setModelFiles([])}
                      >
                        Wissen
                      </button>
                    </span>
                  )}
                  {video?.modelId === "" && (
                    <VideoFramePicker
                      key={`${video.file.name}-${video.file.lastModified}`}
                      video={video.file}
                      maxFrames={Math.max(1, MAX_MODEL_PHOTOS - modelFiles.length)}
                      disabled={savingModel}
                      onCancel={() => setVideo(null)}
                      onUse={(files) => {
                        setModelFiles((current) => [...current, ...files]);
                        setVideo(null);
                      }}
                    />
                  )}
                  <span className={base.fieldHint}>
                    Het beste werken 3 tot 5 beelden van dezelfde persoon: gezicht van voren,
                    gezicht van opzij, en ten voeten uit van voren en van achteren. Gebruik alleen
                    beelden van iemand die daar toestemming voor gaf.
                  </span>
                </div>
                <label className={base.field}>
                  <span className={base.fieldLabel}>Omschrijving</span>
                  <textarea
                    className={base.textarea}
                    value={modelDescription}
                    maxLength={1000}
                    onChange={(event) => setModelDescription(event.target.value)}
                    placeholder="Bijvoorbeeld: vrouw, eind twintig, schouderlang donkerblond haar, slank, 1,75 m."
                  />
                </label>
                <div className={styles.formActions}>
                  <button
                    type="button"
                    className={base.secondaryButton}
                    onClick={() => {
                      setModelFormOpen(false);
                      setModelFiles([]);
                      setVideo(null);
                    }}
                  >
                    Annuleren
                  </button>
                  <button
                    type="submit"
                    className={base.primaryButton}
                    disabled={
                      savingModel ||
                      !modelName.trim() ||
                      modelFiles.length > MAX_MODEL_PHOTOS ||
                      (modelFiles.length === 0 && !modelDescription.trim())
                    }
                  >
                    {savingModel ? "Opslaan…" : "Model opslaan"}
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                className={base.secondaryButton}
                disabled={Boolean(migrationMessage)}
                onClick={() => setModelFormOpen(true)}
              >
                + Model toevoegen
              </button>
            )}
          </div>
        </aside>
      </section>

      <section className={base.card}>
        <div className={base.cardHeader}>
          <div>
            <h2 className={base.cardTitle}>Fotoshoots</h2>
            <p className={base.cardDescription}>
              Keur een foto goed om hem in de Bibliotheek en het Media Center van elk artikel uit
              de outfit te zetten. Moet er iets anders, geef dan feedback; je krijgt een nieuwe versie ernaast.
              Is een foto niet bruikbaar, keur hem dan af.
            </p>
          </div>
          {rejectedCount > 0 && (
            <button
              type="button"
              className={base.secondaryButton}
              aria-pressed={showRejected}
              onClick={() => setShowRejected((current) => !current)}
            >
              {showRejected ? "Verberg" : "Toon"} afgekeurde foto&apos;s ({rejectedCount})
            </button>
          )}
        </div>
        <div className={`${base.cardBody} ${styles.shoots}`}>
          {shoots.length === 0 && (
            <p className={styles.hint}>
              {rejectedCount > 0 ? "Alle foto's zijn afgekeurd." : "Nog geen fotoshoots gemaakt."}
            </p>
          )}
          {shoots.map((shoot) => {
            const first = shoot.jobs[0];
            const outfit = first.outfitArticles.length
              ? first.outfitArticles
              : [{ id: first.articleId, code: first.articleCode, name: first.articleName }];
            return (
              <article key={shoot.key} className={styles.shoot}>
                <header className={styles.shootHeader}>
                  <div>
                    <strong>{outfit.map((article) => article.name).join(" + ")}</strong>
                    <span>
                      {outfit.map((article) => article.code).join(" · ")} ·{" "}
                      {modelNameById.get(first.modelId) ?? "Verwijderd model"} ·{" "}
                      {first.shootLocation === "custom"
                        ? "Eigen locatie"
                        : locationLabel(first.shootLocation)}
                      {poseStyleFromPreset(first.presetName) === "FREESTYLE" ? " · Freestyle" : ""}{" "}
                      · {formatDate(shoot.createdAt)}
                    </span>
                  </div>
                </header>
                <div className={styles.shotGrid}>
                  {shoot.jobs.map((job) => {
                    // Een opdracht die al lang op "bezig" staat (pagina tussendoor
                    // gesloten) mag opnieuw worden geprobeerd.
                    const stale =
                      job.status === "PROCESSING" &&
                      !generatingIds.has(job.id) &&
                      Date.now() - Date.parse(job.updatedAt) > 5 * 60_000;
                    const busy =
                      generatingIds.has(job.id) ||
                      (job.status === "PROCESSING" && !stale);
                    const approved = job.assetStatus === "APPROVED";
                    const rejected = job.assetStatus === "REJECTED";
                    return (
                      <div key={job.id} className={styles.shot}>
                        <div className={styles.shotImage}>
                          {job.resultUrl ? (
                            <button
                              type="button"
                              className={styles.zoomButton}
                              aria-label={`${poseLabel(job.pose)} van ${job.articleName} groot bekijken`}
                              onClick={() =>
                                setViewed({
                                  url: job.resultUrl!,
                                  title: `${poseLabel(job.pose)} · ${outfit
                                    .map((article) => article.name)
                                    .join(" + ")} · v${job.versionNumber}`,
                                })
                              }
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={job.resultUrl} alt="" />
                            </button>
                          ) : (
                            <span>
                              {busy ? <span className={base.spinner} /> : null}
                              {statusLabel(job)}
                            </span>
                          )}
                        </div>
                        <div className={styles.shotMeta}>
                          <strong>
                            {poseLabel(job.pose)}
                            {shoot.jobs.filter((item) => item.pose === job.pose).length > 1
                              ? ` · v${job.versionNumber}`
                              : ""}
                          </strong>
                          <span
                            className={`${base.status} ${
                              approved
                                ? base.statusCompleted
                                : job.status === "FAILED" || rejected
                                  ? base.statusFailed
                                  : busy
                                    ? base.statusProcessing
                                    : base.statusConcept
                            }`}
                          >
                            {busy ? "Bezig…" : statusLabel(job)}
                          </span>
                        </div>
                        {job.status === "FAILED" && job.errorMessage && (
                          <p className={base.fieldError}>{job.errorMessage}</p>
                        )}
                        <div className={styles.shotActions}>
                          {job.status === "COMPLETED" && !approved && !rejected && (
                            <button
                              type="button"
                              className={base.primaryButton}
                              disabled={approvingId === job.id}
                              onClick={() => void setApproval(job, "APPROVED")}
                            >
                              Goedkeuren
                            </button>
                          )}
                          {approved && (
                            <button
                              type="button"
                              className={base.secondaryButton}
                              disabled={approvingId === job.id}
                              onClick={() => void setApproval(job, "CONCEPT")}
                            >
                              Goedkeuring intrekken
                            </button>
                          )}
                          {job.status === "COMPLETED" && !rejected && (
                            <button
                              type="button"
                              className={base.dangerButton}
                              disabled={approvingId === job.id}
                              onClick={() => void setApproval(job, "REJECTED")}
                            >
                              Afkeuren
                            </button>
                          )}
                          {rejected && (
                            <>
                              <button
                                type="button"
                                className={base.secondaryButton}
                                disabled={approvingId === job.id}
                                onClick={() => void setApproval(job, "CONCEPT")}
                              >
                                Terugzetten
                              </button>
                              <button
                                type="button"
                                className={base.dangerButton}
                                disabled={approvingId === job.id}
                                onClick={() => void deleteShot(job)}
                              >
                                Verwijderen
                              </button>
                            </>
                          )}
                          {!busy && (job.status === "FAILED" || job.status === "CONCEPT" || stale) && (
                            <button
                              type="button"
                              className={base.secondaryButton}
                              onClick={() => {
                                if (
                                  window.confirm(
                                    "Deze foto opnieuw genereren? Dit kost OpenAI-tegoed.",
                                  )
                                ) {
                                  void generate([job.id]);
                                }
                              }}
                            >
                              {job.status === "CONCEPT" ? "Genereren" : "Opnieuw proberen"}
                            </button>
                          )}
                          {job.status === "COMPLETED" && !rejected && (
                            <ShotFeedback
                              disabled={busy}
                              onSubmit={(comment) => requestVersion(job, comment)}
                            />
                          )}
                          {job.resultUrl && (
                            <a className={base.secondaryButton} href={job.resultUrl} download>
                              Download
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      </section>
      {viewed && (
        <PhotoViewer url={viewed.url} title={viewed.title} onClose={() => setViewed(null)} />
      )}
    </div>
  );
}
