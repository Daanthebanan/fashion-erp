/** Haalt in de browser scherpe stilstaande beelden uit een filmpje. */

export type VideoFrame = { id: string; time: number; url: string; file: File };

const MAX_EDGE = 1536;
const CANDIDATES_PER_FRAME = 3;

function waitFor(video: HTMLVideoElement, event: string, start: () => void) {
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      window.clearTimeout(timer);
      video.removeEventListener(event, onEvent);
      video.removeEventListener("error", onError);
      if (error) reject(error);
      else resolve();
    };
    const failure = () =>
      new Error(
        "Dit filmpje kan niet worden geopend. Gebruik een MP4- of MOV-filmpje, of probeer het in Safari of Chrome.",
      );
    const onEvent = () => finish();
    const onError = () => finish(failure());
    const timer = window.setTimeout(() => finish(failure()), 20_000);
    video.addEventListener(event, onEvent);
    video.addEventListener("error", onError);
    start();
  });
}

function drawTo(canvas: HTMLCanvasElement, video: HTMLVideoElement, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("De beelden konden niet worden gelezen.");
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return context;
}

/** Hoe meer contrast tussen naburige pixels, hoe minder bewegingsonscherpte. */
function sharpness(canvas: HTMLCanvasElement, video: HTMLVideoElement) {
  const { data, width, height } = drawTo(canvas, video, 320).getImageData(
    0,
    0,
    canvas.width,
    canvas.height,
  );
  const light = (x: number, y: number) => {
    const index = (y * width + x) * 4;
    return data[index] * 0.3 + data[index + 1] * 0.59 + data[index + 2] * 0.11;
  };
  let total = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const edge =
        4 * light(x, y) - light(x - 1, y) - light(x + 1, y) - light(x, y - 1) - light(x, y + 1);
      total += edge * edge;
    }
  }
  return total / (width * height);
}

export async function extractVideoFrames(
  file: File,
  count: number,
  onProgress: (done: number) => void,
  signal: AbortSignal,
): Promise<VideoFrame[]> {
  const source = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const frames: VideoFrame[] = [];
  let complete = false;

  try {
    await waitFor(video, "loadeddata", () => {
      video.src = source;
      video.load();
    });
    if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth) {
      throw new Error("Dit filmpje heeft geen bruikbaar beeld. Kies een ander filmpje.");
    }

    const small = document.createElement("canvas");
    const large = document.createElement("canvas");
    const part = video.duration / count;
    const seek = (time: number) =>
      waitFor(video, "seeked", () => {
        video.currentTime = time;
      });

    // Per stukje film een paar momenten bekijken en alleen het scherpste bewaren.
    for (let index = 0; index < count; index += 1) {
      let best = { time: 0, score: -1 };
      for (let step = 0; step < CANDIDATES_PER_FRAME; step += 1) {
        signal.throwIfAborted();
        const time = part * (index + (step + 0.5) / CANDIDATES_PER_FRAME);
        await seek(time);
        const score = sharpness(small, video);
        if (score > best.score) best = { time, score };
      }
      await seek(best.time);
      drawTo(large, video, MAX_EDGE);
      const blob = await new Promise<Blob | null>((resolve) =>
        large.toBlob(resolve, "image/jpeg", 0.92),
      );
      signal.throwIfAborted();
      if (!blob) throw new Error("De beelden konden niet worden gelezen.");
      frames.push({
        id: String(index),
        time: best.time,
        url: URL.createObjectURL(blob),
        file: new File([blob], `beeld-${index + 1}.jpg`, { type: "image/jpeg" }),
      });
      onProgress(index + 1);
    }
    complete = true;
    return frames;
  } finally {
    if (!complete) frames.forEach((frame) => URL.revokeObjectURL(frame.url));
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(source);
  }
}
