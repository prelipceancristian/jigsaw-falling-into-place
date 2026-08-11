import { MAX_PIECE_COUNT, MIN_PIECE_COUNT } from "@jigsaw/shared";
import { validateImageSource, type ImageSource } from "./image-source.js";

export type CreateRoomRequest = { image: ImageSource; pieceCount: number };

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

/**
 * Validates the body of POST /api/rooms — `{ source, id, pieceCount }` — into a
 * request the route can act on, or an error string to return as a 400.
 *
 * TypeScript types are gone at runtime, so this is the HTTP counterpart of the
 * hand-written narrowing SPEC.md §4 requires for WebSocket messages: nothing here
 * may assume a field exists or has the declared type.
 *
 * Deliberately not checked here: whether the resolved grid keeps cells within
 * `MAX_CELL_ASPECT` (SPEC.md §5). That needs the image's dimensions, which means
 * reading it off disk, so it belongs to the route after the image is loaded — not
 * to a pure body check.
 */
export function parseCreateRoomBody(
  body: unknown,
  presetIds: ReadonlySet<string>,
): ParseResult<CreateRoomRequest> {
  if (typeof body !== "object" || body === null) {
    return { ok: false, error: "Body must be a JSON object" };
  }

  const { source, id, pieceCount } = body as Record<string, unknown>;

  const image = validateImageSource(source, id, presetIds);
  if (image === null) {
    return {
      ok: false,
      error:
        'source must be "preset" or "upload", and id must name an existing image',
    };
  }

  if (typeof pieceCount !== "number" || !Number.isInteger(pieceCount)) {
    return { ok: false, error: "pieceCount must be an integer" };
  }

  if (pieceCount < MIN_PIECE_COUNT || pieceCount > MAX_PIECE_COUNT) {
    return {
      ok: false,
      error: `pieceCount must be between ${MIN_PIECE_COUNT} and ${MAX_PIECE_COUNT}`,
    };
  }

  return { ok: true, value: { image, pieceCount } };
}
