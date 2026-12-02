"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertCircle, Check, ImagePlus, Loader2, RotateCw, X } from "lucide-react";
import type { PhotoItem } from "@/hooks/usePhotoUploads";

export const PHOTO_ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
/** Before compression. Phones rarely exceed 12 MB; anything bigger is usually not a photo. */
export const PHOTO_MAX_SOURCE_SIZE = 20 * 1024 * 1024;
export const MAX_PHOTOS = 10;

interface Props {
  items: PhotoItem[];
  onAdd: (files: File[]) => void;
  onRemove: (id: string) => void;
  onRetry: () => void;
  overallProgress: number;
  doneCount: number;
  /** True while there's no session yet (captcha unsolved): picked photos wait instead of uploading. */
  waitingForCheck?: boolean;
  /** Grid columns on phones. */
  columns?: 3 | 4;
}

/** Photo grid with per-photo upload state and one overall progress bar. Uploads run in usePhotoUploads. */
export default function PhotoPicker({ items, onAdd, onRemove, onRetry, overallProgress, doneCount, waitingForCheck, columns = 4 }: Props) {
  const t = useTranslations();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");

  function handleFiles(list: FileList | null) {
    if (!list) return;
    setError("");
    const files = Array.from(list);
    const ok = files.filter((f) => PHOTO_ALLOWED_TYPES.includes(f.type) && f.size <= PHOTO_MAX_SOURCE_SIZE);
    if (ok.length < files.length) {
      setError(files.some((f) => !PHOTO_ALLOWED_TYPES.includes(f.type)) ? t("wizard.photoTypeError") : t("wizard.photoSizeError"));
    }
    onAdd(ok);
    if (inputRef.current) inputRef.current.value = ""; // allow picking the same photo again after removing it
  }

  const total = items.length;
  const hasErrors = items.some((it) => it.status === "error");
  const allDone = total > 0 && doneCount === total;

  return (
    <div>
      <div className={`grid gap-2 ${columns === 3 ? "grid-cols-3 sm:grid-cols-5" : "grid-cols-4"}`}>
        {items.map((it, i) => (
          <div key={it.id} className="relative aspect-square overflow-hidden rounded-xl bg-gray-100">
            <img
              src={it.preview}
              alt=""
              className={`h-full w-full object-cover transition ${it.status === "done" ? "" : "opacity-60"}`}
            />
            {i === 0 && (
              <span className="absolute start-1 top-1 z-10 rounded-full bg-orange-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                1
              </span>
            )}
            {/* Per-photo state */}
            <div className="absolute inset-x-1 bottom-1 flex items-center justify-center">
              {it.status === "uploading" && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/70">
                  <div className="h-full rounded-full bg-orange-500 transition-[width]" style={{ width: `${Math.round(it.progress * 100)}%` }} />
                </div>
              )}
              {(it.status === "compressing" || (it.status === "waiting" && !waitingForCheck)) && (
                <Loader2 className="h-4 w-4 animate-spin text-gray-700" aria-hidden />
              )}
              {it.status === "done" && (
                <span className="rounded-full bg-emerald-500 p-0.5 text-white">
                  <Check className="h-3 w-3" aria-hidden />
                </span>
              )}
              {it.status === "error" && (
                <span className="rounded-full bg-red-500 p-0.5 text-white">
                  <AlertCircle className="h-3 w-3" aria-hidden />
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onRemove(it.id)}
              className="absolute end-1 top-1 rounded-full bg-black/60 p-0.5 text-white"
              aria-label={t("common.removePhoto")}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}
        {total < MAX_PHOTOS && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-gray-300 text-gray-400 transition hover:border-orange-400 hover:bg-orange-50"
          >
            <ImagePlus className="h-6 w-6" />
            <span className="text-[10px] font-semibold">{total}/{MAX_PHOTOS}</span>
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => handleFiles(e.target.files)} />

      {/* Overall progress */}
      {total > 0 && (
        <div className="mt-3" aria-live="polite">
          {waitingForCheck && !allDone ? (
            <p className="text-xs text-gray-500">{t("upload.waitingForCheck")}</p>
          ) : (
            <>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-gray-100"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(overallProgress * 100)}
                aria-label={t("upload.progressLabel")}
              >
                <div
                  className={`h-full rounded-full transition-[width] ${allDone ? "bg-emerald-500" : "bg-orange-500"}`}
                  style={{ width: `${Math.round((allDone ? 1 : overallProgress) * 100)}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-gray-500">
                {allDone ? t("upload.allDone") : t("upload.progress", { done: doneCount, total })}
              </p>
            </>
          )}
          {hasErrors && (
            <button type="button" onClick={onRetry} className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:underline">
              <RotateCw className="h-3 w-3" />
              {t("upload.failedRetry")}
            </button>
          )}
        </div>
      )}

      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
    </div>
  );
}
