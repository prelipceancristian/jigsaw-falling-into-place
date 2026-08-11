# Jigsaw Falling Into Place — Specification

The design of record. Implementation should follow this document; where the code and this document disagree, one of them is a bug.

## 1. Product definition

Two (or a few) people open the same room link and solve a jigsaw puzzle together in real time. Each sees the other's cursor, sees pieces move as they're dragged, and pieces **connect to each other into groups that then move as one** — like a real jigsaw on a real table.

Progress survives disconnects — the link can be reopened days later.

| Decision | Choice |
|---|---|
| Images | Bundled preset gallery **+** user upload |
| Mechanics | Free canvas; pieces connect into groups; groups drag as a whole |
| Rotation | None in v1 |
| Grab conflict | First grab wins; the whole group is held until drop |
| Presence | Live cursors + player name & color |
| Room lifetime | Persist until completed or manually deleted |
| Player count | 2 typical, N allowed (no hard cap) |
| Piece geometry | Own implementation on Canvas 2D |
| Trust model | Server-authoritative — server owns positions and decides connections |

### The mechanic, precisely

There is **no fixed grid location** a piece must be dropped onto, and nothing gets pinned to an absolute board position. The workspace is a free canvas. You assemble the puzzle wherever you like, and a half-assembled chunk can be picked up and moved around as a unit. A piece is never "locked in place" — it is *joined to its neighbours*.

### Why not headbreaker.js

The obvious off-the-shelf option was evaluated and rejected. It was last published July 2023, and its rendering backend pins Konva `^6` while Konva is now `10.3.x`. More decisive than staleness: it owns piece state and rendering internally, which conflicts with a server-authoritative model where the server must be able to dictate any piece's position at any time. The one thing it saves us — edge geometry — is ~200 lines of well-understood bezier math that we want to own anyway, because it must run identically on client and server.

### Out of scope for v1

Piece rotation; accounts/auth; matchmaking or a public room browser; mobile-first redesign (touch is best-effort); undo.

## 2. Core domain model

### 2.1 Coordinate systems

- **Board coordinates** — the shared logical workspace. Freely extends in all directions; there is no privileged origin. Every persisted and transmitted x/y is in board coordinates.
- **Screen coordinates** — canvas pixels after the client's pan/zoom transform and device-pixel-ratio scaling.

Two players on a laptop and an ultrawide must agree on positions; only board coordinates cross the wire. The client converts at the rendering boundary and nowhere else.

**The board's unit is one cell width.** `cellW` is `1` by definition; `cellH` is the cell's true aspect, `(imageHeight × cols) / (imageWidth × rows)`, so a grid that cuts non-square cells still maps the image onto the puzzle without stretching it. The solved puzzle is therefore `cols × (rows × cellH)` units.

Origins and the snap threshold cross the wire as bare numbers, so the only hard requirement is that both sides agree on *a* unit — the choice between candidates is otherwise free. The cell is chosen over the image pixel because it makes coordinates independent of an image's resolution: the same photo at 800px and at 6000px produces identical board coordinates, and there is no second scale to keep in sync. It is also why a room persists no board dimensions (§3.1) — they are derivable from `cols`, `rows`, and the image's dimensions, and a stored copy could only drift from them.

### 2.2 Groups — the central abstraction

A group is a set of pieces that have been joined together. Every piece belongs to exactly one group; a freshly scattered piece is a group of one. Groups are what players actually drag.

> **A group stores one position: its *solved-space origin* — where the puzzle's top-left corner would be if this group's pieces were part of a fully assembled puzzle at that spot.**

Because pieces inside a group are by definition already in correct relative arrangement, every piece's position is derived:

```
pieceX = group.originX + col × cellW
pieceY = group.originY + row × cellH
```

Three consequences, which are what keep the implementation small:

1. **Two groups are correctly aligned with each other if and only if their origins coincide.** The "does this connect?" test is proximity of two numbers, not per-piece geometry.
2. **Merging is trivial** — set the moving group's origin equal to the target's, then reassign its pieces. No per-piece repositioning.
3. **A piece's position is never stored**, so it cannot drift out of sync with its group.

#### Worked example

A 3×2 puzzle of square cells, so `cellW = cellH = 1` (§2.1). Piece 4 is `row 1, col 1`, alone in group `G`, sitting on the table with its top-left at `(7, 3)`:

