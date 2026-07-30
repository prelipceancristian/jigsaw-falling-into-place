import { describe, expect, it } from "vitest";
import { generateEdgeGrid, getPieceEdges } from "./edges.js";
import type { Grid } from "./grid.js";

const GRIDS: Grid[] = [
  { cols: 2, rows: 2 },
  { cols: 3, rows: 5 },
  { cols: 8, rows: 6 },
];
const SEEDS = [1, 12345, 987654321];

function eachCase(fn: (seed: number, grid: Grid) => void): void {
  for (const seed of SEEDS) {
    for (const grid of GRIDS) {
      fn(seed, grid);
    }
  }
}

describe("generateEdgeGrid", () => {
  it("sizes the arrays one entry per shared edge", () => {
    eachCase((seed, grid) => {
      const { h, v } = generateEdgeGrid(seed, grid);
      expect(h).toHaveLength(grid.rows + 1);
      expect(h.every((line) => line.length === grid.cols)).toBe(true);
      expect(v).toHaveLength(grid.rows);
      expect(v.every((line) => line.length === grid.cols + 1)).toBe(true);
    });
  });

  it("is deterministic for a given seed and grid", () => {
    eachCase((seed, grid) => {
      expect(generateEdgeGrid(seed, grid)).toEqual(
        generateEdgeGrid(seed, grid),
      );
    });
  });

  it("gives every interior edge a tab or a blank", () => {
    eachCase((seed, grid) => {
      const { h, v } = generateEdgeGrid(seed, grid);
      for (let row = 1; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
          expect(Math.abs(h[row][col])).toBe(1);
        }
      }
      for (let row = 0; row < grid.rows; row++) {
        for (let col = 1; col < grid.cols; col++) {
          expect(Math.abs(v[row][col])).toBe(1);
        }
      }
    });
  });
});

describe("getPieceEdges", () => {
  it("leaves the outer border flat", () => {
    eachCase((seed, grid) => {
      const edges = generateEdgeGrid(seed, grid);
      for (let col = 0; col < grid.cols; col++) {
        expect(getPieceEdges(edges, 0, col).top).toBe(0);
        expect(getPieceEdges(edges, grid.rows - 1, col).bottom).toBe(0);
      }
      for (let row = 0; row < grid.rows; row++) {
        expect(getPieceEdges(edges, row, 0).left).toBe(0);
        expect(getPieceEdges(edges, row, grid.cols - 1).right).toBe(0);
      }
    });
  });

  // The core invariant: neighbours interlock because their shared edge is one
  // value read from two sides, not two values that happen to agree.
  it("gives grid neighbours complementary edges", () => {
    eachCase((seed, grid) => {
      const edges = generateEdgeGrid(seed, grid);
      for (let row = 0; row < grid.rows; row++) {
        for (let col = 0; col < grid.cols; col++) {
          const piece = getPieceEdges(edges, row, col);
          if (row + 1 < grid.rows) {
            expect(piece.bottom).toBe(-getPieceEdges(edges, row + 1, col).top);
          }
          if (col + 1 < grid.cols) {
            expect(piece.right).toBe(-getPieceEdges(edges, row, col + 1).left);
          }
        }
      }
    });
  });
});
