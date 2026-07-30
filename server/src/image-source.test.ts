import { describe, expect, it } from "vitest";
import {
  getImageUrl,
  resolveImagePath,
  validateImageSource,
} from "./image-source.js";

const PRESETS = new Set(["alpine-lake.jpg", "harbour.png"]);
const DIRS = { presetsDir: "/srv/presets", uploadsDir: "/srv/data/uploads" };

describe("validateImageSource", () => {
  it("accepts a preset that exists", () => {
    expect(validateImageSource("preset", "harbour.png", PRESETS)).toEqual({
      source: "preset",
      id: "harbour.png",
    });
  });

  it("rejects a preset that is not in the allowlist", () => {
    expect(validateImageSource("preset", "not-bundled.jpg", PRESETS)).toBeNull();
  });

  it("accepts an upload id in the nanoid alphabet", () => {
    expect(validateImageSource("upload", "V1StGXR8_Z5j", PRESETS)).toEqual({
      source: "upload",
      id: "V1StGXR8_Z5j",
    });
  });

  it.each([
    ["traversal", "../../../etc/passwd"],
    ["a bare parent ref", ".."],
    ["a nested path", "uploads/V1StGXR8_Z5j"],
    ["an absolute path", "/etc/passwd"],
    ["an extension", "V1StGXR8_Z5.png"],
    ["too few characters", "V1StGXR8"],
    ["too many characters", "V1StGXR8_Z5jX"],
    ["an empty string", ""],
    ["a null byte", "V1StGXR8_Z5\0"],
    ["a trailing newline", "V1StGXR8_Z5j\n"],
  ])("rejects an upload id containing %s", (_label, id) => {
    expect(validateImageSource("upload", id, PRESETS)).toBeNull();
  });

  it("rejects an unknown source, including one that looks path-like", () => {
    expect(validateImageSource("presets", "harbour.png", PRESETS)).toBeNull();
    expect(validateImageSource("/uploads", "harbour.png", PRESETS)).toBeNull();
    expect(validateImageSource(undefined, "harbour.png", PRESETS)).toBeNull();
  });

  it("rejects a non-string id, whatever its runtime type", () => {
    expect(validateImageSource("upload", 12, PRESETS)).toBeNull();
    expect(validateImageSource("upload", null, PRESETS)).toBeNull();
    expect(validateImageSource("upload", ["V1StGXR8_Z5j"], PRESETS)).toBeNull();
  });
});

describe("getImageUrl", () => {
  it("routes each source to its own public prefix", () => {
    expect(getImageUrl({ source: "preset", id: "harbour.png" })).toBe(
      "/presets/harbour.png",
    );
    expect(getImageUrl({ source: "upload", id: "V1StGXR8_Z5j" })).toBe(
      "/uploads/V1StGXR8_Z5j",
    );
  });
});

describe("resolveImagePath", () => {
  it("joins a validated id to the directory for its source", () => {
    expect(
      resolveImagePath({ source: "preset", id: "harbour.png" }, DIRS),
    ).toBe("/srv/presets/harbour.png");
    expect(
      resolveImagePath({ source: "upload", id: "V1StGXR8_Z5j" }, DIRS),
    ).toBe("/srv/data/uploads/V1StGXR8_Z5j");
  });

  it("keeps every id that validation admits inside its directory", () => {
    for (const id of ["V1StGXR8_Z5j", "aaaaaaaaaaaa", "----________"]) {
      const image = validateImageSource("upload", id, PRESETS);
      expect(image).not.toBeNull();
      expect(resolveImagePath(image!, DIRS).startsWith(DIRS.uploadsDir)).toBe(
        true,
      );
    }
  });
});
