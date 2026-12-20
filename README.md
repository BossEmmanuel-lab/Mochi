<p align="center">
  <img src="web/public/favicon.svg" alt="MOCHI" width="96" />
</p>

<h1 align="center">MOCHI</h1>

<p align="center">
  Self-hosted 2D pixel art &amp; animation studio with an MCP Virtual Brush API for AI agents.
</p>

---

Instead of generating blurry, inconsistent sprite sheets with an image generator, **MOCHI** lets AI agents (Claude Code, Cursor, Gemini CLI, etc.) hold a real virtual brush—plotting pixels, drawing primitives, filling regions, managing layers, duplicating frames, and animating sprite sheets cleanly while you watch live and edit manually in the browser.

## Self-Hosting with Docker (Recommended)

Prebuilt multi-arch (`amd64` / `arm64`) images are published to Docker Hub (`bossemmanuel/mochi:latest`):

```bash
export MOCHI_AUTH_SECRET="$(openssl rand -hex 32)"
docker compose up -d
```

To build from source locally instead:
```bash
docker compose up -d --build
```

Open `http://localhost:4173`:
1. Complete the first-time owner signup (subsequent public signups are disabled by default via `MOCHI_ALLOW_SIGNUP=false`).
2. Optionally enable **Authenticator App 2FA** under **Security**.
3. Click **Generate API Key** under **Security → Remote MCP API Key** and copy the generated MCP JSON snippet into Claude Code, Cursor, or Gemini CLI.

### Remote MCP Client Config (Streamable HTTP)
```json
{
  "mcpServers": {
    "mochi": {
      "url": "http://localhost:4173/mcp",
      "headers": {
        "Authorization": "Bearer mochi_your_generated_api_key"
      }
    }
  }
}
```

## Running Locally Without Docker

MOCHI falls back to an embedded PostgreSQL database (`PGlite` in `./data/pgdata`) when `DATABASE_URL` is not set.

```bash
npm install
npm run build
MOCHI_AUTH_SECRET="$(openssl rand -hex 32)" npm start
```

Open `http://localhost:4173` — the server serves the studio UI, REST API, authenticated WebSocket hub, and `/mcp` Streamable HTTP endpoint on one port.

For frontend hot-reload during development:
```bash
npm run dev:hub   # API + WS + /mcp on :4173
npm run dev:web   # Vite dev server on :5173
```

### Local Stdio MCP Transport
```json
{
  "mcpServers": {
    "mochi": {
      "command": "node",
      "args": ["/absolute/path/to/Mochi/mcp-server/dist/index.js"]
    }
  }
}
```

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `MOCHI_WS_PORT` / `PORT` | `4173` | HTTP, WebSocket, and `/mcp` port |
| `MOCHI_AUTH_SECRET` | *(required in prod)* | HMAC secret for signing session tokens |
| `MOCHI_ALLOW_SIGNUP` | `true` (`false` in Compose) | Set `false` to lock registration after first user |
| `DATABASE_URL` | *(PGlite embedded)* | PostgreSQL connection string |
| `MOCHI_CORS_ORIGIN` | `*` | Allowed CORS origin |

## Available MCP Tools
- `create_project`, `get_project_info`
- `set_pixels`, `draw_primitive`, `flood_fill`
- `add_layer`, `set_layer_visibility`, `clear_layer`, `shift_layer`
- `add_frame`, `duplicate_frame`, `delete_frame`, `set_frame_duration`
- `inspect_frame` (upscaled PNG, contact sheet, or pixel-exact ASCII grid)
- `export_spritesheet` (deterministic PNG sprite sheet + Aseprite/Godot/Unity JSON metadata)
