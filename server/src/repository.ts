import type { GroupState, PieceState, Room, RoomStatus } from "@jigsaw/shared";
import type { DB } from "./db.js";
import { getImageUrl, isImageSourceKind } from "./image-source.js";
import type { NewRoom } from "./room-factory.js";

export type RoomSnapshot = {
  room: Room;
  groups: GroupState[];
  pieces: PieceState[];
};

export type Repository = {
  insertRoom(room: NewRoom): void;
  getRoom(roomId: string): Room | null;
  getRoomSnapshot(roomId: string): RoomSnapshot | null;
};

// The `rooms` columns, in the order every statement below uses them.
type RoomRow = {
  id: string;
  image_source: string;
  image_id: string;
  image_width: number;
  image_height: number;
  cols: number;
  rows: number;
  seed: number;
  status: string;
  created_at: number;
  updated_at: number;
  completed_at: number | null;
};

type GroupRow = { id: number; origin_x: number; origin_y: number; z: number };

type PieceRow = { idx: number; group_id: number };

/**
 * The room's stored shape as the client sees it: `(image_source, image_id)`
 * collapses into one `imageUrl`, which is the only conversion between the two.
 *
 * A row is trusted here — it was written by `insertRoom` from an already-validated
 * `ImageSource`, so the source falls back rather than being re-validated. That
 * fallback exists only so a hand-edited database yields a broken image instead of
 * a crashed read.
 */
function toRoom(row: RoomRow): Room {
  const source = isImageSourceKind(row.image_source)
    ? row.image_source
    : "preset";

  return {
    id: row.id,
    imageUrl: getImageUrl({ source, id: row.image_id }),
    imageWidth: row.image_width,
    imageHeight: row.image_height,
    cols: row.cols,
    rows: row.rows,
    seed: row.seed,
    status: row.status as RoomStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

/**
 * Room reads and writes over a caller-supplied connection, with every statement
 * prepared once and reused — better-sqlite3's whole reason for existing, and the
 * reason this is a factory rather than a set of free functions.
 *
 * Takes the handle instead of opening one, so tests get a private `:memory:`
 * database (SPEC.md §7) and production gets the file, from identical code.
 *
 * Phase 2 needs only creation and read-back. The settled-event writes of SPEC.md
 * §3.2 — drop, merge, complete — belong to the realtime phase and are deliberately
 * absent rather than stubbed.
 */
export function createRepository(db: DB): Repository {
  const insertRoomRow = db.prepare(`
    INSERT INTO rooms (id, image_source, image_id, image_width, image_height,
                       cols, rows, seed, status, created_at, updated_at, completed_at)
    VALUES (@id, @image_source, @image_id, @image_width, @image_height,
            @cols, @rows, @seed, @status, @created_at, @updated_at, @completed_at)
  `);

  const insertGroupRow = db.prepare(`
    INSERT INTO groups (id, room_id, origin_x, origin_y, z)
    VALUES (@id, @room_id, @origin_x, @origin_y, @z)
  `);

  const insertPieceRow = db.prepare(`
    INSERT INTO pieces (room_id, idx, group_id)
    VALUES (@room_id, @idx, @group_id)
  `);

  const selectRoom = db.prepare("SELECT * FROM rooms WHERE id = ?");

  const selectGroups = db.prepare(
    "SELECT id, origin_x, origin_y, z FROM groups WHERE room_id = ? ORDER BY id",
  );

  const selectPieces = db.prepare(
    "SELECT idx, group_id FROM pieces WHERE room_id = ? ORDER BY idx",
  );

  // One transaction for the room and all of its pieces: a room whose grid says 48
  // but which holds 30 pieces would be silently unplayable, so partial writes must
  // not be representable. better-sqlite3 runs this synchronously, no await needed.
  const insertRoom = db.transaction((newRoom: NewRoom) => {
    const { room, groups, pieces } = newRoom;

    insertRoomRow.run({
      id: room.id,
      image_source: room.image.source,
      image_id: room.image.id,
      image_width: room.imageWidth,
      image_height: room.imageHeight,
      cols: room.cols,
      rows: room.rows,
      seed: room.seed,
      status: room.status,
      created_at: room.createdAt,
      updated_at: room.updatedAt,
      completed_at: room.completedAt,
    });

    for (const group of groups) {
      insertGroupRow.run({
        id: group.id,
        room_id: room.id,
        origin_x: group.originX,
        origin_y: group.originY,
        z: group.z,
      });
    }

    for (const piece of pieces) {
      insertPieceRow.run({
        room_id: room.id,
        idx: piece.idx,
        group_id: piece.groupId,
      });
    }
  });

  function getRoom(roomId: string): Room | null {
    const row = selectRoom.get(roomId) as RoomRow | undefined;
    return row === undefined ? null : toRoom(row);
  }

  return {
    insertRoom,

    getRoom,

    getRoomSnapshot(roomId: string): RoomSnapshot | null {
      const room = getRoom(roomId);
      if (room === null) return null;

      const groups = (selectGroups.all(roomId) as GroupRow[]).map((row) => ({
        id: row.id,
        originX: row.origin_x,
        originY: row.origin_y,
        z: row.z,
      }));

      const pieces = (selectPieces.all(roomId) as PieceRow[]).map((row) => ({
        idx: row.idx,
        groupId: row.group_id,
      }));

      return { room, groups, pieces };
    },
  };
}
