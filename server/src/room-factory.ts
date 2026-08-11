import {
  chooseGrid,
  colOf,
  getCellSize,
  getPieceCount,
  mulberry32,
  rowOf,
  type CellSize,
  type Grid,
  type GroupState,
  type PieceState,
  type Point,
  type RoomStatus,
} from "@jigsaw/shared";
import type { ImageSource } from "./image-source.js";

export type NewRoomInput = {
  roomId: string;
  image: ImageSource;
  imageWidth: number;
  imageHeight: number;
  pieceCount: number;
  // Both supplied by the caller rather than drawn here, which is what keeps this
  // module pure: same input, same room, so a test can assert on exact numbers.
  seed: number;
  now: number;
};

// A room as it is stored. Differs from the wire `Room` in one field: it keeps the
// (source, id) pair, which only becomes a URL at the repository's read boundary.
export type RoomRecord = {
  id: string;
  image: ImageSource;
  imageWidth: number;
  imageHeight: number;
  cols: number;
  rows: number;
  seed: number;
  status: RoomStatus;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
};

export type NewRoom = {
  room: RoomRecord;
  groups: GroupState[];
  pieces: PieceState[];
};

// Mixed into the seed so scatter draws from a different stream than the edge
// generator. Sharing one stream would couple the two: changing how pieces are
// scattered would silently re-shape every piece of every existing room, which is
// exactly what prng.test.ts's golden vector exists to prevent.
const SCATTER_STREAM = 0x5ca77e2;

// The scatter box, as a multiple of the solved board. 2.2 leaves a border of
// roughly half a board on each side — loose enough that a fresh room reads as a
// heap rather than a grid, tight enough to stay on one screen at a sane zoom.
const SCATTER_SPREAD = 2.2;

/**
 * Where each piece's group starts out, one origin per piece, in board units.
 *
 * Positions are drawn for the piece's *top-left corner* and then converted to an
 * origin by subtracting the piece's offset in the grid (SPEC.md §2.2). That
 * inversion is why so many origins land outside the board — an origin is where the
 * solved puzzle's corner would be, not where the piece is, and for a piece from the
 * middle of the image the two are cells apart.
 *
 * Deterministic for a seed, so the same room always scatters the same way.
 */
export function scatterOrigins(
  seed: number,
  grid: Grid,
  cell: CellSize,
): Point[] {
  const random = mulberry32(seed ^ SCATTER_STREAM);

  const boardW = grid.cols * cell.cellW;
  const boardH = grid.rows * cell.cellH;
  const margin = (SCATTER_SPREAD - 1) / 2;

  // Span, not box width: a piece is placed by its corner, so the last cell of room
  // has to be left free or pieces would hang over the far edge of the box.
  const spanX = SCATTER_SPREAD * boardW - cell.cellW;
  const spanY = SCATTER_SPREAD * boardH - cell.cellH;

  const origins: Point[] = [];
  for (let idx = 0; idx < getPieceCount(grid); idx++) {
    const x = -margin * boardW + random() * spanX;
    const y = -margin * boardH + random() * spanY;

    origins.push({
      x: x - colOf(idx, grid.cols) * cell.cellW,
      y: y - rowOf(idx, grid.cols) * cell.cellH,
    });
  }

  return origins;
}

/**
 * Turns a validated create-room request into everything a new room consists of:
 * its row, one group per piece, and one piece per group.
 *
 * Group ids are piece indices, and `z` starts equal to the index. Nothing ever
 * allocates a group id again: merging only deletes groups (SPEC.md §4), so the ids
 * created here are the complete set a room will ever have.
 *
 * `pieceCount` is a target, not a promise — `chooseGrid` returns the grid with the
 * squarest cells within 20% of it, so callers that display a count must read it off
 * the returned grid. Whether those cells are too distorted to use is not decided
 * here; that check belongs to the caller, alongside the image it needs.
 */
export function buildNewRoom(input: NewRoomInput): NewRoom {
  const { imageWidth, imageHeight, seed, now } = input;

  const grid = chooseGrid(imageWidth, imageHeight, input.pieceCount);
  const cell = getCellSize(imageWidth, imageHeight, grid);
  const origins = scatterOrigins(seed, grid, cell);

  const groups: GroupState[] = origins.map((origin, idx) => ({
    id: idx,
    originX: origin.x,
    originY: origin.y,
    z: idx,
  }));

  const pieces: PieceState[] = origins.map((_, idx) => ({
    idx,
    groupId: idx,
  }));

  return {
    room: {
      id: input.roomId,
      image: input.image,
      imageWidth,
      imageHeight,
      cols: grid.cols,
      rows: grid.rows,
      seed,
      status: "in_progress",
      createdAt: now,
      updatedAt: now,
      completedAt: null,
    },
    groups,
    pieces,
  };
}
