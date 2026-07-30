import type { WSMessage } from "@jigsaw/shared";

export type ConnectionStatus = "connecting" | "connected" | "disconnected";

export function connect(
  onStatusChange: (status: ConnectionStatus) => void,
  onMessage: (message: WSMessage) => void,
): () => void {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(`${protocol}//${window.location.host}/ws`);

  onStatusChange("connecting");

  socket.addEventListener("open", () => {
    onStatusChange("connected");
    socket.send(JSON.stringify({ type: "ping" } satisfies WSMessage));
  });

  socket.addEventListener("message", (event) => {
    onMessage(JSON.parse(event.data) as WSMessage);
  });

  socket.addEventListener("close", () => onStatusChange("disconnected"));
  socket.addEventListener("error", () => onStatusChange("disconnected"));

  return () => socket.close();
}
