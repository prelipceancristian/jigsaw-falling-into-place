# Jigsaw Falling Into Place

Real-time, two-player jigsaw puzzle web app. Two friends open the same room link and solve a jigsaw together, seeing each other's piece moves and cursors live. Self-hosted — no cloud accounts required.

## Read `SPEC.md` first

[`SPEC.md`](SPEC.md) is the design of record: domain model, database schema, WebSocket protocol, HTTP API, and the phased build plan. Read it before implementing anything. Where the code and the spec disagree, one of them is a bug — decide which and fix it, don't silently diverge.

Two decisions from it are load-bearing enough to repeat here:

- **Groups, not absolute positions.** Pieces join into groups that drag as a unit. A group stores a single *solved-space origin*; each piece's position is derived as `origin + (col × cellW, row × cellH)`. Two groups connect iff they have grid-adjacent pieces *and* their origins nearly coincide. Nothing is ever pinned to an absolute board slot. See SPEC.md §2.2 for the worked example.
- **No `headbreaker.js`.** Evaluated and rejected (unmaintained, pins Konva `^6`, and owns piece state internally, which fights our server-authoritative model). Piece geometry is ours, in `shared/`, so client and server compute it identically.

## Architecture

npm workspaces monorepo, TypeScript throughout:

- `client/` — React + Vite. Renders the puzzle board, connects to the server over a single WebSocket at `/ws`.
- `server/` — Node + Express + `ws`. In dev it only handles `/ws` (Vite proxies to it); in production it also serves `client/dist` as static files, so the whole app is one process on one port.
- `shared/` — TypeScript types used by both sides (currently just the `WSMessage` protocol envelope in `shared/src/types.ts`). Add new cross-cutting types here rather than duplicating them.

Persistence is a single SQLite file (`server/src/db.ts`, path from `DB_PATH` env var, defaults to `./data/rooms.sqlite`). No ORM — use `better-sqlite3` directly.

There is no auth. Rooms are identified by an unguessable ID in the URL; anyone with the link can join. Keep it that way unless the user asks for accounts.

## Commands

Run everything from the repo root (npm workspaces):

- `npm run dev` — client (`:5173`) and server (`:8787`) together, with hot reload
- `npm test` — vitest in `shared`, `client`, and `server`
- `npm run build` — builds `shared` → `server` → `client` in that order (order matters: server and client import `@jigsaw/shared`)
- `npm start` — runs the built server, which also serves the built client (production mode, one port)
- `docker compose up --build` — same production setup, containerized, with `./data` mounted for the SQLite file

## Conventions

- TypeScript strict mode everywhere. No `any` without a comment explaining why.
- JSDoc header comments on non-trivial functions, carrying the summary plus whatever constrains the function — invariants the caller must respect, why an alternative was rejected, the relevant `SPEC.md` section. Skip them on trivial accessors and one-line derivations. Keep bodies clean: inline comments only for a genuine gotcha, on the line it applies to. See `shared/src/grid.ts` for the intended density.
- Prefer small pure functions for anything testable (see `server/src/protocol.ts`, `client/src/lib/status-text.ts`) — makes vitest coverage cheap and keeps I/O-touching code thin.
- WebSocket messages are a discriminated union (`WSMessage` in `shared/src/types.ts`). When adding a new message type, extend that union first, then handle it in `server/src/protocol.ts` and wherever the client dispatches on `message.type`.

## Current state

Phases 0 (spec) and 1 (shared geometry & protocol types) are done. The client/server pair is still the scaffold placeholder that proves the WebSocket round-trip, build pipeline, tests, and Docker setup work end to end.

`shared/src/` now holds the seeded PRNG, grid selection, edge derivation, piece outlines, and the full `WSMessage` union — all pure, all unit-tested. Nothing consumes the geometry yet.

Phase 2 is next: server domain, REST, and persistence. See SPEC.md §8 for the phase list.
