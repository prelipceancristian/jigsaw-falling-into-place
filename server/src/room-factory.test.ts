import {
  chooseGrid,
  getCellSize,
  getPiecePosition,
  mulberry32,
  type Grid,
} from "@jigsaw/shared";
import { describe, expect, it } from "vitest";
import {
  buildNewRoom,
  scatterOrigins,
  type NewRoomInput,
} from "./room-factory.js";

const INPUT: NewRoomInput = {
  roomId: "abc123def456",
  image: { source: "preset", id: "demo.jpg" },
  imageWidth: 1920,
  imageHeight: 1080,
  pieceCount: 48,
  seed: 12345,
  now: 1_700_000_000_000,
};

describe("buildNewRoom", () => {
  it("starts every piece alone in its own group", () => {
    const { room, groups, pieces } = buildNewRoom(INPUT);
    const count = room.cols * room.rows;

    expect(pieces).toHaveLength(count);
    expect(groups).toHaveLength(count);
    expect(new Set(pieces.map((piece) => piece.groupId)).size).toBe(count);
  });

  // The invariant the merge engine leans on: ids are never allocated again, because
  // merging only deletes groups.
  it("gives group i piece i", () => {
    const { groups, pieces } = buildNewRoom(INPUT);

    for (const piece of pieces) {
      expect(piece.groupId).toBe(piece.idx);
    }
    expect(groups.map((group) => group.id)).toEqual(
      pieces.map((piece) => piece.idx),
    );
  });

  it("stacks groups distinctly, so no two pieces tie for the top", () => {
    const { groups } = buildNewRoom(INPUT);

    expect(new Set(groups.map((group) => group.z)).size).toBe(groups.length);
  });

  it("resolves the grid from the piece count and the image", () => {
    const { room } = buildNewRoom(INPUT);
    const expected = chooseGrid(INPUT.imageWidth, INPUT.imageHeight, 48);

    expect({ cols: room.cols, rows: room.rows }).toEqual(expected);
  });

  it("records the image as a source/id pair, never a path", () => {
    const { room } = buildNewRoom(INPUT);

    expect(room.image).toEqual({ source: "preset", id: "demo.jpg" });
  });

  it("opens in progress, with both timestamps at the given instant", () => {
    const { room } = buildNewRoom(INPUT);

    expect(room.status).toBe("in_progress");
    expect(room.completedAt).toBeNull();
    expect(room.createdAt).toBe(INPUT.now);
    expect(room.updatedAt).toBe(INPUT.now);
  });

  it("is deterministic: same input, same room", () => {
    expect(buildNewRoom(INPUT)).toEqual(buildNewRoom(INPUT));
  });

  it("scatters differently for a different seed", () => {
    const other = buildNewRoom({ ...INPUT, seed: INPUT.seed + 1 });

    expect(other.groups).not.toEqual(buildNewRoom(INPUT).groups);
  });
});

describe("scatterOrigins", () => {
  const grid: Grid = { cols: 8, rows: 6 };
  const cell = getCellSize(1920, 1080, grid);

  it("returns one origin per piece", () => {
    expect(scatterOrigins(7, grid, cell)).toHaveLength(48);
  });

  // An origin is where the solved puzzle's corner would be, so it is routinely
  // nowhere near its own piece. The piece is what has to land in the box.
  it("places every piece inside the scatter box", () => {
    const origins = scatterOrigins(7, grid, cell);
    const boardW = grid.cols * cell.cellW;
    const boardH = grid.rows * cell.cellH;

    origins.forEach((origin, idx) => {
      const { x, y } = getPiecePosition(origin, idx, grid, cell);
      expect(x).toBeGreaterThanOrEqual(-0.6 * boardW);
      expect(x + cell.cellW).toBeLessThanOrEqual(1.6 * boardW);
      expect(y).toBeGreaterThanOrEqual(-0.6 * boardH);
      expect(y + cell.cellH).toBeLessThanOrEqual(1.6 * boardH);
    });
  });

  it("does not stack every piece in one spot", () => {
    const origins = scatterOrigins(7, grid, cell);
    const distinct = new Set(origins.map((origin) => `${origin.x},${origin.y}`));

    expect(distinct.size).toBe(origins.length);
  });

  // Scatter must not draw from the stream the edges come from, or a change to the
  // scatter would re-shape every piece of every existing room. Piece 0 sits at
  // (0, 0), so its origin *is* its drawn position — which makes the raw draw
  // visible, and comparable against what the shared stream would have produced.
  it("draws from a different stream than the edge generator", () => {
    const seed = 12345;
    const boardW = grid.cols * cell.cellW;
    const spanX = 2.2 * boardW - cell.cellW;
    const ifShared = -0.6 * boardW + mulberry32(seed)() * spanX;

    expect(scatterOrigins(seed, grid, cell)[0].x).not.toBeCloseTo(ifShared, 6);
  });
});
