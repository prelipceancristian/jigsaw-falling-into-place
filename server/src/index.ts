import express from "express";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import type { WSMessage } from "@jigsaw/shared";
import { handleMessage } from "./protocol.js";
import { migrate, openDatabase, resolveDbPath } from "./db.js";
import { loadPresetRegistry, resolvePresetsDir } from "./presets.js";
import { createRepository } from "./repository.js";
import { createApiRouter } from "./routes.js";
import { resolveUploadsDir } from "./uploads.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.SERVER_PORT ?? 8787);
const isProd = process.env.NODE_ENV === "production";

// Opened once here and handed to whatever needs it; db.ts exports no singleton,
// so the repository takes this handle as an argument (SPEC.md §7).
const db = openDatabase(resolveDbPath());
migrate(db);

// Scanned once: the directory is only read at startup, so a preset added while the
// server is running appears on the next restart.
const presetsDir = resolvePresetsDir();
const presets = loadPresetRegistry(presetsDir);
const uploadsDir = resolveUploadsDir();

const app = express();
app.use(express.json());

app.use(
  createApiRouter({
    repository: createRepository(db),
    presets,
    dirs: { presetsDir, uploadsDir },
  }),
);

app.use(
  "/presets",
  express.static(presetsDir, {
    setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff"),
  }),
);

// Registered last: the SPA fallback matches every path, so any route added below it
// would be unreachable in production while working fine in dev.
if (isProd) {
  const clientDist = join(__dirname, "../../client/dist");
  app.use(express.static(clientDist));
  app.get("*", (_req, res) => {
    res.sendFile(join(clientDist, "index.html"));
  });
}

const server = createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (socket: WebSocket) => {
  socket.on("message", (raw) => {
    const incoming = JSON.parse(raw.toString()) as WSMessage;
    const reply = handleMessage(incoming);
    if (reply) {
      socket.send(JSON.stringify(reply));
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT} (db: ${db.name})`);
});
