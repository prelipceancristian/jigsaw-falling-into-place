// Presets for the create-room screen, not a protocol constraint: any count in
// [MIN_PIECE_COUNT, MAX_PIECE_COUNT] is valid. A preset is a target, and the
// resolved grid routinely differs — 96 on a 16:9 image resolves to 14×8 = 112.
export const PIECE_COUNT_PRESETS = [12, 24, 48, 96] as const;

export const MIN_PIECE_COUNT = 12;

// Provisional and unprofiled above ~100 pieces; see SPEC.md §5.
export const MAX_PIECE_COUNT = 500;

// Beyond this the tabs degenerate into ripples along the cells' long edges.
export const MAX_CELL_ASPECT = 1.6;

export type Grid = { cols: number; rows: number };

export type CellSize = { cellW: number; cellH: number };

export type Point = { x: number; y: number };

export const SNAP_THRESHOLD_RATIO = 0.25;

const COUNT_TOLERANCE = 0.2;

// Only breaks ties between grids that distort the cells equally — squareness is
// the goal, the count is the budget it spends.
const COUNT_TIEBREAK_WEIGHT = 0.1;

/**
 * Resolves a requested piece count into the grid that cuts the least distorted
 * cells, searching every `cols × rows` whose count falls within
 * `COUNT_TOLERANCE` of the request and scoring it on cell squareness.
 *
 * The returned count often differs from the request — 96 on a 16:9 image
 * resolves to 14×8 = 112 — because near-square pieces matter more than an exact
 * count. Callers that display the count should show this grid's, not the target.
 *
 * A 1×targetPieces grid always clears the tolerance, so a result always exists,
 * though on a pathological image it may exceed `MAX_CELL_ASPECT`; check with
 * `getCellAspectDistortion` before committing to it.
 */
export function chooseGrid(
  imageWidth: number,
  imageHeight: number,
  targetPieces: number,
): Grid {
  let best: Grid = { cols: 1, rows: Math.max(1, targetPieces) };
  let bestCost = Number.POSITIVE_INFINITY;

  const maxCols = Math.ceil(targetPieces * (1 + COUNT_TOLERANCE));

  for (let cols = 1; cols <= maxCols; cols++) {
    // Only rows that can land the count inside the tolerance are worth scoring;
    // floor/ceil widen the window by a piece so the exact check below decides.
    const minRows = Math.max(
      1,
      Math.floor((targetPieces * (1 - COUNT_TOLERANCE)) / cols),
    );
    const maxRows = Math.ceil((targetPieces * (1 + COUNT_TOLERANCE)) / cols);

    for (let rows = minRows; rows <= maxRows; rows++) {
      const deviation = Math.abs(cols * rows - targetPieces) / targetPieces;
      if (deviation > COUNT_TOLERANCE) continue;

      const cellAspect = imageWidth / cols / (imageHeight / rows);
      const cost =
        Math.abs(Math.log(cellAspect)) + COUNT_TIEBREAK_WEIGHT * deviation;
      if (cost < bestCost) {
        bestCost = cost;
        best = { cols, rows };
      }
    }
  }

  return best;
}

export function rowOf(idx: number, cols: number): number {
  return Math.floor(idx / cols);
}

export function colOf(idx: number, cols: number): number {
  return idx % cols;
}

export function getPieceIndex(row: number, col: number, cols: number): number {
  return row * cols + col;
}

export function getPieceCount(grid: Grid): number {
  return grid.cols * grid.rows;
}

/**
 * The indices of the pieces sharing an edge with `idx` — 2 at a corner, 3 along
 * a border, 4 inside. Bounded by the grid, so the piece at the start of a row is
 * never a neighbour of the one ending the row above it.
 *
 * Grid adjacency is the half of the connection test that `originsCoincide` does
 * not cover: two groups may sit at identical origins yet still not touch.
 */
export function getNeighbourIndices(idx: number, grid: Grid): number[] {
  const { cols, rows } = grid;
  const row = rowOf(idx, cols);
  const col = colOf(idx, cols);
  const neighbours: number[] = [];

  if (row > 0) neighbours.push(getPieceIndex(row - 1, col, cols));
  if (col > 0) neighbours.push(getPieceIndex(row, col - 1, cols));
  if (col < cols - 1) neighbours.push(getPieceIndex(row, col + 1, cols));
  if (row < rows - 1) neighbours.push(getPieceIndex(row + 1, col, cols));

  return neighbours;
}

/**
 * One cell's size in board units, which is the definition of the unit itself:
 * `cellW` is always 1, because a board coordinate *is* measured in cell widths
 * (SPEC.md §2.1). `cellH` carries the cell's true aspect, so a grid that cuts
 * non-square cells still maps the image onto the puzzle without stretching it.
 *
 * Anchoring the scale to the grid rather than to the image's pixels is what keeps
 * coordinates independent of an upload's resolution, and is why a room persists no
 * board dimensions — the board is `cols × (rows × cellH)`, derived from what the
 * row already stores.
 */
export function getCellSize(
  imageWidth: number,
  imageHeight: number,
  grid: Grid,
): CellSize {
  return {
    cellW: 1,
    cellH: (imageHeight * grid.cols) / (imageWidth * grid.rows),
  };
}

/**
 * Where a piece sits on the board, derived from its group's solved-space origin
 * and its own place in the grid (SPEC.md §2.2).
 *
 * This is the only place a piece position is ever computed. Pieces store no
 * coordinates — they inherit them from their group — which is what makes drift
 * within a group structurally impossible rather than merely unlikely.
 */
export function getPiecePosition(
  origin: Point,
  idx: number,
  grid: Grid,
  cell: CellSize,
): Point {
  return {
    x: origin.x + colOf(idx, grid.cols) * cell.cellW,
    y: origin.y + rowOf(idx, grid.cols) * cell.cellH,
  };
}

/**
 * How far from square a cell is, as a factor >= 1, independent of whether the
 * width or the height is the long side. Compare against `MAX_CELL_ASPECT`:
 * beyond it, tab depth (which scales with the short side) is too shallow
 * relative to the long edges for the pieces to read as interlocking.
 */
export function getCellAspectDistortion(cell: CellSize): number {
  const aspect = cell.cellW / cell.cellH;
  return Math.max(aspect, 1 / aspect);
}

/**
 * How near two group origins must be before they count as the same position.
 * Scaled to the cell so the drop feels equally forgiving at every piece count.
 */
export function getSnapThreshold(cell: CellSize): number {
  return SNAP_THRESHOLD_RATIO * Math.min(cell.cellW, cell.cellH);
}

/**
 * Whether two groups are aligned closely enough to join, which for groups means
 * simply that their solved-space origins nearly coincide — no per-piece geometry
 * is involved, however many pieces either group holds.
 *
 * Half of the connection test. The other half — that the groups own grid-adjacent
 * pieces, per `getNeighbourIndices` — belongs to the server's merge engine, and
 * without it two correctly aligned but non-touching chunks would wrongly join.
 */
export function originsCoincide(a: Point, b: Point, cell: CellSize): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= getSnapThreshold(cell);
}
