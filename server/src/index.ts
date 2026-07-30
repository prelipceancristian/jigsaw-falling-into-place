import express from "express";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import type { WSMessage } from "@jigsaw/shared";
import { handleMessage } from "./protocol.js";
import "./db.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.SERVER_PORT ?? 8787);
const isProd = process.env.NODE_ENV === "production";

const app = express();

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
  console.log(`Server listening on http://localhost:${PORT}`);
});
