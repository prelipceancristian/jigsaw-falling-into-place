import { useEffect, useState } from "react";
import { connect, type ConnectionStatus } from "./lib/ws-client";
import { statusText } from "./lib/status-text";

export default function App() {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");

  useEffect(() => connect(setStatus, () => {}), []);

  return (
    <main style={{ fontFamily: "sans-serif", padding: "2rem" }}>
      <h1>Jigsaw Falling Into Place</h1>
      <p>{statusText(status)}</p>
    </main>
  );
}
