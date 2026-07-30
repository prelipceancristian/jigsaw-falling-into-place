import type { EdgeSign, PieceEdges } from "./edges.js";
import type { CellSize, Point } from "./grid.js";

export const TAB_DEPTH_RATIO = 0.2;

export type OutlineSegment =
  | { kind: "line"; x: number; y: number }
  | {
      kind: "cubic";
      c1x: number;
      c1y: number;
      c2x: number;
      c2y: number;
      x: number;
      y: number;
    };

export type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

export type PieceOutline = {
  start: Point;
  segments: OutlineSegment[];
  bounds: Bounds;
};

// One tab, in edge-local units: `along` runs 0 → 1 from the edge's start corner
// to its end corner, `perp` is 0 on the edge and 1 at the tab's tip. Symmetric
// about along = 0.5, and the middle segment peaks at exactly perp = 1, so the
// tab overshoots the cell by exactly the tab depth and no more.
const TAB_PROFILE: readonly (readonly [
  number,
  number,
  number,
  number,
  number,
  number,
])[] = [
  [0.2, 0.0, 0.28, 0.1, 0.35, 0.25],
  [0.1, 1.25, 0.9, 1.25, 0.65, 0.25],
  [0.72, 0.1, 0.8, 0.0, 1.0, 0.0],
];

// Maps edge-local (along, perp) to piece-local (x, y). Positive perp is always
// outward from the piece, so a tab on any side is a positive-perp bulge.
type EdgeMap = (along: number, perp: number) => Point;

/**
 * Traces one piece's closed outline clockwise from its top-left corner, as a
 * flat run of line and cubic segments in piece-local coordinates — top, right,
 * bottom, then left, each contributing 1 segment when flat and 3 when shaped.
 *
 * Returns plain segment data rather than a `Path2D` so the maths stays testable
 * under Node, where no such DOM type exists; the client rebuilds a `Path2D` from
 * these for clipping and hit-testing.
 *
 * `bounds` is the *drawing* extent, which exceeds the cell by the tab depth on
 * each side carrying an outward tab. Logical position is unaffected — only
 * redraw regions and z-ordering care.
 */
export function getPieceOutline(
  edges: PieceEdges,
  cell: CellSize,
): PieceOutline {
  const { cellW, cellH } = cell;
  const depth = TAB_DEPTH_RATIO * Math.min(cellW, cellH);

  const maps: readonly [EdgeSign, EdgeMap][] = [
    [edges.top, (a, p) => ({ x: a * cellW, y: -p * depth })],
    [edges.right, (a, p) => ({ x: cellW + p * depth, y: a * cellH })],
    [edges.bottom, (a, p) => ({ x: cellW - a * cellW, y: cellH + p * depth })],
    [edges.left, (a, p) => ({ x: -p * depth, y: cellH - a * cellH })],
  ];

  const segments: OutlineSegment[] = [];
  for (const [sign, map] of maps) {
    appendEdge(segments, sign, map);
  }

  return {
    start: { x: 0, y: 0 },
    segments,
    bounds: {
      minX: edges.left === 1 ? -depth : 0,
      minY: edges.top === 1 ? -depth : 0,
      maxX: edges.right === 1 ? cellW + depth : cellW,
      maxY: edges.bottom === 1 ? cellH + depth : cellH,
    },
  };
}

export function getOutlineSegmentCount(sign: EdgeSign): number {
  return sign === 0 ? 1 : TAB_PROFILE.length;
}

// Negating a zero offset yields -0, which is unequal to 0 under Object.is and
// leaks into every downstream comparison; flatten it at the single source.
function at(map: EdgeMap, along: number, perp: number): Point {
  const point = map(along, perp);
  return { x: point.x === 0 ? 0 : point.x, y: point.y === 0 ? 0 : point.y };
}

/**
 * Appends one edge to `segments`: a single line when flat, otherwise
 * `TAB_PROFILE` projected through `map`, with `sign` flipping the bulge between
 * a tab and a blank. The profile is traced identically in both cases, so an edge
 * and its complement are exact mirrors and neighbouring pieces leave no seam.
 */
function appendEdge(
  segments: OutlineSegment[],
  sign: EdgeSign,
  map: EdgeMap,
): void {
  if (sign === 0) {
    const end = at(map, 1, 0);
    segments.push({ kind: "line", x: end.x, y: end.y });
    return;
  }

  for (const [c1a, c1p, c2a, c2p, enda, endp] of TAB_PROFILE) {
    const c1 = at(map, c1a, sign * c1p);
    const c2 = at(map, c2a, sign * c2p);
    const end = at(map, enda, sign * endp);
    segments.push({
      kind: "cubic",
      c1x: c1.x,
      c1y: c1.y,
      c2x: c2.x,
      c2y: c2.y,
      x: end.x,
      y: end.y,
    });
  }
}
