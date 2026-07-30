import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Anchored to this file's location (not process.cwd()), since `npm run <script> -w server`
// runs with cwd set to server/, which would otherwise put the default DB in the wrong place.
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dbPath = process.env.DB_PATH ?? join(repoRoot, "data", "rooms.sqlite");
mkdirSync(dirname(dbPath), { recursive: true });

export const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
