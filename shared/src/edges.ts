import type { Grid } from "./grid.js";
import { mulberry32 } from "./prng.js";

export type EdgeSign = -1 | 0 | 1;

// h is indexed [rows + 1][cols], v is [rows][cols + 1] — one entry per shared
// edge, which is what makes neighbouring pieces structurally complementary.
export type EdgeGrid = { h: EdgeSign[][]; v: EdgeSign[][] };

export type PieceEdges = {
  top: EdgeSign;
  right: EdgeSign;
  bottom: EdgeSign;
  left: EdgeSign;
};

/**
 * Derives the whole puzzle's edge shapes from its seed: one tab-or-blank value
 * per *shared* edge, with the outer border forced flat.
 *
 * Storing edges per boundary rather than per piece is what makes neighbours fit
 * — `getPieceEdges` reads each value from both sides and inverts one of them, so
 * complementarity is structural and cannot be violated by a bad seed.
 *
 * Deterministic for a given seed and grid, so client and server can each call it
 * instead of sending shapes over the wire.
 */
export function generateEdgeGrid(seed: number, grid: Grid): EdgeGrid {
  const random = mulberry32(seed);
  const { rows, cols } = grid;

  const h: EdgeSign[][] = [];
  for (let row = 0; row <= rows; row++) {
    const line: EdgeSign[] = [];
    for (let col = 0; col < cols; col++) {
      const isBorder = row === 0 || row === rows;
      line.push(isBorder ? 0 : random() < 0.5 ? -1 : 1);
    }
    h.push(line);
  }

  const v: EdgeSign[][] = [];
  for (let row = 0; row < rows; row++) {
    const line: EdgeSign[] = [];
    for (let col = 0; col <= cols; col++) {
      const isBorder = col === 0 || col === cols;
      line.push(isBorder ? 0 : random() < 0.5 ? -1 : 1);
    }
    v.push(line);
  }

  return { h, v };
}

/**
 * The four edge signs of one piece: `1` for a tab, `-1` for a blank, `0` flat.
 *
 * Top and left are inverted because a shared boundary is stored once and read
 * from both sides — piece (r, c)'s bottom and piece (r+1, c)'s top are the same
 * stored value, so exactly one of them must flip for the two to interlock.
 */
export function getPieceEdges(
  edges: EdgeGrid,
  row: number,
  col: number,
): PieceEdges {
  return {
    top: invert(edges.h[row][col]),
    right: edges.v[row][col + 1],
    bottom: edges.h[row + 1][col],
    left: invert(edges.v[row][col]),
  };
}

function invert(sign: EdgeSign): EdgeSign {
  return sign === 1 ? -1 : sign === -1 ? 1 : 0;
}
