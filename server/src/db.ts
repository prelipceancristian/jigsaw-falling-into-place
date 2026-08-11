import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export type DB = Database.Database;

export const IN_MEMORY_PATH = ":memory:";

/**
 * The SQLite file to open: `DB_PATH` when set, else `<repo>/data/rooms.sqlite`.
 *
 * The default is anchored to this module's location rather than `process.cwd()`,
 * because `npm run <script> -w server` runs with cwd set to `server/` and would
 * otherwise strand a second database at `server/data/`. Resolves identically from
 * `server/src` under tsx and `server/dist` after a build — both are two levels down.
 */
export function resolveDbPath(): string {
  const fromEnv = process.env.DB_PATH;
  if (fromEnv) return fromEnv;

  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  return join(repoRoot, "data", "rooms.sqlite");
}

/**
 * Opens a connection, creating the containing directory for a file-backed path.
 *
 * Callers pass their own path and own the returned handle; there is deliberately
 * no module-level singleton, so a test can take a private `:memory:` database per
 * case (SPEC.md §7). That injection is the only way to share an in-memory
 * database at all — it lives and dies with its connection and cannot be reached
 * by opening the "same" path a second time.
 *
 * `foreign_keys` is per-connection and off by default in SQLite, so it must be set
 * on every connection or §3.1's ON DELETE CASCADE silently does nothing.
 */
export function openDatabase(path: string): DB {
  if (path !== IN_MEMORY_PATH) {
    mkdirSync(dirname(path), { recursive: true });
  }

  const db = new Database(path);
  db.pragma("journal_mode = WAL"); // no-op on :memory:, which reports "memory"
  db.pragma("foreign_keys = ON");
  return db;
}

// SPEC.md §3.1. Absent by design: no piece x/y (derived from the group's origin),
// no locked flag (pieces join groups rather than pinning to slots), no row/col
// (derived from idx), no board dimensions (board coordinates are measured in cell
// widths, so the board is cols × (rows × cellH) — see §2.1), and no players table
// (presence is in-memory only). The image is stored as a (source, id) pair rather
// than a path, so a database written on the host stays valid in the container,
// where the data dir mounts elsewhere.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS rooms (
  id           TEXT PRIMARY KEY,
  image_source TEXT    NOT NULL,          -- 'preset' | 'upload'
  image_id     TEXT    NOT NULL,          -- id within that source, never a path
  image_width  INTEGER NOT NULL,
  image_height INTEGER NOT NULL,
  cols         INTEGER NOT NULL,
  rows         INTEGER NOT NULL,
  seed         INTEGER NOT NULL,
  status       TEXT    NOT NULL DEFAULT 'in_progress',
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  completed_at INTEGER
);

CREATE TABLE IF NOT EXISTS groups (
  id       INTEGER NOT NULL,
  room_id  TEXT    NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  origin_x REAL    NOT NULL,
  origin_y REAL    NOT NULL,
  z        INTEGER NOT NULL,
  PRIMARY KEY (room_id, id)
);

CREATE TABLE IF NOT EXISTS pieces (
  room_id  TEXT    NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  idx      INTEGER NOT NULL,
  group_id INTEGER NOT NULL,
  PRIMARY KEY (room_id, idx)
);

CREATE INDEX IF NOT EXISTS pieces_group ON pieces(room_id, group_id);
`;

/**
 * Applies the schema to a fresh or existing database. Idempotent, so it runs
 * unconditionally at startup and at the top of every test.
 *
 * There is no version table yet: every statement is CREATE ... IF NOT EXISTS, which
 * covers additive changes but not column alterations. A room's contents are a game
 * in progress, not records anyone would mourn, so that trade is deliberate — revisit
 * it only if a release has to preserve existing rooms across a schema change.
 */
export function migrate(db: DB): void {
  db.exec(SCHEMA);
}
