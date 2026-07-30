import { describe, expect, it } from "vitest";
import { generateEdgeGrid, getPieceEdges, type PieceEdges } from "./edges.js";
import type { CellSize, Grid, Point } from "./grid.js";
import {
  getOutlineSegmentCount,
  getPieceOutline,
  TAB_DEPTH_RATIO,
  type OutlineSegment,
  type PieceOutline,
} from "./outline.js";

const CELL: CellSize = { cellW: 100, cellH: 100 };
const DEPTH = TAB_DEPTH_RATIO * 100;
const GRID: Grid = { cols: 3, rows: 3 };
const SIDES = ["top", "right", "bottom", "left"] as const;

type Side = (typeof SIDES)[number];

function endOf(segment: OutlineSegment): Point {
  return { x: segment.x, y: segment.y };
}

function controlPoints(segment: OutlineSegment): Point[] {
  return segment.kind === "line"
    ? [endOf(segment)]
    : [
        { x: segment.c1x, y: segment.c1y },
        { x: segment.c2x, y: segment.c2y },
        endOf(segment),
      ];
}

// Every point defining one edge, its start corner first. Reversing this list
// describes the identical curve traversed the other way.
function edgePolygon(
  outline: PieceOutline,
  edges: PieceEdges,
  side: Side,
): Point[] {
  const counts = SIDES.map((s) => getOutlineSegmentCount(edges[s]));
  const index = SIDES.indexOf(side);
  const from = counts.slice(0, index).reduce((a, b) => a + b, 0);
  const to = from + counts[index];

  let cursor = outline.start;
  for (let i = 0; i < from; i++) cursor = endOf(outline.segments[i]);

  const points: Point[] = [cursor];
  for (let i = from; i < to; i++) {
    points.push(...controlPoints(outline.segments[i]));
    cursor = endOf(outline.segments[i]);
  }
  return points;
}

function translate(points: Point[], dx: number, dy: number): Point[] {
  return points.map((point) => ({ x: point.x + dx, y: point.y + dy }));
}

function expectSamePath(actual: Point[], expected: Point[]): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((point, i) => {
    expect(point.x).toBeCloseTo(expected[i].x, 9);
    expect(point.y).toBeCloseTo(expected[i].y, 9);
  });
}

function midpointOf(start: Point, segment: OutlineSegment): Point {
  if (segment.kind === "line") throw new Error("expected a cubic");
  return {
    x: (start.x + 3 * segment.c1x + 3 * segment.c2x + segment.x) / 8,
    y: (start.y + 3 * segment.c1y + 3 * segment.c2y + segment.y) / 8,
  };
}

describe("getPieceOutline", () => {
  it("draws a flat edge as a single line and a shaped edge as three curves", () => {
    const flat = getPieceOutline(
      { top: 0, right: 0, bottom: 0, left: 0 },
      CELL,
    );
    expect(flat.segments).toHaveLength(4);
    expect(flat.segments.every((s) => s.kind === "line")).toBe(true);

    const shaped = getPieceOutline(
      { top: 1, right: -1, bottom: 1, left: -1 },
      CELL,
    );
    expect(shaped.segments).toHaveLength(12);
    expect(shaped.segments.every((s) => s.kind === "cubic")).toBe(true);
  });

  it("lands each edge on its corner and closes the path", () => {
    const edges = generateEdgeGrid(12345, GRID);
    for (let row = 0; row < GRID.rows; row++) {
      for (let col = 0; col < GRID.cols; col++) {
        const pieceSides = getPieceEdges(edges, row, col);
        const outline = getPieceOutline(pieceSides, CELL);
        const corners = SIDES.map(
          (side) => edgePolygon(outline, pieceSides, side).slice(-1)[0],
        );
        expect(corners).toEqual([
          { x: 100, y: 0 },
          { x: 100, y: 100 },
          { x: 0, y: 100 },
          { x: 0, y: 0 },
        ]);
        expect(endOf(outline.segments[outline.segments.length - 1])).toEqual(
          outline.start,
        );
      }
    }
  });

  it("peaks at exactly the tab depth, centred on the edge", () => {
    const pieceSides: PieceEdges = { top: 1, right: 0, bottom: 0, left: 0 };
    const outline = getPieceOutline(pieceSides, CELL);
    const bulb = outline.segments[1];
    const bulbStart = endOf(outline.segments[0]);

    expect(midpointOf(bulbStart, bulb).x).toBeCloseTo(CELL.cellW / 2, 9);
    expect(midpointOf(bulbStart, bulb).y).toBeCloseTo(-DEPTH, 9);
  });

  it("extends the drawing bounds only where a tab points outward", () => {
    const tabbed = getPieceOutline(
      { top: 1, right: -1, bottom: 0, left: 1 },
      CELL,
    );
    expect(tabbed.bounds).toEqual({
      minX: -DEPTH,
      minY: -DEPTH,
      maxX: 100,
      maxY: 100,
    });

    const opposite = getPieceOutline(
      { top: -1, right: 1, bottom: 1, left: 0 },
      CELL,
    );
    expect(opposite.bounds).toEqual({
      minX: 0,
      minY: 0,
      maxX: 100 + DEPTH,
      maxY: 100 + DEPTH,
    });
  });
});

// If these fail, pieces render with a visible seam or overlap even though the
// edge signs are correct — the geometry and the sign convention disagree.
describe("neighbouring outlines", () => {
  const edges = generateEdgeGrid(12345, GRID);

  it("share the horizontal edge between vertically adjacent pieces", () => {
    for (let row = 0; row + 1 < GRID.rows; row++) {
      for (let col = 0; col < GRID.cols; col++) {
        const upperSides = getPieceEdges(edges, row, col);
        const lowerSides = getPieceEdges(edges, row + 1, col);
        const upper = edgePolygon(
          getPieceOutline(upperSides, CELL),
          upperSides,
          "bottom",
        );
        const lower = translate(
          edgePolygon(getPieceOutline(lowerSides, CELL), lowerSides, "top"),
          0,
          CELL.cellH,
        );
        expectSamePath(upper, [...lower].reverse());
      }
    }
  });

  it("share the vertical edge between horizontally adjacent pieces", () => {
    for (let row = 0; row < GRID.rows; row++) {
      for (let col = 0; col + 1 < GRID.cols; col++) {
        const leftSides = getPieceEdges(edges, row, col);
        const rightSides = getPieceEdges(edges, row, col + 1);
        const left = edgePolygon(
          getPieceOutline(leftSides, CELL),
          leftSides,
          "right",
        );
        const right = translate(
          edgePolygon(getPieceOutline(rightSides, CELL), rightSides, "left"),
          CELL.cellW,
          0,
        );
        expectSamePath(left, [...right].reverse());
      }
    }
  });
});
