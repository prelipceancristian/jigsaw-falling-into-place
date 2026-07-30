# Jigsaw Falling Into Place

Solve a jigsaw puzzle online with a friend, in real time.

## Requirements

- Node.js 22+
- Docker (optional, for the self-hosted production setup)

## Development

```bash
npm install
npm run dev
```

Client: <http://localhost:5173> — Server: <http://localhost:8787>

## Testing

```bash
npm test
```

## Production (self-hosted)

Build and run directly:

```bash
npm run build
npm start
```

Or with Docker:

```bash
docker compose up --build
```

The app is served on a single port (`8787` by default, see `.env.example`). To let a friend outside your network connect, put it behind a reverse proxy (nginx/Caddy) or a tunnel (Cloudflare Tunnel/Tailscale) — no code changes needed.
