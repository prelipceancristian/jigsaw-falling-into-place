export type WSMessage =
  | { type: "ping" }
  | { type: "pong" };
