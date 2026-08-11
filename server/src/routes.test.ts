import express from "express";
import { mkdtempSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { IN_MEMORY_PATH, migrate, openDatabase, type DB } from "./db.js";
import { loadPresetRegistry, resolvePresetsDir } from "./presets.js";
import { createRepository } from "./repository.js";
import { createApiRouter } from "./routes.js";

const presetsDir = resolvePresetsDir();
const presets = loadPresetRegistry(presetsDir);
const PRESET_ID = "misty-forest.jpg";
const JPEG = readFileSync(join(presetsDir, PRESET_ID));

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "jigsaw-routes-"));
}

// A real listener on a real port, driven with fetch — the same code production
// runs, minus the WebSocket half. Cheaper than it looks, and it means the JSON
// bodies and status codes under test are the ones a client would actually see.
function startServer(db: DB, uploadsDir: string): Promise<Server> {
  const app = express();
  app.use(express.json());
  app.use(
    createApiRouter({
      repository: createRepository(db),
      presets,
      dirs: { presetsDir, uploadsDir },
    }),
  );

  const server = createServer(app);
  return new Promise((resolve) => server.listen(0, () => resolve(server)));
}

function urlOf(server: Server): string {
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("the HTTP API", () => {
  let db: DB;
  let server: Server;
  let base: string;
  let uploadsDir: string;

  beforeEach(async () => {
    db = openDatabase(IN_MEMORY_PATH);
    migrate(db);
    uploadsDir = tempDir();
    server = await startServer(db, uploadsDir);
    base = urlOf(server);
  });

  afterEach(() => {
    server.close();
    db.close();
  });

  function createRoom(body: unknown): Promise<Response> {
    return fetch(`${base}/api/rooms`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  function postImage(data: Buffer, contentType: string): Promise<Response> {
    return fetch(`${base}/api/images`, {
      method: "POST",
      headers: { "content-type": contentType },
      body: new Uint8Array(data), // fetch's BodyInit does not include Buffer
    });
  }

  describe("POST /api/rooms", () => {
    it("creates a room from a preset and returns its id", async () => {
      const response = await createRoom({
        source: "preset",
        id: PRESET_ID,
        pieceCount: 48,
      });

      expect(response.status).toBe(201);
      expect((await response.json()).roomId).toMatch(/^[A-Za-z0-9_-]{12}$/);
    });

    it("gives two rooms different ids", async () => {
      const body = { source: "preset", id: PRESET_ID, pieceCount: 24 };
      const first = await (await createRoom(body)).json();
      const second = await (await createRoom(body)).json();

      expect(first.roomId).not.toBe(second.roomId);
    });

    it("rejects an image the server does not serve", async () => {
      const response = await createRoom({
        source: "preset",
        id: "../../etc/passwd",
        pieceCount: 24,
      });

      expect(response.status).toBe(400);
    });

    it("rejects a piece count outside the supported range", async () => {
      const low = await createRoom({
        source: "preset",
        id: PRESET_ID,
        pieceCount: 4,
      });
      const high = await createRoom({
        source: "preset",
        id: PRESET_ID,
        pieceCount: 5000,
      });

      expect(low.status).toBe(400);
      expect(high.status).toBe(400);
    });

    it("rejects an upload id that was never stored", async () => {
      const response = await createRoom({
        source: "upload",
        id: "aaaaaaaaaaaa",
        pieceCount: 24,
      });

      expect(response.status).toBe(400);
    });

    // The MAX_CELL_ASPECT guard rail: no grid near 12 pieces can cut square cells
    // out of a 48:1 strip, so the pairing is refused rather than cut into ribbons.
    it("refuses an image too elongated for the piece count", async () => {
      const strip = png(9600, 200);
      const { imageId } = await (await postImage(strip, "image/png")).json();

      const response = await createRoom({
        source: "upload",
        id: imageId,
        pieceCount: 12,
      });

      expect(response.status).toBe(422);
    });
  });

  describe("GET /api/rooms/:id", () => {
    it("returns the room, with the image as a URL", async () => {
      const { roomId } = await (
        await createRoom({ source: "preset", id: PRESET_ID, pieceCount: 48 })
      ).json();

      const room = await (await fetch(`${base}/api/rooms/${roomId}`)).json();

      expect(room).toMatchObject({
        id: roomId,
        imageUrl: `/presets/${PRESET_ID}`,
        status: "in_progress",
      });
      expect(room.cols * room.rows).toBeGreaterThan(0);
    });

    it("404s an unknown room", async () => {
      const response = await fetch(`${base}/api/rooms/nosuchroom00`);

      expect(response.status).toBe(404);
    });
  });

  describe("POST /api/images and GET /uploads/:id", () => {
    it("stores an upload and serves it back with a sniffed content type", async () => {
      const upload = await postImage(JPEG, "image/jpeg");
      expect(upload.status).toBe(201);

      const { imageId, width, height } = await upload.json();
      expect(width).toBeGreaterThan(0);
      expect(height).toBeGreaterThan(0);

      const served = await fetch(`${base}/uploads/${imageId}`);
      expect(served.status).toBe(200);
      expect(served.headers.get("content-type")).toBe("image/jpeg");
      expect(served.headers.get("x-content-type-options")).toBe("nosniff");
      expect(Buffer.from(await served.arrayBuffer()).equals(JPEG)).toBe(true);
    });

    it("can create a room from an upload", async () => {
      const { imageId } = await (await postImage(JPEG, "image/jpeg")).json();

      const response = await createRoom({
        source: "upload",
        id: imageId,
        pieceCount: 24,
      });

      expect(response.status).toBe(201);
    });

    // Declared image/png, actually an SVG. The declaration only decides what gets
    // buffered; the bytes decide whether it is stored.
    it("rejects an SVG wearing a raster content type", async () => {
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" ' +
        'width="100" height="100"><script>alert(1)</script></svg>');

      expect((await postImage(svg, "image/png")).status).toBe(400);
    });

    it("rejects an empty body", async () => {
      expect((await postImage(Buffer.alloc(0), "image/png")).status).toBe(400);
    });

    it("404s an id that is not a nanoid", async () => {
      expect((await fetch(`${base}/uploads/nope.txt`)).status).toBe(404);
    });
  });
});

// Phase 2's done-condition (SPEC.md §8): created over HTTP, still there after a
// restart. A second connection to the same file is what a restart amounts to.
describe("persistence across a restart", () => {
  it("keeps the room, its groups and its pieces", async () => {
    const dir = tempDir();
    const dbPath = join(dir, "rooms.sqlite");

    const first = openDatabase(dbPath);
    migrate(first);
    const server = await startServer(first, dir);

    const { roomId } = await (
      await fetch(`${urlOf(server)}/api/rooms`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          source: "preset",
          id: PRESET_ID,
          pieceCount: 48,
        }),
      })
    ).json();

    server.close();
    first.close();

    const second = openDatabase(dbPath);
    migrate(second);
    const snapshot = createRepository(second).getRoomSnapshot(roomId);
    second.close();

    expect(snapshot?.room.id).toBe(roomId);
    expect(snapshot?.pieces).toHaveLength(
      snapshot!.room.cols * snapshot!.room.rows,
    );
    expect(snapshot?.groups).toHaveLength(snapshot!.pieces.length);
  });
});

// Only the IHDR chunk is read, so the rest of a PNG is unnecessary here.
function png(width: number, height: number): Buffer {
  const buffer = Buffer.alloc(33);
  buffer.write("\x89PNG\r\n\x1a\n", 0, "binary");
  buffer.writeUInt32BE(13, 8);
  buffer.write("IHDR", 12);
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  buffer[24] = 8;
  buffer[25] = 6;
  return buffer;
}
