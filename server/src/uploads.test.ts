import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { UPLOAD_ID_PATTERN } from "./image-source.js";
import { resolvePresetsDir } from "./presets.js";
import {
  readUpload,
  resolveUploadsDir,
  saveUpload,
  sniffUpload,
} from "./uploads.js";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "jigsaw-uploads-"));
}

const JPEG = readFileSync(join(resolvePresetsDir(), "misty-forest.jpg"));

// Only the IHDR chunk is read, so the rest of a PNG is unnecessary here.
function png(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(33);
  buffer.write("\x89PNG\r\n\x1a\n", 0, "binary");
  buffer.writeUInt32BE(13, 8);
  buffer.write("IHDR", 12);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  buffer[24] = 8; // bit depth
  buffer[25] = 6; // truecolour with alpha
  return buffer;
}

// A VP8X (extended) WebP header, which carries its dimensions minus one.
function webp(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(30);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(22, 4);
  buffer.write("WEBP", 8);
  buffer.write("VP8X", 12);
  buffer.writeUInt32LE(10, 16);
  buffer.writeUIntLE(width - 1, 24, 3);
  buffer.writeUIntLE(height - 1, 27, 3);
  return buffer;
}

const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">' +
    '<script>alert(1)</script></svg>',
);

describe("sniffUpload", () => {
  it("accepts the three raster formats and reports their dimensions", () => {
    expect(sniffUpload(JPEG)).toMatchObject({ contentType: "image/jpeg" });
    expect(sniffUpload(png(800, 600))).toEqual({
      width: 800,
      height: 600,
      contentType: "image/png",
    });
    expect(sniffUpload(webp(640, 480))).toEqual({
      width: 640,
      height: 480,
      contentType: "image/webp",
    });
  });

  // SPEC.md §5: served from our own origin, an SVG is a stored-XSS vector. It is
  // rejected by not being on the allowlist, not by a rule of its own.
  it("rejects SVG", () => {
    expect(sniffUpload(SVG)).toBeNull();
  });

  it("rejects what is not an image at all", () => {
    expect(sniffUpload(Buffer.from("just some text"))).toBeNull();
    expect(sniffUpload(Buffer.alloc(0))).toBeNull();
  });

  // The extension a caller claims is never consulted — only these bytes are.
  it("ignores a misleading name and judges the bytes", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "totally-real.png"), SVG);

    expect(sniffUpload(readFileSync(join(dir, "totally-real.png")))).toBeNull();
  });

  it("rejects implausible dimensions at both ends", () => {
    expect(sniffUpload(png(4, 4))).toBeNull();
    expect(sniffUpload(png(40000, 40000))).toBeNull();
  });
});

describe("saveUpload", () => {
  it("stores the bytes under an id matching the nanoid alphabet", () => {
    const dir = tempDir();
    const saved = saveUpload(png(800, 600), dir);

    expect(saved?.imageId).toMatch(UPLOAD_ID_PATTERN);
    expect(saved).toMatchObject({ width: 800, height: 600 });
  });

  it("gives each upload its own id", () => {
    const dir = tempDir();
    const a = saveUpload(JPEG, dir);
    const b = saveUpload(JPEG, dir);

    expect(a?.imageId).not.toBe(b?.imageId);
  });

  it("writes nothing when the bytes are not a servable image", () => {
    expect(saveUpload(SVG, tempDir())).toBeNull();
  });
});

describe("readUpload", () => {
  it("reads back what was saved, typed from the stored bytes", () => {
    const dir = tempDir();
    const saved = saveUpload(JPEG, dir);
    const read = readUpload(saved!.imageId, dir);

    expect(read?.contentType).toBe("image/jpeg");
    expect(read?.data.equals(JPEG)).toBe(true);
  });

  it("returns null for an unknown id", () => {
    expect(readUpload("aaaaaaaaaaaa", tempDir())).toBeNull();
  });

  // The id is checked against the alphabet before it is joined into a path, so
  // traversal is unrepresentable rather than filtered (SPEC.md §5).
  it("refuses ids that are not nanoids", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "secret.txt"), "sensitive");

    expect(readUpload("../../etc/passwd", dir)).toBeNull();
    expect(readUpload("secret.txt", dir)).toBeNull();
  });
});

describe("resolveUploadsDir", () => {
  const original = process.env.UPLOADS_DIR;

  afterEach(() => {
    if (original === undefined) delete process.env.UPLOADS_DIR;
    else process.env.UPLOADS_DIR = original;
  });

  it("prefers UPLOADS_DIR when set", () => {
    process.env.UPLOADS_DIR = "/tmp/custom-uploads";

    expect(resolveUploadsDir()).toBe("/tmp/custom-uploads");
  });

  // Under data/, or docker-compose's volume would not cover it and uploads would
  // vanish on every rebuild.
  it("falls back inside the repo's data dir", () => {
    delete process.env.UPLOADS_DIR;

    expect(resolveUploadsDir()).toMatch(/[/\\]data[/\\]uploads$/);
  });
});
