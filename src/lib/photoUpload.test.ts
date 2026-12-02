import { describe, expect, it } from "vitest";
import { PHOTO_MAX_DIMENSION, extensionFor, fitWithin, photoPath } from "./photoUpload";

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
