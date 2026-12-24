import { createClient } from "@/lib/supabase/client";
import { SOURCE_IMAGE_TOO_LARGE, sourceImageProblem } from "./source-image";

async function readJson(response: Response, fallback: string) {
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.ok && body) return body;
  if (typeof body?.error === "string" && body.error) throw new Error(body.error);
  if (response.status === 413) throw new Error(SOURCE_IMAGE_TOO_LARGE);
  throw new Error(`${fallback} (foutcode ${response.status}). Probeer het opnieuw.`);
}

function post(url: string, body: unknown) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => {
    throw new Error("Geen verbinding met Stitch. Controleer je internet en probeer het opnieuw.");
  });
}

/** Zet de bronfoto rechtstreeks in de opslag en legt daarna de opdracht vast. */
export async function saveSourceImage(file: File, details: Record<string, string>) {
  const problem = sourceImageProblem(file.size, file.type);
  if (problem) throw new Error(problem);

  const upload = await readJson(
    await post("/api/ai-studio/jobs/source-upload", {
      fileName: file.name,
      mimeType: file.type,
      size: file.size,
    }),
    "De upload kon niet worden voorbereid",
  );
  const sourcePath = String(upload.path);

  const { error } = await createClient()
    .storage.from("ai-studio")
    .uploadToSignedUrl(sourcePath, String(upload.token), file, { contentType: file.type });

  if (error) {
    if (/maximum allowed size|too large/i.test(error.message)) {
      throw new Error(SOURCE_IMAGE_TOO_LARGE);
    }
    if (/failed to fetch|network|load failed/i.test(error.message)) {
      throw new Error(
        "De verbinding viel weg tijdens het uploaden. Controleer je internet en probeer het opnieuw.",
      );
    }
    throw new Error(`De bronfoto uploaden is mislukt: ${error.message}`);
  }

  return readJson(
    await post("/api/ai-studio/jobs", { ...details, sourcePath, sourceFileName: file.name }),
    "De bronfoto kon niet worden opgeslagen",
  );
}
