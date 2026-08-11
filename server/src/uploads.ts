import { imageSize } from "image-size";
import { nanoid } from "nanoid";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { UPLOAD_ID_PATTERN } from "./image-source.js";

export type UploadInfo = { width: number; height: number; contentType: string };

export type SavedUpload = { imageId: string; width: number; height: number };

// Dimensions come along with the bytes because reading them is the same parse that
// decides the content type — the room-creation path wants them, serving does not.
export type StoredUpload = UploadInfo & { data: Buffer };

// SPEC.md §5. SVG is absent rather than excluded: it is not a raster format, so it
// never reaches an allowlist entry. Serving one from our own origin would be a
// stored-XSS vector, and the canvas needs a bitmap to clip against regardless.
const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

// The parsed content types a client may declare on POST /api/images. Only the body
// sniff decides the real format; this list exists so express.raw knows which
// requests to buffer at all.
export const ACCEPTED_REQUEST_TYPES = ["image/jpeg", "image/png", "image/webp"];

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

// Small enough that a puzzle would be a blur, large enough that a decoder is being
// asked to allocate gigabytes. Neither is a picture anyone meant to upload.
const MIN_DIMENSION = 64;
const MAX_DIMENSION = 12000;

export const UPLOAD_ID_LENGTH = 12;

/**
 * Where uploads are written: `UPLOADS_DIR` when set, else `<repo>/data/uploads`.
 *
 * The default sits under `data/` deliberately — that is the directory
 * docker-compose mounts from the host, so uploads outlive a container rebuild the
 * same way the database does. Anchored to this module rather than `process.cwd()`
 * for the reason `resolveDbPath` is, and resolves alike from `src` under tsx and
 * `dist` after a build.
 */
export function resolveUploadsDir(): string {
  const fromEnv = process.env.UPLOADS_DIR;
  if (fromEnv) return fromEnv;

  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  return join(repoRoot, "data", "uploads");
}

/**
 * Identifies an upload from its bytes, or returns null if it is not an image this
 * server will serve.
 *
 * The header decides the format — the request's Content-Type and any filename are
 * attacker-controlled and never consulted (SPEC.md §5). Dimensions come out of the
 * same read, so the format check and the plausibility check cost one parse.
 */
export function sniffUpload(data: Buffer): UploadInfo | null {
  let width: number | undefined;
  let height: number | undefined;
  let type: string | undefined;

  try {
    ({ width, height, type } = imageSize(data));
  } catch {
    return null; // unparseable header: not an image, whatever it claims to be
  }

  if (type === undefined || !(type in CONTENT_TYPES)) return null;
  if (!isPlausibleDimension(width) || !isPlausibleDimension(height)) return null;

  return { width, height, contentType: CONTENT_TYPES[type] };
}

function isPlausibleDimension(value: number | undefined): value is number {
  return (
    value !== undefined && value >= MIN_DIMENSION && value <= MAX_DIMENSION
  );
}

/**
 * Stores an upload under a fresh id, or returns null if the bytes are not a
 * servable image.
 *
 * The file is named by its id alone, with no extension: the id is what a room
 * persists and what `UPLOAD_ID_PATTERN` constrains, and an extension would be a
 * second thing to keep in step for no gain, since the format is sniffed on read
 * anyway. Returning null rather than throwing matches `validateImageSource` —
 * rejection here is an ordinary outcome, not an exception.
 */
export function saveUpload(data: Buffer, dir: string): SavedUpload | null {
  const info = sniffUpload(data);
  if (info === null) return null;

  const imageId = nanoid(UPLOAD_ID_LENGTH);

  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, imageId), data);

  return { imageId, width: info.width, height: info.height };
}

/**
 * Reads a stored upload, or returns null if the id names nothing servable.
 *
 * The id is checked against the nanoid alphabet before it is joined into a path,
 * so a caller cannot contribute a path segment (SPEC.md §5) — the guarantee comes
 * from the alphabet having no `.` or `/` in it, not from stripping anything. The
 * content type is re-derived from the stored bytes for the same reason it was on
 * the way in.
 */
export function readUpload(id: string, dir: string): StoredUpload | null {
  if (!UPLOAD_ID_PATTERN.test(id)) return null;

  let data: Buffer;
  try {
    data = readFileSync(join(dir, id));
  } catch {
    return null;
  }

  const info = sniffUpload(data);
  return info === null ? null : { ...info, data };
}
