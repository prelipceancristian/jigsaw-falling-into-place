import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadPresetRegistry, toDisplayName } from "./presets.js";

/**
 * A PNG header declaring the given dimensions and nothing else. `image-size` reads
 * only the header, so no pixel data is needed to exercise the scan — and this keeps
 * binary fixtures out of the repo.
 */
function pngHeader(width: number, height: number): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write("IHDR", 4);
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr[16] = 8; // bit depth
  ihdr[17] = 6; // colour type: RGBA
  return Buffer.concat([signature, ihdr]);
}

function gifHeader(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(10);
  buffer.write("GIF89a", 0);
  buffer.writeUInt16LE(width, 6);
  buffer.writeUInt16LE(height, 8);
  return buffer;
}

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "jigsaw-presets-"));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function write(filename: string, contents: Buffer | string): void {
  writeFileSync(join(dir, filename), contents);
}

describe("loadPresetRegistry", () => {
  it("returns an empty registry when the directory does not exist", () => {
    const registry = loadPresetRegistry(join(dir, "nope"));

    expect(registry.list).toEqual([]);
    expect(registry.ids.size).toBe(0);
  });

  it("returns an empty registry for an empty directory", () => {
    expect(loadPresetRegistry(dir).list).toEqual([]);
  });

  it("describes a preset with its id, label, url and dimensions", () => {
    write("alpine-lake.png", pngHeader(1600, 900));

    expect(loadPresetRegistry(dir).list).toEqual([
      {
        id: "alpine-lake.png",
        name: "Alpine Lake",
        url: "/presets/alpine-lake.png",
        width: 1600,
        height: 900,
      },
    ]);
  });

  it("builds the id allowlist from the same scan as the gallery", () => {
    write("one.png", pngHeader(100, 100));
    write("two.png", pngHeader(200, 200));

    const registry = loadPresetRegistry(dir);

    expect([...registry.ids]).toEqual(registry.list.map((preset) => preset.id));
  });

  it("orders the gallery stably, since readdir does not promise an order", () => {
    write("zebra.png", pngHeader(10, 10));
    write("apple.png", pngHeader(10, 10));
    write("mango.png", pngHeader(10, 10));

    expect(loadPresetRegistry(dir).list.map((preset) => preset.id)).toEqual([
      "apple.png",
      "mango.png",
      "zebra.png",
    ]);
  });

  it.each(["notes.txt", "diagram.svg", "archive.zip", "README"])(
    "ignores %s, which is not a servable image",
    (filename) => {
      write(filename, pngHeader(10, 10));

      expect(loadPresetRegistry(dir).list).toEqual([]);
    },
  );

  it("drops a file whose extension lies about its contents", () => {
    write("real.png", pngHeader(640, 480));
    write("sneaky.png", gifHeader(640, 480));

    expect(loadPresetRegistry(dir).list.map((preset) => preset.id)).toEqual([
      "real.png",
    ]);
  });

  it("drops an unreadable file without failing the whole scan", () => {
    write("truncated.png", "not really a png");
    write("good.png", pngHeader(800, 600));

    expect(loadPresetRegistry(dir).list.map((preset) => preset.id)).toEqual([
      "good.png",
    ]);
  });
});

describe("toDisplayName", () => {
  it.each([
    ["alpine-lake.jpg", "Alpine Lake"],
    ["harbour.png", "Harbour"],
    ["misty_forest_dawn.webp", "Misty Forest Dawn"],
    ["Golden Gate.jpeg", "Golden Gate"],
    ["city--at---night.png", "City At Night"],
    ["no-extension", "No Extension"],
  ])("renders %s as %s", (filename, expected) => {
    expect(toDisplayName(filename)).toBe(expected);
  });
});
