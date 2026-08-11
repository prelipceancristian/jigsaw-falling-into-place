import { describe, expect, it } from "vitest";
import { IN_MEMORY_PATH, migrate, openDatabase, type DB } from "./db.js";
import { createRepository, type Repository } from "./repository.js";
import { buildNewRoom, type NewRoomInput } from "./room-factory.js";

function freshRepository(): { db: DB; repository: Repository } {
  const db = openDatabase(IN_MEMORY_PATH);
  migrate(db);
  return { db, repository: createRepository(db) };
}

const INPUT: NewRoomInput = {
  roomId: "abc123def456",
  image: { source: "preset", id: "demo.jpg" },
  imageWidth: 1920,
  imageHeight: 1080,
  pieceCount: 24,
  seed: 999,
  now: 1_700_000_000_000,
};

describe("createRepository", () => {
  it("round-trips a room's metadata", () => {
    const { repository } = freshRepository();
    const { room } = buildNewRoom(INPUT);

    repository.insertRoom(buildNewRoom(INPUT));
    const read = repository.getRoom(INPUT.roomId);

    expect(read).toMatchObject({
      id: INPUT.roomId,
      imageWidth: 1920,
      imageHeight: 1080,
      cols: room.cols,
      rows: room.rows,
      seed: 999,
      status: "in_progress",
      completedAt: null,
    });
  });

  // The (source, id) pair becomes a URL here and nowhere else.
  it("derives imageUrl from the stored source and id", () => {
    const { repository } = freshRepository();

    repository.insertRoom(buildNewRoom(INPUT));
    expect(repository.getRoom(INPUT.roomId)?.imageUrl).toBe("/presets/demo.jpg");

    repository.insertRoom(
      buildNewRoom({
        ...INPUT,
        roomId: "uploaded0001",
        image: { source: "upload", id: "V1StGXR8Z5j" },
      }),
    );
    expect(repository.getRoom("uploaded0001")?.imageUrl).toBe(
      "/uploads/V1StGXR8Z5j",
    );
  });

  it("round-trips every group and piece", () => {
    const { repository } = freshRepository();
    const built = buildNewRoom(INPUT);

    repository.insertRoom(built);
    const snapshot = repository.getRoomSnapshot(INPUT.roomId);

    expect(snapshot?.groups).toEqual(built.groups);
    expect(snapshot?.pieces).toEqual(built.pieces);
  });

  it("preserves origins exactly, not rounded to integers", () => {
    const { repository } = freshRepository();
    const built = buildNewRoom(INPUT);

    repository.insertRoom(built);
    const snapshot = repository.getRoomSnapshot(INPUT.roomId);

    expect(snapshot?.groups[0].originX).toBe(built.groups[0].originX);
    expect(Number.isInteger(built.groups[0].originX)).toBe(false);
  });

  it("returns null for a room that does not exist", () => {
    const { repository } = freshRepository();

    expect(repository.getRoom("missing00000")).toBeNull();
    expect(repository.getRoomSnapshot("missing00000")).toBeNull();
  });

  // A room whose grid says 24 but which holds 8 pieces would be quietly unplayable,
  // so a failed insert has to leave nothing behind.
  it("writes a room and its pieces atomically", () => {
    const { db, repository } = freshRepository();
    const built = buildNewRoom(INPUT);
    built.pieces[3].idx = built.pieces[2].idx; // duplicate primary key

    expect(() => repository.insertRoom(built)).toThrow();
    expect(db.prepare("SELECT COUNT(*) c FROM rooms").get()).toEqual({ c: 0 });
    expect(db.prepare("SELECT COUNT(*) c FROM groups").get()).toEqual({ c: 0 });
  });

  it("keeps rooms separate", () => {
    const { repository } = freshRepository();

    repository.insertRoom(buildNewRoom(INPUT));
    repository.insertRoom(
      buildNewRoom({ ...INPUT, roomId: "second000001", pieceCount: 12 }),
    );

    const first = repository.getRoomSnapshot(INPUT.roomId);
    const second = repository.getRoomSnapshot("second000001");

    expect(first?.pieces.length).not.toBe(second?.pieces.length);
  });
});
