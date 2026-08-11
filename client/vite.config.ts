import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.CLIENT_PORT) || 5173,
    // In production the server serves the client itself, so these paths are same-origin.
    // The dev proxy exists to reproduce that from Vite's separate port.
    proxy: {
      "/ws": {
        target: "ws://localhost:8787",
        ws: true,
      },
      "/api": { target: "http://localhost:8787" },
      "/presets": { target: "http://localhost:8787" },
      "/uploads": { target: "http://localhost:8787" },
    },
  },
});
