import { join } from "node:path";

export type ImageSourceKind = "preset" | "upload";

// Which gallery an image came from, plus its id within that gallery. The pair is
// the room's image identity everywhere: request body, `rooms` row, and path lookup.
export type ImageSource = { source: ImageSourceKind; id: string };

export type ImageDirectories = { presetsDir: string; uploadsDir: string };

// nanoid's default alphabet at the 12 characters SPEC.md §3.1 uses for ids.
// It excludes '.' and '/', so an id that matches cannot express traversal at all —
// the guarantee comes from the alphabet rather than from stripping bad input.
export const UPLOAD_ID_PATTERN = /^[A-Za-z0-9_-]{12}$/;

export function isImageSourceKind(value: unknown): value is ImageSourceKind {
  return value === "preset" || value === "upload";
}

/**
 * Narrows an untrusted `(source, id)` pair from a request body into an
 * `ImageSource`, or returns null if it names no image this server will serve.
 *
 * Both arms are allowlists rather than a sanitising pass over a caller-supplied
 * path: a preset id must be a member of `presetIds` (built by scanning the
 * server's own preset directory at startup), and an upload id must match the
 * nanoid alphabet exactly. Callers never receive a path from the client — they
 * build one with `resolveImagePath` from the validated id.
 *
 * That matters because SPEC.md §5 leaves POST /api/rooms unauthenticated by
 * design; the unguessable room id protects existing rooms, not room creation. This
 * check is what stops an anonymous caller turning it into an arbitrary file read.
 */
export function validateImageSource(
  source: unknown,
  id: unknown,
  presetIds: ReadonlySet<string>,
): ImageSource | null {
  if (!isImageSourceKind(source) || typeof id !== "string") return null;

  if (source === "preset") {
    return presetIds.has(id) ? { source, id } : null;
  }

  return UPLOAD_ID_PATTERN.test(id) ? { source, id } : null;
}

/**
 * The public URL for an image, which is what `Room.imageUrl` carries over the
 * wire. Rooms persist the source/id pair instead of a URL or an absolute path, so
 * a database written on the host stays valid inside the container, where the same
 * data directory is mounted at a different absolute path.
 */
export function getImageUrl(image: ImageSource): string {
  return image.source === "preset"
    ? `/presets/${image.id}`
    : `/uploads/${image.id}`;
}

/**
 * Where an image sits on disk. Only ever call this with an `ImageSource` that came
 * back from `validateImageSource` — it does no checking of its own, and a
 * hand-built id would join straight into the path.
 */
export function resolveImagePath(
  image: ImageSource,
  dirs: ImageDirectories,
): string {
  const dir = image.source === "preset" ? dirs.presetsDir : dirs.uploadsDir;
  return join(dir, image.id);
}
