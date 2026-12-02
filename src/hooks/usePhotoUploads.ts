"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  PHOTO_BUCKET,
  UPLOAD_CONCURRENCY,
  compressImage,
  extensionFor,
  photoPath,
  uploadWithProgress,
} from "@/lib/photoUpload";
import type { PostSession } from "@/hooks/usePostSession";

export type PhotoStatus = "compressing" | "waiting" | "uploading" | "done" | "error";

export interface PhotoItem {
  id: string;
  file: File;
  /** Object URL for the thumbnail. */
  preview: string;
  status: PhotoStatus;
  /** 0..1 for this photo. */
  progress: number;
  /** Bytes to send (compressed size once known). */
  bytes: number;
  path?: string;
  url?: string;
  error?: string;
}

interface Options {
  /** Session to upload with, or null when it can't be had yet (e.g. captcha not solved) — photos then wait. */
  getSession: () => Promise<PostSession | null>;
  max: number;
}

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

/**
 * Photos are compressed and uploaded the moment they're picked (3 at a time), so by the time the seller
 * presses Publish most of them are already stored. finish() waits for the rest and returns the public URLs
 * in the order the seller picked them.
 */
export function usePhotoUploads({ getSession, max }: Options) {
  const [items, setItems] = useState<PhotoItem[]>([]);
  const itemsRef = useRef<PhotoItem[]>([]);
  const bodies = useRef(new Map<string, Blob>());
  const running = useRef(new Map<string, { promise: Promise<void>; abort: AbortController }>());
  const compressing = useRef(new Map<string, Promise<void>>());
  const getSessionRef = useRef(getSession);
  useEffect(() => {
    getSessionRef.current = getSession;
  });

  const commit = useCallback(() => setItems([...itemsRef.current]), []);
  const patch = useCallback(
    (id: string, changes: Partial<PhotoItem>) => {
      itemsRef.current = itemsRef.current.map((it) => (it.id === id ? { ...it, ...changes } : it));
      commit();
    },
    [commit]
  );
  const find = (id: string) => itemsRef.current.find((it) => it.id === id);

  // One pump at a time; concurrent callers share (and can await) the one in progress
  const pumping = useRef<Promise<void> | null>(null);
  const pump = useCallback((): Promise<void> => {
    pumping.current ??= startUploads().finally(() => {
      pumping.current = null;
    });
    return pumping.current;
    // startUploads is declared below and only reads refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startUploads(): Promise<void> {
    {
      const waiting = () => itemsRef.current.filter((it) => it.status === "waiting" && !running.current.has(it.id));
      if (waiting().length === 0 || running.current.size >= UPLOAD_CONCURRENCY) return;
      const session = await getSessionRef.current();
      if (!session) return; // photos stay "waiting"; the page calls pump() again once a session is possible

      for (const item of waiting()) {
        if (running.current.size >= UPLOAD_CONCURRENCY) break;
        const body = bodies.current.get(item.id);
        if (!body) continue;
        const path = photoPath(session.userId, extensionFor(body, item.file.name));
        const abort = new AbortController();
        patch(item.id, { status: "uploading", progress: 0, path, error: undefined });
        const promise = uploadWithProgress(
          body,
          { supabaseUrl: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY, accessToken: session.accessToken, path },
          (p) => {
            if (find(item.id)?.status === "uploading") patch(item.id, { progress: p });
          },
          abort.signal
        )
          .then(() => {
            const { data } = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path);
            if (find(item.id)) patch(item.id, { status: "done", progress: 1, url: data.publicUrl });
            else void supabase.storage.from(PHOTO_BUCKET).remove([path]); // removed while uploading
          })
          .catch((err: unknown) => {
            if (err instanceof DOMException && err.name === "AbortError") return;
            if (find(item.id)) patch(item.id, { status: "error", progress: 0, error: err instanceof Error ? err.message : String(err) });
          })
          .finally(() => {
            running.current.delete(item.id);
            void pump();
          });
        running.current.set(item.id, { promise, abort });
      }
    }
  }

  const add = useCallback(
    (files: File[]) => {
      const room = Math.max(0, max - itemsRef.current.length);
      const picked = files.slice(0, room).map<PhotoItem>((file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        preview: URL.createObjectURL(file),
        status: "compressing",
        progress: 0,
        bytes: file.size,
      }));
      if (picked.length === 0) return;
      itemsRef.current = [...itemsRef.current, ...picked];
      commit();
      // Compress one after another (CPU-bound; parallel decoding of 12 MP photos can crash low-end phones),
      // and let each photo start uploading as soon as it's ready.
      let chain = Promise.resolve();
      for (const item of picked) {
        const step = chain.then(async () => {
          if (!find(item.id)) return;
          const body = await compressImage(item.file);
          bodies.current.set(item.id, body);
          if (find(item.id)) patch(item.id, { status: "waiting", bytes: body.size });
          compressing.current.delete(item.id);
          void pump();
        });
        compressing.current.set(item.id, step);
        chain = step;
      }
    },
    [commit, max, patch, pump]
  );

  const remove = useCallback(
    (id: string) => {
      const item = find(id);
      if (!item) return;
      running.current.get(id)?.abort.abort();
      if (item.status === "done" && item.path) void supabase.storage.from(PHOTO_BUCKET).remove([item.path]);
      URL.revokeObjectURL(item.preview);
      bodies.current.delete(id);
      itemsRef.current = itemsRef.current.filter((it) => it.id !== id);
      commit();
    },
    [commit]
  );

  const retryFailed = useCallback(() => {
    itemsRef.current = itemsRef.current.map((it) => (it.status === "error" ? { ...it, status: "waiting", error: undefined } : it));
    commit();
    void pump();
  }, [commit, pump]);

  /** Waits for every photo, retrying failures once. Resolves with URLs in display order; throws if any still fail. */
  const finish = useCallback(async (): Promise<string[]> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) retryFailed();
      // Loop until nothing is compressing, waiting or uploading
      for (;;) {
        await Promise.all(compressing.current.values());
        await pump();
        const active = [...running.current.values()].map((r) => r.promise);
        const pending = itemsRef.current.some((it) => it.status === "waiting" || it.status === "compressing");
        if (active.length === 0) {
          if (pending && itemsRef.current.some((it) => it.status === "waiting")) {
            // Waiting but nothing started: no session could be had (captcha). Let the caller handle it.
            throw new Error("NO_SESSION");
          }
          if (!pending) break;
        }
        await Promise.race(active.length ? active : [new Promise((r) => setTimeout(r, 50))]);
      }
      if (!itemsRef.current.some((it) => it.status === "error")) break;
    }
    const failed = itemsRef.current.find((it) => it.status === "error");
    if (failed) throw new Error(failed.error || "Photo upload failed");
    return itemsRef.current.map((it) => it.url!).filter(Boolean);
  }, [pump, retryFailed]);

  // Free thumbnails and stop transfers when the form unmounts
  useEffect(() => {
    const runningMap = running.current;
    return () => {
      runningMap.forEach((r) => r.abort.abort());
      itemsRef.current.forEach((it) => URL.revokeObjectURL(it.preview));
    };
  }, []);

  const totalBytes = items.reduce((s, it) => s + it.bytes, 0);
  const sentBytes = items.reduce((s, it) => s + it.bytes * it.progress, 0);

  return {
    items,
    add,
    remove,
    retryFailed,
    pump,
    finish,
    /** 0..1 across all photos, weighted by size. */
    overallProgress: totalBytes ? sentBytes / totalBytes : 0,
    doneCount: items.filter((it) => it.status === "done").length,
    hasErrors: items.some((it) => it.status === "error"),
    busy: items.some((it) => it.status !== "done" && it.status !== "error"),
  };
}