```
origin.x = 7 − (1 × 1) = 6
origin.y = 3 − (1 × 1) = 2      →  G.origin = (6, 2)
```

Nothing exists at `(6, 2)`. It is purely the answer to "if this lone piece were part of a finished puzzle, where would that puzzle's top-left corner be?" An origin routinely points at empty space far from any of its own pieces.

Group `H` holds pieces 0 and 3 (left column, already joined). Piece 0 is `row 0, col 0`, offset `(0, 0)`, so `H.origin` *is* piece 0's top-left — say `(6.15, 1.9)`.

Connection test on drop:

- **Adjacent?** Piece 4 (`row 1, col 1`) and piece 3 (`row 1, col 0`) are grid neighbours. Yes.
- **Origins close?** `(0.15, −0.1)`, distance ≈ `0.18`; threshold `0.25 × 1 = 0.25`. Yes.

Merge: `G.origin := (6.15, 1.9)`. Piece 4 now renders at `(7.15, 2.9)`, piece 3 at `(6.15, 2.9)` — exactly `1` apart, exactly one cell, perfectly interlocked. Piece 4 is reassigned to `H`; `G` ceases to exist.

#### Why not store x/y per piece

The connection test collapses to one distance check regardless of group size; moving a 40-piece chunk is a single write; misalignment *within* a group becomes structurally impossible because there is no per-piece position to drift; and merging is an assignment plus a reparent rather than a repositioning loop.

For a .NET reader this is the parent-container pattern (WPF/WinForms): children sit at fixed offsets relative to their container, you move the container and everything follows, and you never store absolute coordinates on each child.

The cost, stated honestly: piece positions are always derived rather than stored, so rendering does a lookup, and a raw `origin` value read out of the database looks meaningless in isolation.

### 2.3 Geometry, derived from a seed

A room stores one integer `seed`; all piece shapes derive from it, so client and server compute identical geometry without transmitting shapes.

Edge sign arrays from a seeded PRNG (`mulberry32`, must be byte-identical on both sides — lives in `shared/`):

- `H[rows+1][cols]` — horizontal edges. `H[0][*]` and `H[rows][*]` are `0` (flat outer border).
- `V[rows][cols+1]` — vertical edges. `V[*][0]` and `V[*][cols]` are `0` (flat outer border).
- Interior entries are `+1` (tab) or `-1` (blank).

Piece at `(row, col)`:

```
top  = -H[row][col]     bottom = H[row+1][col]
left = -V[row][col]     right  = V[row][col+1]
```

**Core invariant:** `piece(r,c).bottom === -piece(r+1,c).top` and `piece(r,c).right === -piece(r,c+1).left`. Complementary edges are structural, not runtime-verified. This is the single most important property to unit-test.

`row = floor(idx / cols)`, `col = idx % cols` — derived, never stored.

### 2.4 Piece outline

Each piece is a rectangle path whose 4 edges are flat (border), or bulge out (tab) / in (blank) via symmetric bezier curves. Tab depth ≈ `0.2 × min(cellW, cellH)`. Built as a `Path2D` on the client for both rendering (`ctx.clip()` + `drawImage`) and hit-testing (`ctx.isPointInPath`) — browser-native and exact, so no hand-written point-in-polygon math.

A piece's *drawing* bounds exceed its cell by tab depth on sides with outward tabs; this affects redraw and z-ordering, not logical position.

## 3. Persistence

### 3.1 Schema

```sql
CREATE TABLE rooms (
  id           TEXT PRIMARY KEY,          -- nanoid, 12 chars, unguessable
  image_source TEXT    NOT NULL,          -- 'preset' | 'upload'
  image_id     TEXT    NOT NULL,          -- id within that source, never a path
  image_width  INTEGER NOT NULL,
  image_height INTEGER NOT NULL,
  cols         INTEGER NOT NULL,
  rows         INTEGER NOT NULL,
  seed         INTEGER NOT NULL,
  status       TEXT    NOT NULL DEFAULT 'in_progress',  -- in_progress | completed
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL,
  completed_at INTEGER
);

CREATE TABLE groups (
  id       INTEGER NOT NULL,
  room_id  TEXT    NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  origin_x REAL    NOT NULL,   -- solved-space origin, board coords
  origin_y REAL    NOT NULL,
  z        INTEGER NOT NULL,   -- stacking; bumped to max+1 on grab
  PRIMARY KEY (room_id, id)
);

CREATE TABLE pieces (
  room_id  TEXT    NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  idx      INTEGER NOT NULL,
  group_id INTEGER NOT NULL,
  PRIMARY KEY (room_id, idx)
);
CREATE INDEX pieces_group ON pieces(room_id, group_id);
```

