import type { ConnectionStatus } from "./ws-client";

export function statusText(status: ConnectionStatus): string {
  switch (status) {
    case "connected":
      return "connected ✅";
    case "connecting":
      return "connecting…";
    case "disconnected":
      return "disconnected ❌";
  }
}
