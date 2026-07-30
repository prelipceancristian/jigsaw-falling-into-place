import { describe, expect, it } from "vitest";
import {
  chooseGrid,
  colOf,
  getCellAspectDistortion,
  getCellSize,
  getNeighbourIndices,
  getPieceCount,
  getPieceIndex,
  getPiecePosition,
  getSnapThreshold,
  MAX_CELL_ASPECT,
  MAX_PIECE_COUNT,
  MIN_PIECE_COUNT,
  originsCoincide,
  PIECE_COUNT_PRESETS,
  rowOf,
} from "./grid.js";

const IMAGES = [
  { name: "square", width: 1000, height: 1000 },
  { name: "landscape", width: 1920, height: 1080 },
  { name: "portrait", width: 1080, height: 1920 },
  { name: "panorama", width: 4000, height: 1000 },
];

describe("chooseGrid", () => {
  it("keeps cells near-square for every image shape and preset", () => {
    for (const image of IMAGES) {
      for (const target of PIECE_COUNT_PRESETS) {
        const grid = chooseGrid(image.width, image.height, target);
        const cell = getCellSize(image.width, image.height, grid);
        // 1.34 is the worst case the integer grid allows: a square image at a
        // target of 12 can only factor as 3×4, giving cells of exactly 4:3.
        expect(
          getCellAspectDistortion(cell),
          `${image.name} @ ${target}`,
        ).toBeLessThan(1.34);
      }
    }
  });

  it("stays close to the requested piece count", () => {
    for (const image of IMAGES) {
      for (const target of PIECE_COUNT_PRESETS) {
        const grid = chooseGrid(image.width, image.height, target);
        const count = getPieceCount(grid);
        expect(Math.abs(count - target) / target).toBeLessThanOrEqual(0.2);
      }
    }
  });

  // The count is a free range, not a menu — the presets are only UI defaults.
  it("resolves any count across the supported range", () => {
    for (const image of IMAGES) {
      for (let target = MIN_PIECE_COUNT; target <= MAX_PIECE_COUNT; target++) {
        const grid = chooseGrid(image.width, image.height, target);
        const count = getPieceCount(grid);
        expect(
          Math.abs(count - target) / target,
          `${image.name} @ ${target}`,
        ).toBeLessThanOrEqual(0.2);
      }
    }
  });

  it("keeps ordinary image shapes within the usable aspect limit", () => {
    for (const image of IMAGES) {
      for (let target = MIN_PIECE_COUNT; target <= MAX_PIECE_COUNT; target++) {
        const cell = getCellSize(
          image.width,
          image.height,
          chooseGrid(image.width, image.height, target),
        );
        expect(
          getCellAspectDistortion(cell),
          `${image.name} @ ${target}`,
        ).toBeLessThan(MAX_CELL_ASPECT);
      }
    }
  });

  // Where the aspect limit earns its keep. A single row of pieces absorbs most
  // panoramas, so this only bites once the image is wider than roughly twice
  // the piece count — here 24:1 at the 12-piece minimum.
  it("exceeds the aspect limit on a degenerate panorama", () => {
    const cell = getCellSize(9600, 400, chooseGrid(9600, 400, MIN_PIECE_COUNT));
    expect(getCellAspectDistortion(cell)).toBeGreaterThan(MAX_CELL_ASPECT);
  });

  it("transposes when the image is transposed", () => {
    const landscape = chooseGrid(1920, 1080, 48);
    const portrait = chooseGrid(1080, 1920, 48);
    expect(portrait).toEqual({ cols: landscape.rows, rows: landscape.cols });
  });
});

describe("index arithmetic", () => {
  it("round-trips idx through row and col", () => {
    const cols = 7;
    for (let idx = 0; idx < 35; idx++) {
      expect(getPieceIndex(rowOf(idx, cols), colOf(idx, cols), cols)).toBe(idx);
    }
  });
});

describe("getNeighbourIndices", () => {
  const grid = { cols: 3, rows: 3 };

  it("counts neighbours by position in the grid", () => {
    expect(getNeighbourIndices(0, grid)).toHaveLength(2);
    expect(getNeighbourIndices(1, grid)).toHaveLength(3);
    expect(getNeighbourIndices(4, grid)).toHaveLength(4);
    expect(getNeighbourIndices(8, grid)).toHaveLength(2);
  });

  // Piece 3 sits at the left edge; piece 2 is at the right edge of the row
  // above it, adjacent only if you forget the grid has a boundary.
  it("does not wrap around row boundaries", () => {
    const ascending = (a: number, b: number) => a - b;
    expect(getNeighbourIndices(3, grid).sort(ascending)).toEqual([0, 4, 6]);
    expect(getNeighbourIndices(5, grid).sort(ascending)).toEqual([2, 4, 8]);
  });
});

// SPEC.md §2.2, worked example: a 3×2 puzzle with 100×100 cells.
describe("the SPEC §2.2 worked example", () => {
  const grid = { cols: 3, rows: 2 };
  const cell = { cellW: 100, cellH: 100 };

  it("derives piece 4's position from its group origin", () => {
    expect(getPiecePosition({ x: 600, y: 200 }, 4, grid, cell)).toEqual({
      x: 700,
      y: 300,
    });
  });

  it("treats origins 18 apart as coincident under a threshold of 25", () => {
    expect(getSnapThreshold(cell)).toBe(25);
    expect(
      originsCoincide({ x: 600, y: 200 }, { x: 615, y: 190 }, cell),
    ).toBe(true);
  });

  it("rejects origins beyond the threshold", () => {
    expect(
      originsCoincide({ x: 600, y: 200 }, { x: 640, y: 200 }, cell),
    ).toBe(false);
  });

  it("merging is an origin assignment: pieces land exactly one cell apart", () => {
    const merged = { x: 615, y: 190 };
    const piece4 = getPiecePosition(merged, 4, grid, cell);
    const piece3 = getPiecePosition(merged, 3, grid, cell);
    expect(piece4.x - piece3.x).toBe(cell.cellW);
    expect(piece4.y).toBe(piece3.y);
  });
});
