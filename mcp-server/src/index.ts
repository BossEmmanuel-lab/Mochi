import fs from "node:fs/promises";
import fsSync from "node:fs";
import type http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import {
  DEFAULT_PALETTE,
  addFrame,
  addLayer,
  clearLayer,
  createProject,
  deleteFrame,
  drawPrimitive,
  duplicateFrame,
  encodeContactSheetPng,
  encodeFramePng,
  exportSpriteSheet,
  floodFill,
  inspectFrameAscii,
  setFrameDuration,
  setLayerVisibility,
  setPixels,
  shiftLayer,
} from "@mochi/engine";
import { ProjectStore } from "./state.js";
import { startLiveSyncHub } from "./ws-hub.js";
import { createDbClient, type SqlClient } from "./db.js";
import { createApiHandler, verifyAnyToken } from "./auth-api.js";

const WS_PORT = Number(process.env.MOCHI_WS_PORT || process.env.PORT || 4173);

export function resolveExportDir(outputDir?: string, baseDir = process.cwd()): string {
  const root = path.resolve(baseDir);
  const resolved = outputDir ? path.resolve(root, outputDir) : path.join(root, "exports");
  if (process.env.MOCHI_ALLOW_OUTSIDE_EXPORT === "1") return resolved;
  const rel = path.relative(root, resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Export path "${resolved}" escapes workspace root "${root}"`);
  }
  return resolved;
}

export function createMochiServer(store: ProjectStore): McpServer {
  const server = new McpServer({
    name: "mochi-virtual-brush",
    version: "0.1.0",
  });

  server.tool(
    "create_project",
    "Initialize a new pixel art sprite project with given dimensions, optional palette, and layer names.",
    {
      name: z.string().min(1).default("sprite"),
      width: z.number().int().min(1).max(256).default(16),
      height: z.number().int().min(1).max(256).default(16),
      palette: z.array(z.string()).optional(),
      layers: z.array(z.string()).optional(),
    },
    async ({ name, width, height, palette, layers }) => {
      const project = store.replace(
        createProject(name, width, height, palette ?? DEFAULT_PALETTE, layers ?? ["base", "outline", "shading"])
      );
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                ok: true,
                name: project.name,
                width: project.width,
                height: project.height,
                frames: project.frames.length,
                layers: project.frames[0].layers.map((l) => l.name),
                paletteCount: project.palette.length,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.tool(
    "get_project_info",
    "Get the current sprite project metadata (dimensions, palette, frames, and layer names).",
    {},
    async () => {
      const p = store.get();
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                name: p.name,
                width: p.width,
                height: p.height,
                palette: p.palette,
                frames: p.frames.map((f) => ({
                  id: f.id,
                  durationMs: f.durationMs,
                  layers: f.layers.map((l) => ({ name: l.name, visible: l.visible })),
                })),
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.tool(
    "set_pixels",
    "Batch-plot one or more pixels onto a frame and layer. Pass color as '#RRGGBB', '#RRGGBBAA', or null/'transparent' to erase.",
    {
      frame: z.number().int().min(0).default(0),
      layer: z.string().default("base"),
      pixels: z.array(
        z.object({
          x: z.number().int(),
          y: z.number().int(),
          color: z.string().nullable(),
        })
      ),
    },
    async ({ frame, layer, pixels }) => {
      const plotted = store.mutate(
        (p) => setPixels(p, frame, layer, pixels),
        "mcp",
        { deltaPixels: { frame, layer, pixels } }
      );
      return {
        content: [
          {
            type: "text",
            text: `Plotted ${plotted} pixel(s) on frame ${frame}, layer "${layer}".`,
          },
        ],
      };
    }
  );

  server.tool(
    "draw_primitive",
    "Draw a pixel-perfect geometric primitive (line, rect, filled_rect, circle, filled_circle) onto a frame and layer.",
    {
      frame: z.number().int().min(0).default(0),
      layer: z.string().default("base"),
      shape: z.enum(["line", "rect", "filled_rect", "circle", "filled_circle"]),
      x0: z.number().int(),
      y0: z.number().int(),
      x1: z.number().int().optional(),
      y1: z.number().int().optional(),
      radius: z.number().int().min(0).optional(),
      color: z.string().nullable(),
    },
    async ({ frame, layer, shape, x0, y0, x1, y1, radius, color }) => {
      const plotted = store.mutate((p) =>
        drawPrimitive(p, frame, layer, shape, { x0, y0, x1, y1, radius }, color)
      );
      return {
        content: [
          {
            type: "text",
            text: `Drew ${shape} (${plotted} pixels) on frame ${frame}, layer "${layer}".`,
          },
        ],
      };
    }
  );

  server.tool(
    "flood_fill",
    "Bucket-fill a contiguous region starting at (x, y) on a frame and layer.",
    {
      frame: z.number().int().min(0).default(0),
      layer: z.string().default("base"),
      x: z.number().int(),
      y: z.number().int(),
      color: z.string().nullable(),
    },
    async ({ frame, layer, x, y, color }) => {
      const filled = store.mutate((p) => floodFill(p, frame, layer, x, y, color));
      return {
        content: [
          {
            type: "text",
            text: `Filled ${filled} pixel(s) starting at (${x}, ${y}) on frame ${frame}, layer "${layer}".`,
          },
        ],
      };
    }
  );

  server.tool(
    "add_layer",
    "Add a new layer to a specific frame or to all frames (when frame is omitted).",
    {
      name: z.string().min(1),
      frame: z.number().int().min(0).optional(),
    },
    async ({ name, frame }) => {
      store.mutate((p) => addLayer(p, name, frame));
      return {
        content: [
          {
            type: "text",
            text: `Added layer "${name}" to ${frame !== undefined ? `frame ${frame}` : "all frames"}.`,
          },
        ],
      };
    }
  );

  server.tool(
    "set_layer_visibility",
    "Show or hide a layer on a specific frame.",
    {
      frame: z.number().int().min(0).default(0),
      layer: z.string(),
      visible: z.boolean(),
    },
    async ({ frame, layer, visible }) => {
      store.mutate((p) => setLayerVisibility(p, frame, layer, visible));
      return {
        content: [
          {
            type: "text",
            text: `Set layer "${layer}" on frame ${frame} visible=${visible}.`,
          },
        ],
      };
    }
  );

  server.tool(
    "clear_layer",
    "Clear all pixels on a specific frame and layer.",
    {
      frame: z.number().int().min(0).default(0),
      layer: z.string(),
    },
    async ({ frame, layer }) => {
      store.mutate((p) => clearLayer(p, frame, layer));
      return {
        content: [
          {
            type: "text",
            text: `Cleared layer "${layer}" on frame ${frame}.`,
          },
        ],
      };
    }
  );

  server.tool(
    "add_frame",
    "Append a new empty frame to the animation timeline.",
    {
      duration_ms: z.number().int().min(10).default(120),
    },
    async ({ duration_ms }) => {
      const frame = store.mutate((p) => addFrame(p, duration_ms));
      return {
        content: [
          {
            type: "text",
            text: `Added empty frame ${frame.id} (${frame.durationMs}ms).`,
          },
        ],
      };
    }
  );

  server.tool(
    "duplicate_frame",
    "Duplicate an existing frame (great for walk cycles and idle bounce animations).",
    {
      source_frame: z.number().int().min(0),
      insert_at: z.number().int().min(0).optional(),
    },
    async ({ source_frame, insert_at }) => {
      const copy = store.mutate((p) => duplicateFrame(p, source_frame, insert_at));
      return {
        content: [
          {
            type: "text",
            text: `Duplicated frame ${source_frame} -> frame ${copy.id} (total frames: ${store.get().frames.length}).`,
          },
        ],
      };
    }
  );

  server.tool(
    "delete_frame",
    "Delete a frame from the animation timeline (cannot delete the last remaining frame).",
    {
      frame: z.number().int().min(0),
    },
    async ({ frame }) => {
      store.mutate((p) => deleteFrame(p, frame));
      return {
        content: [
          {
            type: "text",
            text: `Deleted frame ${frame} (remaining frames: ${store.get().frames.length}).`,
          },
        ],
      };
    }
  );

  server.tool(
    "set_frame_duration",
    "Set the playback duration of a frame in milliseconds.",
    {
      frame: z.number().int().min(0),
      duration_ms: z.number().int().min(10),
    },
    async ({ frame, duration_ms }) => {
      store.mutate((p) => setFrameDuration(p, frame, duration_ms));
      return {
        content: [
          {
            type: "text",
            text: `Set frame ${frame} duration to ${duration_ms}ms.`,
          },
        ],
      };
    }
  );

  server.tool(
    "shift_layer",
    "Shift all pixels on a layer by (dx, dy) pixels—ideal for bounce, bob, and walk-cycle motion.",
    {
      frame: z.number().int().min(0),
      layer: z.string(),
      dx: z.number().int(),
      dy: z.number().int(),
      wrap: z.boolean().default(false),
    },
    async ({ frame, layer, dx, dy, wrap }) => {
      store.mutate((p) => shiftLayer(p, frame, layer, dx, dy, wrap));
      return {
        content: [
          {
            type: "text",
            text: `Shifted layer "${layer}" on frame ${frame} by (${dx}, ${dy}).`,
          },
        ],
      };
    }
  );

  server.tool(
    "inspect_frame",
    "Visually inspect a frame (or all frames as a contact sheet) via an upscaled PNG image and/or a pixel-exact ASCII coordinate grid.",
    {
      frame: z.number().int().min(0).default(0),
      format: z.enum(["both", "png", "ascii", "contact_sheet"]).default("both"),
      scale: z.number().int().min(1).max(32).default(8),
      grid: z.boolean().default(true),
      onion_skin: z.boolean().default(false),
    },
    async ({ frame, format, scale, grid, onion_skin }) => {
      const p = store.get();
      const content: Array<
        { type: "text"; text: string } | { type: "image"; data: string; mimeType: string }
      > = [];

      if (format === "contact_sheet") {
        const png = encodeContactSheetPng(p, {
          scale,
          checkerboard: true,
          grid,
        });
        content.push({
          type: "image",
          data: Buffer.from(png).toString("base64"),
          mimeType: "image/png",
        });
        content.push({
          type: "text",
          text: `Contact sheet rendered for ${p.frames.length} frame(s) at ${scale}x scale.`,
        });
        return { content };
      }

      if (format === "png" || format === "both") {
        const png = encodeFramePng(p, frame, {
          scale,
          checkerboard: true,
          grid,
          onionSkin: onion_skin,
        });
        content.push({
          type: "image",
          data: Buffer.from(png).toString("base64"),
          mimeType: "image/png",
        });
      }

      if (format === "ascii" || format === "both") {
        const ascii = inspectFrameAscii(p, frame);
        const legendLines = Object.entries(ascii.legend)
          .map(([sym, hex]) => `${sym} = ${hex}`)
          .join(", ");
        content.push({
          type: "text",
          text: `Frame ${frame} (${ascii.width}x${ascii.height})\nLegend: ${legendLines}\n\n${ascii.grid}`,
        });
      }

      return { content };
    }
  );

  server.tool(
    "export_spritesheet",
    "Export the sprite project as a deterministic PNG sprite sheet and Aseprite/Godot/Unity-compatible JSON metadata.",
    {
      layout: z.enum(["horizontal", "vertical", "grid"]).default("horizontal"),
      columns: z.number().int().min(1).optional(),
      output_dir: z.string().optional(),
    },
    async ({ layout, columns, output_dir }) => {
      const p = store.get();
      const { png, metadata } = exportSpriteSheet(p, layout, columns);
      const outDir = resolveExportDir(output_dir);
      await fs.mkdir(outDir, { recursive: true });

      const safeName = p.name.replace(/[^a-zA-Z0-9_-]/g, "_") || "sprite";
      const pngPath = path.join(outDir, `${safeName}.png`);
      const jsonPath = path.join(outDir, `${safeName}.json`);

      await fs.writeFile(pngPath, png);
      await fs.writeFile(jsonPath, JSON.stringify(metadata, null, 2), "utf8");

      return {
        content: [
          {
            type: "image",
            data: Buffer.from(png).toString("base64"),
            mimeType: "image/png",
          },
          {
            type: "text",
            text: JSON.stringify(
              {
                ok: true,
                pngPath,
                jsonPath,
                sheetSize: metadata.meta.size,
                frameCount: metadata.frames.length,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  return server;
}

export function createStreamableMcpHandler(store: ProjectStore) {
  return async (req: http.IncomingMessage, res: http.ServerResponse): Promise<void> => {
    if (req.method !== "POST") {
      res.writeHead(405, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Method not allowed. Use POST /mcp." },
          id: null,
        })
      );
      return;
    }

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    const mcpServer = createMochiServer(store);
    res.on("close", () => {
      transport.close().catch(() => {});
      mcpServer.close().catch(() => {});
    });

    await mcpServer.connect(transport);
    await transport.handleRequest(req, res);
  };
}

export function createWsAuthVerifier(db: SqlClient) {
  return async (req: http.IncomingMessage): Promise<boolean> => {
    const url = new URL(req.url || "/", "http://localhost");
    const authHeader = req.headers.authorization;
    const rawToken = authHeader?.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : url.searchParams.get("token");
    const user = await verifyAnyToken(rawToken, db);
    return user !== null;
  };
}

function resolveWebDistDir(): string | null {
  if (process.env.MOCHI_WEB_DIST) {
    return fsSync.existsSync(process.env.MOCHI_WEB_DIST) ? process.env.MOCHI_WEB_DIST : null;
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "../../web/dist"),
    path.resolve(process.cwd(), "web/dist"),
  ];
  for (const dir of candidates) {
    if (fsSync.existsSync(path.join(dir, "index.html"))) return dir;
  }
  return null;
}

async function main() {
  const store = new ProjectStore();
  const db = await createDbClient();
  const webDistDir = resolveWebDistDir();
  const apiHandler = createApiHandler(db, {
    mcpHandler: createStreamableMcpHandler(store),
    webDistDir,
  });
  startLiveSyncHub(store, WS_PORT, apiHandler, {
    verifyClient: createWsAuthVerifier(db),
  });

  if (webDistDir) {
    console.error(`[MOCHI WEB] Serving studio UI from ${webDistDir}`);
  }

  if (process.argv.includes("--ws-only") || process.argv.includes("--http")) {
    console.error(
      `[MOCHI] Self-hosted server ready on http://localhost:${WS_PORT} (UI + API + WS + HTTP MCP at /mcp)`
    );
    return;
  }

  const server = createMochiServer(store);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[MOCHI MCP] Virtual Brush server connected on stdio.");
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectRun) {
  main().catch((err) => {
    console.error("MOCHI MCP server error:", err);
    process.exit(1);
  });
}
