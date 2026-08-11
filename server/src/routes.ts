import {
  getCellAspectDistortion,
  getCellSize,
  MAX_CELL_ASPECT,
} from "@jigsaw/shared";
import express, { Router } from "express";
import { nanoid } from "nanoid";
import { parseCreateRoomBody } from "./create-room-request.js";
import type { ImageDirectories, ImageSource } from "./image-source.js";
import type { PresetRegistry } from "./presets.js";
import type { Repository } from "./repository.js";
import { buildNewRoom } from "./room-factory.js";
import {
  ACCEPTED_REQUEST_TYPES,
  MAX_UPLOAD_BYTES,
  readUpload,
  saveUpload,
} from "./uploads.js";

export type ApiDeps = {
  repository: Repository;
  presets: PresetRegistry;
  dirs: ImageDirectories;
};

export type ImageDimensions = { width: number; height: number };

// SPEC.md §3.1: unguessable rather than sequential, because it is the only thing
// protecting a room — there is no auth (§5).
const ROOM_ID_LENGTH = 12;

/**
 * How large an image is, from whichever source it belongs to: presets were
 * measured once at startup, uploads are measured on read.
 *
 * Returns null when the id names no readable image. For a preset that means the
 * registry and the disk have diverged; for an upload it means a well-formed id
 * that was never stored — a client error, since ids are handed out by this server.
 */
export function getImageDimensions(
  image: ImageSource,
  presets: PresetRegistry,
  dirs: ImageDirectories,
): ImageDimensions | null {
  if (image.source === "preset") {
    const preset = presets.list.find((entry) => entry.id === image.id);
    return preset === undefined
      ? null
      : { width: preset.width, height: preset.height };
  }

  const upload = readUpload(image.id, dirs.uploadsDir);
  return upload === null ? null : { width: upload.width, height: upload.height };
}

/**
 * The HTTP API of SPEC.md §5, over caller-supplied dependencies.
 *
 * A factory rather than a module-level router for the reason `db.ts` exports no
 * singleton: a test hands it a `:memory:` repository and a temporary uploads
 * directory, and exercises the same code production runs.
 */
export function createApiRouter({
  repository,
  presets,
  dirs,
}: ApiDeps): Router {
  const router = Router();

  router.get("/api/presets", (_req, res) => {
    res.json(presets.list);
  });

  router.post("/api/rooms", (req, res) => {
    const parsed = parseCreateRoomBody(req.body, presets.ids);
    if (!parsed.ok) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const { image, pieceCount } = parsed.value;
    const dimensions = getImageDimensions(image, presets, dirs);
    if (dimensions === null) {
      res.status(400).json({ error: "That image could not be read" });
      return;
    }

    const newRoom = buildNewRoom({
      roomId: nanoid(ROOM_ID_LENGTH),
      image,
      imageWidth: dimensions.width,
      imageHeight: dimensions.height,
      pieceCount,
      seed: (Math.random() * 0x100000000) >>> 0,
      now: Date.now(),
    });

    // Checked on the resolved grid rather than the requested count: the count is a
    // target, and it is the grid that decides whether cells come out as jigsaw
    // pieces or as ribbons (SPEC.md §5). Rare enough to be a guard rail — it takes
    // an image wider than roughly twice the piece count.
    const { room } = newRoom;
    const cell = getCellSize(room.imageWidth, room.imageHeight, room);
    if (getCellAspectDistortion(cell) > MAX_CELL_ASPECT) {
      res.status(422).json({
        error: "That image is too elongated for this piece count",
      });
      return;
    }

    repository.insertRoom(newRoom);
    res.status(201).json({ roomId: room.id });
  });

  router.get("/api/rooms/:id", (req, res) => {
    const room = repository.getRoom(req.params.id);
    if (room === null) {
      res.status(404).json({ error: "No such room" });
      return;
    }

    res.json(room);
  });

  // Raw body rather than multipart: one file, no fields, so multer would be a
  // dependency for nothing. The declared type only decides what gets buffered —
  // `saveUpload` sniffs the bytes and has the final say.
  router.post(
    "/api/images",
    express.raw({ type: ACCEPTED_REQUEST_TYPES, limit: MAX_UPLOAD_BYTES }),
    (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: "Send image bytes as the request body" });
        return;
      }

      const saved = saveUpload(req.body, dirs.uploadsDir);
      if (saved === null) {
        res.status(400).json({ error: "Not a supported image (jpeg/png/webp)" });
        return;
      }

      res.status(201).json(saved);
    },
  );

  // A handler rather than express.static: uploads are stored under a bare id with
  // no extension, so there is nothing for static serving to infer a type from, and
  // the type must come from the bytes anyway (SPEC.md §5).
  router.get("/uploads/:id", (req, res) => {
    const upload = readUpload(req.params.id, dirs.uploadsDir);
    if (upload === null) {
      res.status(404).json({ error: "No such image" });
      return;
    }

    res.setHeader("Content-Type", upload.contentType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(upload.data);
  });

  return router;
}
