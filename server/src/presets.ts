import { imageSize } from "image-size";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getImageUrl } from "./image-source.js";

export type Preset = {
  id: string;
  name: string;
  url: string;
  width: number;
  height: number;
};

export type PresetRegistry = {
  list: readonly Preset[];
  ids: ReadonlySet<string>;
};

// SPEC.md §5: raster only. SVG is excluded for the same reason uploads reject it —
// served from our own origin it is a stored-XSS vector — and the canvas needs a
// raster bitmap for drawImage clipping regardless.
const ALLOWED_TYPES = new Set(["jpg", "png", "webp"]);
const ALLOWED_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

/**
 * The bundled preset directory, `server/presets`. Anchored to this module rather
 * than the working directory, which resolves to the same place from `server/src`
 * under tsx and `server/dist` after a build — including inside the container,
 * where the Dockerfile copies the directory alongside `server/dist`.
 */
export function resolvePresetsDir(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "presets");
}

/**
 * Turns a filename into a gallery label: `alpine-lake.jpg` → `Alpine Lake`.
 *
 * Derived rather than configured, so adding a preset is only ever dropping a file
 * in. A manifest would be a second thing to keep in sync, and its drift would show
 * up as a mislabelled image rather than as an error.
 */
export function toDisplayName(filename: string): string {
  const stem = filename.slice(0, filename.length - extname(filename).length);

  return stem
    .split(/[-_\s]+/)
    .filter((word) => word.length > 0)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * Scans the preset directory once at startup, producing both the gallery for
 * GET /api/presets and the id allowlist that `validateImageSource` tests against
 * (SPEC.md §5).
 *
 * Both must come from this one scan. An id that is servable but missing from the
 * allowlist — or listed in the gallery but not on disk — is exactly how a visible
 * preset would 400 when clicked, so they are deliberately not two sources.
 *
 * Format is decided by each file's header, not its extension, so a mislabelled or
 * truncated file is dropped rather than advertised. A missing directory yields an
 * empty registry: a server with no presets is a valid server, just an upload-only one.
 */
export function loadPresetRegistry(dir: string): PresetRegistry {
  const list: Preset[] = [];

  for (const filename of listDirectory(dir)) {
    const preset = readPreset(dir, filename);
    if (preset !== null) list.push(preset);
  }

  return { list, ids: new Set(list.map((preset) => preset.id)) };
}

// Sorted so the gallery has a stable order across machines; readdir does not promise one.
function listDirectory(dir: string): string[] {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
}

/**
 * Reads one candidate file into a `Preset`, or returns null if it is not an image
 * this server will serve. Skips are warned about rather than thrown: one bad file
 * in the directory should cost that file, not startup.
 */
function readPreset(dir: string, filename: string): Preset | null {
  if (!ALLOWED_EXTENSIONS.has(extname(filename).toLowerCase())) return null;

  try {
    const { width, height, type } = imageSize(readFileSync(join(dir, filename)));

    if (type === undefined || !ALLOWED_TYPES.has(type)) {
      console.warn(`Skipping preset ${filename}: unsupported format ${type}`);
      return null;
    }

    return {
      id: filename,
      name: toDisplayName(filename),
      url: getImageUrl({ source: "preset", id: filename }),
      width,
      height,
    };
  } catch (error) {
    console.warn(`Skipping preset ${filename}: ${(error as Error).message}`);
    return null;
  }
}
