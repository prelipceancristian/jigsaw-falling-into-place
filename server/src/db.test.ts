import { afterEach, describe, expect, it } from "vitest";
import {
  IN_MEMORY_PATH,
  migrate,
  openDatabase,
  resolveDbPath,
  type DB,
} from "./db.js";

function freshDb(): DB {
  const db = openDatabase(IN_MEMORY_PATH);
  migrate(db);
  return db;
}

function insertRoom(db: DB, id: string): void {
  db.prepare(
    `INSERT INTO rooms (id, image_source, image_id, image_width, image_height,
                        board_width, board_height, cols, rows, seed,
                        created_at, updated_at)
     VALUES (?, 'preset', 'demo.jpg', 1600, 900, 1600, 900, 4, 3, 42, 0, 0)`,
  ).run(id);
}

describe("migrate", () => {
  it("creates the tables and index from SPEC.md §3.1", () => {
    const db = freshDb();

    const names = db
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'index')")
      .all()
      .map((row) => (row as { name: string }).name);

    expect(names).toEqual(
      expect.arrayContaining(["rooms", "groups", "pieces", "pieces_group"]),
    );
  });

  it("is idempotent, so startup can run it unconditionally", () => {
    const db = freshDb();
    insertRoom(db, "keep-me");

    expect(() => migrate(db)).not.toThrow();
    expect(db.prepare("SELECT COUNT(*) c FROM rooms").get()).toEqual({ c: 1 });
  });

  it("defaults a new room to in_progress with no completion stamp", () => {
    const db = freshDb();
    insertRoom(db, "r1");

    expect(db.prepare("SELECT status, completed_at FROM rooms").get()).toEqual({
      status: "in_progress",
      completed_at: null,
    });
  });
});

describe("openDatabase", () => {
  it("enables foreign keys, without which ON DELETE CASCADE is inert", () => {
    const db = freshDb();

    expect(db.pragma("foreign_keys", { simple: true })).toBe(1);
  });

  it("cascades a room deletion to its groups and pieces", () => {
    const db = freshDb();
    insertRoom(db, "doomed");
    insertRoom(db, "survivor");
    db.prepare(
      "INSERT INTO groups (id, room_id, origin_x, origin_y, z) VALUES (0, ?, 10, 20, 0)",
    ).run("doomed");
    db.prepare(
      "INSERT INTO pieces (room_id, idx, group_id) VALUES (?, 0, 0)",
    ).run("doomed");

    db.prepare("DELETE FROM rooms WHERE id = 'doomed'").run();

    expect(db.prepare("SELECT COUNT(*) c FROM groups").get()).toEqual({ c: 0 });
    expect(db.prepare("SELECT COUNT(*) c FROM pieces").get()).toEqual({ c: 0 });
    expect(db.prepare("SELECT COUNT(*) c FROM rooms").get()).toEqual({ c: 1 });
  });

  it("rejects a group whose room does not exist", () => {
    const db = freshDb();

    expect(() =>
      db
        .prepare(
          "INSERT INTO groups (id, room_id, origin_x, origin_y, z) VALUES (0, 'ghost', 0, 0, 0)",
        )
        .run(),
    ).toThrow(/FOREIGN KEY/i);
  });

  it("gives each connection an isolated in-memory database", () => {
    const a = freshDb();
    const b = freshDb();
    insertRoom(a, "only-in-a");

    expect(b.prepare("SELECT COUNT(*) c FROM rooms").get()).toEqual({ c: 0 });
  });
});

describe("resolveDbPath", () => {
  const originalEnv = process.env.DB_PATH;
  const originalCwd = process.cwd();

  afterEach(() => {
    if (originalEnv === undefined) delete process.env.DB_PATH;
    else process.env.DB_PATH = originalEnv;
    process.chdir(originalCwd);
  });

  it("prefers DB_PATH when set", () => {
    process.env.DB_PATH = "/tmp/custom.sqlite";

    expect(resolveDbPath()).toBe("/tmp/custom.sqlite");
  });

  it("falls back to the repo's data dir, independent of cwd", () => {
    delete process.env.DB_PATH;

    const fromServerDir = resolveDbPath();
    process.chdir("/");

    expect(resolveDbPath()).toBe(fromServerDir);
    expect(resolveDbPath()).toMatch(/[/\\]data[/\\]rooms\.sqlite$/);
  });
});