Note what is absent: no piece x/y (derived from group), no `locked` flag (pieces join groups, they don't pin), no row/col (derived from idx), and no board dimensions — board coordinates are measured in cell widths (§2.1), so the solved puzzle is `cols × (rows × cellH)` and `cellH` follows from the grid and the image's dimensions. Players are not persisted — presence is ephemeral, in-memory only.

The image is stored as a `(source, id)` pair, never as a path or a URL. `image_id` is an identifier within its source — a filename in the bundled preset directory, or an upload's nanoid — and the server builds the path from it (§5, *Image identity*). Two columns rather than one encoded string keeps the split queryable and means nothing has to parse a value back apart. Storing a resolved path instead would also break the Docker volume mount, where the same data directory is `./data` on the host and `/app/data` in the container.

### 3.2 Write strategy

A dragged group emits position updates ~60×/second; writing those to SQLite would be pathological.

- Authoritative live state for an active room lives **in memory**.
- SQLite is written only on settled events: `drop`, `merge`, `complete`, and on last-player-disconnect.
- Writes throttled to ~1/second per room, coalescing rapid drops.
- In-flight `move` messages are broadcast-only, never persisted.

A server restart mid-drag loses at most the in-flight drag, which the client re-syncs from the snapshot on reconnect.

## 4. WebSocket protocol

JSON messages discriminated on `type`, defined as a TypeScript union in `shared/src/types.ts`. TypeScript types vanish at runtime, so every inbound message on the server is validated by a hand-written narrowing function before use. This is the equivalent of model-binding validation on an ASP.NET controller action; no framework is doing it for us.

### Client → Server

| Type | Payload | Notes |
|---|---|---|
| `join` | `{ roomId, playerName, color }` | First message; server replies `room_state` |
| `grab` | `{ pieceId }` | You click a *piece*; server resolves it to its group |
| `move` | `{ groupId, originX, originY }` | Throttled ~30–60/s; only valid while holding |
| `drop` | `{ groupId, originX, originY }` | Server decides final origin + any merges |
| `cursor` | `{ x, y }` | Throttled ~20/s |
| `ping` | — | Heartbeat; server replies `pong`. Detects a half-open socket faster than the OS does, feeding the §6 reconnect |

### Server → Client

| Type | Payload | Notes |
|---|---|---|
| `room_state` | `{ room, groups[], pieces[], players[] }` | Full snapshot on join/reconnect |
| `player_joined` / `player_left` | `{ player }` / `{ playerId }` | |
| `group_grabbed` | `{ groupId, playerId, z }` | |
| `grab_denied` | `{ pieceId, reason }` | `held_by_other` |
| `group_moved` | `{ groupId, originX, originY, playerId }` | Relayed in-flight drag |
| `group_dropped` | `{ groupId, originX, originY, z }` | Authoritative resting position |
| `groups_merged` | `{ survivingGroupId, absorbedGroupIds[], originX, originY }` | After `group_dropped` when connections happen |
| `cursor_moved` | `{ playerId, x, y }` | |
| `puzzle_completed` | `{ completedAt }` | |
| `error` | `{ code, message }` | |
| `pong` | — | Heartbeat reply |

### Rules

**Connection check (on `drop`).** For the dropped group `G` at its candidate origin:

1. For each piece `p ∈ G`, for each grid-adjacent neighbour `n` of `p` that exists and is in a different group `H`:
2. If `distance(G.origin, H.origin) <= SNAP_THRESHOLD` (`0.25 × min(cellW, cellH)`) → they connect.
3. On connection: set `G.origin := H.origin` (snap into exact alignment) and reassign every piece of `G` to `H`. `G` ceases to exist.
4. Repeat until no further merges — one drop can chain multiple connections (dropping a piece into a slot can join it to a chunk on the left *and* a chunk above, which then transitively unifies those two).

Requiring grid adjacency in step 1 matters: two chunks with coincident origins that don't actually touch are correctly positioned but not connected, and a real jigsaw wouldn't join them.

**Grab conflict.** Server holds `heldBy: Map<groupId, playerId>`. `grab` is denied if the resolved group is held by someone else. Cleared on `drop` **and on disconnect** — otherwise a crashed client soft-locks a chunk forever.

**Completion.** When the room contains exactly one group, set `status='completed'`, stamp `completed_at`, broadcast `puzzle_completed`. Pieces remain draggable afterwards.

## 5. HTTP API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/presets` | List bundled images (`{id, name, url, width, height}`) |
| `POST` | `/api/images` | Upload; returns `{imageId, width, height}` |
| `POST` | `/api/rooms` | `{source, id, pieceCount}` → `{roomId}`; generates seed, grid, one scattered group per piece |
| `GET` | `/api/rooms/:id` | Room metadata, or 404 |
| `GET` | `/uploads/:id` | Serve an uploaded image |
| WS | `/ws?roomId=…` | Realtime channel |

### Image identity

An image is named by two fields, never by one path-shaped string:

- `source` — `"preset"` or `"upload"`
- `id` — the identifier within that source: a filename in the bundled preset directory, or an upload's nanoid

`POST /api/rooms` takes them as separate body fields, and `rooms` stores them as separate columns (§3.1). A discriminator field rather than a prefixed string (`"upload:V1St…"`) means there is no encoding to parse back apart, and it matches how §4 discriminates WebSocket messages.

**Both are validated as allowlists, never sanitised as paths.** A `preset` id must be a member of the set the server builds by scanning its own preset directory at startup; an `upload` id must match the nanoid alphabet exactly, `/^[A-Za-z0-9_-]{12}$/`. The server then constructs the path itself — the caller never contributes a path segment.

This is load-bearing rather than defensive tidiness. Room creation is unauthenticated (see *Access model* below): the unguessable room id protects rooms that exist, not the act of creating one. A `POST /api/rooms` that accepted a caller-supplied path would be an unauthenticated arbitrary-file-read primitive, since whatever serves the room's image reads back whatever `image_id` points at. Validating against an alphabet with no `.` or `/` in it means traversal is unrepresentable, rather than filtered.

`Room.imageUrl` on the wire is derived from the pair at the repository boundary — `/presets/<id>` or `/uploads/<id>`.

### Grid selection

The caller picks a target piece count, not a grid. The server chooses `cols × rows` closest to that count while best matching the image's aspect ratio, so pieces stay near-square regardless of image shape.

`pieceCount` is any integer in `[12, 500]`, not a fixed set. `12 / 24 / 48 / 96` remain the **UI presets** on the create-room screen, but they are a convenience of `CreateRoom.tsx`, not a protocol constraint — `POST /api/rooms` validates the range, never a tier list.

**Why a count and not a grid.** Letting the caller pass `cols × rows` directly makes them responsible for a constraint they cannot see the consequences of. Tab depth is `0.2 × min(cellW, cellH)` (§2.4) while a tab spans ~80% of the edge it sits on, so the lobe's proportions track cell aspect: a square cell gives a 4:1 lobe (the intended look), and a 4:1 cell gives a 16:1 ripple on its long edges. Such pieces still *function* — the merge test compares origins only, and is indifferent to cell shape — but they stop reading as jigsaw pieces and their long edges get fussy to hit-test.

So the binding constraint is **cell aspect, not piece count**:

- `chooseGrid` returns the least distorted grid whose count is within 20% of the request. The count band is a courtesy to the user; the aspect is what's being optimised.
- If even the best available grid exceeds `MAX_CELL_ASPECT` (1.6, measured as `max(a, 1/a)`), `POST /api/rooms` rejects the pairing rather than generating ribbon-shaped pieces.

That rejection is a rare guard rail, not a routine outcome. A wide image can always spend pieces on a single row — a 20:1 panorama at 24 pieces resolves to 20×1 with perfectly square cells — so the limit only bites once the image aspect exceeds roughly **twice the requested piece count**, where no integer grid in the tolerance band can compensate. At the 12-piece minimum that means about 24:1; at 96 pieces it is unreachable in practice.

The resolved grid is worth surfacing in the UI before the room is created: a 16:9 image at the 96 preset resolves to 14×8 = 112 pieces, so preset labels cannot be presented as literal counts. `chooseGrid` needs only the image dimensions, so the client can run it and show the real number.

The upper bound of 500 is provisional and **unmeasured**. Nothing in the architecture obviously caps it there — merge cost is per-drop and proportional to piece count, writes are settled-events-only (§3.2), and §6 rejects React-per-piece rendering precisely so the canvas can absorb the load — but no profiling has been done above ~100. Phase 4 should confirm the render loop holds at the ceiling and lower it if not.

### Upload validation

- Verify magic bytes, not the file extension — `image-size` (pure JS, no native dep) reads the header and yields dimensions, doubling as the format check.
- Allowlist jpeg / png / webp only. **SVG is rejected** — an SVG served from our own origin is a stored-XSS vector.
- Cap request body size (10 MB); reject implausible dimensions.
- Serve uploads with an explicit `Content-Type` from the sniffed format and `X-Content-Type-Options: nosniff`.

`sharp` (re-encoding, which neutralizes embedded payloads) is the hardening upgrade if this ever faces the open internet. Deferred: it is a native dependency, and native deps already cost this project a Docker debugging cycle.

### Access model

No auth, by design. The unguessable room id in the URL is the capability.

## 6. Client architecture

```
client/src/
  App.tsx                    router: create-room screen vs room screen
  screens/CreateRoom.tsx     preset gallery + upload + difficulty picker
  screens/Room.tsx           canvas + presence UI; owns the WS connection
  canvas/renderer.ts         draw loop: pieces by group z-order, cursors
  canvas/hit-test.ts         topmost piece at a screen point → its group
  canvas/transform.ts        board ↔ screen conversion, pan/zoom
  net/connection.ts          typed WS wrapper w/ reconnect + outbound throttling
  state/room-store.ts        client mirror of groups/pieces; applies server messages
```

Rendering is a single `<canvas>` with a `requestAnimationFrame` loop, not React components per piece — React re-rendering 96 elements at 60fps during a drag is the wrong tool. React owns the surrounding UI (screens, player list, dialogs); the canvas is an imperative island updated from the store.

**Local echo:** the dragging client moves its own group immediately rather than waiting for the round trip; `group_dropped` / `groups_merged` from the server always override. Responsive dragging, authoritative server.

**Reconnect:** on close, retry with exponential backoff and re-`join`; the `room_state` snapshot replaces local state wholesale.

## 7. Testing strategy

| Layer | What's tested | How |
|---|---|---|
| `shared` | Edge complementarity invariant; seed determinism; flat borders; grid selection math | vitest, pure functions |
| `server` | Merge logic: adjacency required, threshold respected, chained/transitive merges resolve, piece↔group bookkeeping consistent | vitest against pure functions |
| `server` | Grab conflict; completion detection; validation rejects malformed messages | vitest |
| `server` | Repository round-trips | vitest against SQLite `:memory:` |
| `client` | Coordinate transforms, store reducers | vitest, pure functions |
| e2e | Two WebSocket clients against a real server: grab conflict, move propagation, merge agreement | vitest + `ws` client, no browser |

The merge logic and the two-client e2e test are the highest-value tests in the project — merges are where the model's invariants can silently break, and e2e is the only thing that catches multiplayer-specific failures. Both are cheap: no browser required.

## 8. Build phases

| Phase | Scope | Done when |
|---|---|---|
| 0 | This document | Committed, referenced from `CLAUDE.md` |
| 1 | Shared geometry & protocol types | Edge complementarity, seed determinism, flat borders unit-tested |
| 2 | Server domain, REST, persistence | Room creatable via `curl`, survives restart |
| 3 | Realtime protocol + merge engine | Two-client e2e test passes headlessly |
| 4 | Client canvas rendering (read-only) | A room renders with correctly interlocking shapes |
| 5 | Interaction & live multiplayer | Two tabs agree on drags and merges |
| 6 | Presence & room creation UI | Full create → share → play flow works |
| 7 | Polish & hardening | Docker pass; clean recovery from mid-session restart |
