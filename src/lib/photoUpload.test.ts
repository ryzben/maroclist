import { describe, expect, it } from "vitest";
import { PHOTO_MAX_DIMENSION, extensionFor, fitWithin, mapWithConcurrency, photoPath } from "./photoUpload";

describe("fitWithin", () => {
  it("scales a landscape phone photo down to the max long side", () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: PHOTO_MAX_DIMENSION, height: 1200 });
  });
  it("scales a portrait photo by its height", () => {
    expect(fitWithin(3024, 4032)).toEqual({ width: 1200, height: PHOTO_MAX_DIMENSION });
  });
  it("never upscales small images", () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
  it("handles empty dimensions", () => {
    expect(fitWithin(0, 100)).toEqual({ width: 0, height: 0 });
  });
});

describe("photoPath", () => {
  it("puts the user id first (storage RLS checks the first folder)", () => {
    expect(photoPath("uid-1", "JPG", 1700000000000, 0.123456789)).toMatch(/^uid-1\/1700000000000-[a-z0-9]+\.jpg$/);
  });
  it("sanitises the extension", () => {
    expect(photoPath("u", "../x", 1, 0.5)).toMatch(/\.x$/);
    expect(photoPath("u", "", 1, 0.5)).toMatch(/\.jpg$/);
  });
});

describe("extensionFor", () => {
  it("uses the MIME type when known", () => {
    expect(extensionFor(new Blob([], { type: "image/jpeg" }), "IMG_1.HEIC")).toBe("jpg");
    expect(extensionFor(new Blob([], { type: "image/webp" }))).toBe("webp");
  });
  it("falls back to the file name", () => {
    expect(extensionFor(new Blob([]), "photo.png")).toBe("png");
  });
});

describe("mapWithConcurrency", () => {
  it("keeps input order and never runs more than the limit at once", async () => {
    let running = 0;
    let peak = 0;
    const out = await mapWithConcurrency([30, 10, 20, 5, 15], 3, async (ms, i) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, ms));
      running--;
      return i;
    });
    expect(out).toEqual([0, 1, 2, 3, 4]);
    expect(peak).toBe(3);
  });
  it("handles an empty list", async () => {
    expect(await mapWithConcurrency([], 3, async () => 1)).toEqual([]);
  });
  it("stops starting new tasks after the first failure", async () => {
    const started: number[] = [];
    const run = mapWithConcurrency([0, 1, 2, 3, 4, 5], 2, async (n) => {
      started.push(n);
      await new Promise((r) => setTimeout(r, n === 0 ? 5 : 20));
      if (n === 0) throw new Error("first failed");
      return n;
    });
    await expect(run).rejects.toThrow("first failed");
    // 0 and 1 start together; 0 fails, so 2–5 are never started
    expect(started).toEqual([0, 1]);
  });
  it("rejects when a task fails", async () => {
    await expect(mapWithConcurrency([1, 2], 2, async (n) => { if (n === 2) throw new Error("boom"); return n; })).rejects.toThrow("boom");
  });
});
