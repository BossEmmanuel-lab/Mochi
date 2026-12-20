# MOCHI

A **self-hostable, AI-native 2D pixel art & frame-by-frame animation studio** with a built-in **MCP (Model Context Protocol) Virtual Brush API**.

Instead of generating blurry, inconsistent sprite sheets with an image generator, **MOCHI** lets AI agents (Claude Code, Cursor, Gemini CLI, etc.) hold a real virtual brush—plotting pixels, drawing primitives, filling regions, managing layers, duplicating frames, and animating sprite sheets cleanly while you watch live and edit manually in the browser.

## Architecture
```text
AI Agent (Claude Code / Cursor / Gemini CLI)
        │  MCP over Streamable HTTP (/mcp) or local stdio
        ▼
  MOCHI Server (mcp-server/) ──► Auth + TOTP 2FA + Saved Projects (Postgres / PGlite)
        │  Updates Pixel & Animation Engine (engine/)
        │  Authenticated WebSocket Sync (state + delta_pixels)
        ▼
  MOCHI Web Studio (web/) ──► Watch AI draw live, edit manually, export PNG + JSON
```

## Self-Hosting with Docker (Recommended)

Prebuilt multi-arch (`amd64` / `arm64`) images are published to Docker Hub (`bossemmanuel/mochi:latest`) and mirrored on GHCR (`ghcr.io/bossemmanuel-lab/mochi:latest`):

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

Open `http://localhost:4173` — the server serves the built studio UI, REST API, authenticated WebSocket hub, and `/mcp` Streamable HTTP endpoint on a single port.

For frontend hot-reload during development:
```bash
npm run dev:hub   # API + WS + /mcp on :4173
npm run dev:web   # Vite dev server on :5173
```

### Local Stdio MCP Transport
If you prefer running MOCHI as a local stdio MCP server:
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

## Project Structure
```text
Mochi/
├── engine/      # Deterministic pixel grid, pro brush/shape tools, PNG & spritesheet exporter
├── mcp-server/  # MCP server (Streamable HTTP + stdio), auth/2FA API, WS hub, Postgres/PGlite
├── web/         # React + HTML5 Canvas pixel studio & animation timeline
├── Dockerfile
└── docker-compose.yml
```
