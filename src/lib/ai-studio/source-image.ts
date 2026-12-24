/** Regels voor bronfoto's in AI Studio; gelden in de browser en op de server. */

export const SOURCE_IMAGE_MAX_SIZE = 15 * 1024 * 1024;

export const SOURCE_IMAGE_TOO_LARGE =
  "De bronfoto is te groot. Gebruik een foto van maximaal 15 MB.";

const allowedTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

/** Geeft de reden waarom een bronfoto niet mag, of een lege tekst als hij goed is. */
export function sourceImageProblem(size: number, mimeType: string) {
  if (!allowedTypes.has(mimeType)) {
    return "Gebruik een JPG-, PNG-, WebP-, HEIC- of HEIF-afbeelding.";
  }
  if (!Number.isFinite(size) || size <= 0) return "Het gekozen bestand is leeg.";
  if (size > SOURCE_IMAGE_MAX_SIZE) return SOURCE_IMAGE_TOO_LARGE;
  return "";
}

function sanitizeFileName(fileName: string) {
  const extension = fileName.includes(".")
    ? (fileName.split(".").pop() ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8)
    : "";
  const baseName = fileName
    .replace(/\.[^/.]+$/, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

  return `${baseName || "bronfoto"}${extension ? `.${extension}` : ""}`;
}

export function sourceImagePath(organizationId: string, jobId: string, fileName: string) {
  return [organizationId, "sources", jobId, sanitizeFileName(fileName)].join("/");
}

/** Haalt het opdracht-ID uit een pad van sourceImagePath; null bij elk ander pad. */
export function jobIdFromSourcePath(path: string, organizationId: string) {
  const parts = path.split("/");
  if (
    parts.length !== 4 ||
    parts[0] !== organizationId ||
    parts[1] !== "sources" ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(parts[2]) ||
    !/^[a-zA-Z0-9_-]+(\.[a-z0-9]+)?$/.test(parts[3])
  ) {
    return null;
  }
  return parts[2];
}

/** Niet elke browser geeft bij HEIC een bestandstype mee; gebruik dan de extensie. */
export function withImageType(file: File) {
  if (file.type && file.type !== "application/octet-stream") return file;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const type = { heic: "image/heic", heif: "image/heif", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" }[extension];
  return type ? new File([file], file.name, { type, lastModified: file.lastModified }) : file;
}
