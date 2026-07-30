import type { WSMessage } from "@jigsaw/shared";

export function handleMessage(message: WSMessage): WSMessage | null {
  if (message.type === "ping") {
    return { type: "pong" };
  }
  return null;
}
