/**
 * Fast listing-photo uploads for slow mobile connections (sellers in Morocco, storage in us-east-2).
 *
 * - compressImage(): shrinks phone photos in the browser before sending (3–8 MB → ~200–400 KB). 1600 px on
 *   the long side is sharper than any place the site shows a photo (lightbox included).
 * - uploadWithProgress(): one Storage upload over XHR so we get byte-level progress (supabase-js has none).
 * - Concurrency and ordering live in src/hooks/usePhotoUploads.ts.
 */

export const PHOTO_MAX_DIMENSION = 1600;
export const PHOTO_JPEG_QUALITY = 0.82;
export const PHOTO_BUCKET = "property-images";
/** Parallel uploads. 3 keeps a mobile link busy without starving each transfer. */
export const UPLOAD_CONCURRENCY = 3;

/** Target size that fits inside max × max, keeping the aspect ratio. Never upscales. */
export function fitWithin(width: number, height: number, max = PHOTO_MAX_DIMENSION): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** Storage object path: `<userId>/<timestamp>-<random>.<ext>` (first folder must be the uid for RLS). */
export function photoPath(userId: string, ext: string, now = Date.now(), rand = Math.random()): string {
  const clean = ext.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
  return `${userId}/${now}-${rand.toString(36).slice(2, 10)}.${clean}`;
}

/** File extension for an upload body. */
export function extensionFor(blob: Blob, fallbackName = ""): string {
  const fromType: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
  return fromType[blob.type] ?? (fallbackName.split(".").pop() || "jpg");
}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      // "from-image" applies the EXIF rotation, so portrait phone photos aren't saved sideways
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // fall through to <img> (older Safari)
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

/**
 * Returns a resized JPEG, or the original file when compressing can't help (GIF animations, tiny files,
 * a browser that can't decode it). Never throws: a failed compression just means a bigger upload.
 */
export async function compressImage(file: File): Promise<Blob> {
  if (file.type === "image/gif" || file.size < 300 * 1024) return file;
  try {
    const img = await decode(file);
    try {
      const { width, height } = fitWithin(img.width, img.height);
      if (!width || !height) return file;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return file;
      // PNG/WebP may be transparent; JPEG has no alpha, so paint white instead of black
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img.source, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", PHOTO_JPEG_QUALITY));
      return blob && blob.size < file.size ? blob : file;
    } finally {
      img.close();
    }
  } catch {
    return file;
  }
}

export interface UploadTarget {
  supabaseUrl: string;
  anonKey: string;
  accessToken: string;
  path: string;
}

/** Uploads one object to Supabase Storage, reporting progress 0..1. Resolves when stored. */
export function uploadWithProgress(
  body: Blob,
  target: UploadTarget,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const base = target.supabaseUrl.replace(/\/+$/, "");
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${base}/storage/v1/object/${PHOTO_BUCKET}/${target.path.split("/").map(encodeURIComponent).join("/")}`);
    xhr.setRequestHeader("Authorization", `Bearer ${target.accessToken}`);
    xhr.setRequestHeader("apikey", target.anonKey);
    xhr.setRequestHeader("Content-Type", body.type || "application/octet-stream");
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("cache-control", "max-age=3600");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve();
      } else {
        let message = `Upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText) as { message?: string; error?: string };
          message = parsed.message || parsed.error || message;
        } catch {
          // keep the status message
        }
        reject(new Error(message));
      }
    };
    xhr.onerror = () => reject(new Error("Network error while uploading a photo"));
    xhr.ontimeout = () => reject(new Error("Photo upload timed out"));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

/**
 * Runs `task` over `items` with at most `limit` running at once. Results keep the input order.
 * On the first failure no new tasks are started; the ones already running finish, then it rejects with
 * that first error. (So a failed save doesn't keep uploading the remaining photos into storage.)
 */
export async function mapWithConcurrency<T, R>(items: T[], limit: number, task: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failure: { error: unknown } | null = null;
  async function worker() {
    while (!failure && next < items.length) {
      const i = next++;
      try {
        results[i] = await task(items[i], i);
      } catch (error) {
        failure ??= { error };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  if (failure) throw (failure as { error: unknown }).error;
  return results;
}
