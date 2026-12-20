import http from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { z } from "zod";
import {
  DEFAULT_PALETTE,
  addFrame,
  addLayer,
  clearLayer,
  createProject,
  deleteFrame,
  deleteLayer,
  duplicateFrame,
  floodFill,
  mergeLayerDown,
  moveLayer,
  setFrameDuration,
  setLayerProps,
  setLayerVisibility,
  setPixels,
  shiftLayer,
  type SpriteProject,
} from "@mochi/engine";
import { ProjectStore } from "./state.js";

const PixelPlotSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  color: z.string().nullable(),
});

const LayerSchema = z.object({
  name: z.string().min(1).max(64),
  visible: z.boolean(),
  opacity: z.number().min(0).max(1).optional(),
  blendMode: z.enum(["normal", "multiply", "screen", "overlay"]).optional(),
  alphaLock: z.boolean().optional(),
  pixels: z.array(z.string().nullable()),
});

const FrameSchema = z.object({
  id: z.number().int().min(0),
  durationMs: z.number().int().min(10).max(60000),
  layers: z.array(LayerSchema).min(1),
});

const ProjectPayloadSchema = z.object({
  name: z.string().min(1).max(128),
  width: z.number().int().min(1).max(512),
  height: z.number().int().min(1).max(512),
  palette: z.array(z.string()).max(512),
  frames: z.array(FrameSchema).min(1),
});

export const ClientActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("replace_project"),
    project: ProjectPayloadSchema,
  }),
  z.object({
    type: z.literal("create_project"),
    name: z.string().min(1).max(128),
    width: z.number().int().min(1).max(256),
    height: z.number().int().min(1).max(256),
    palette: z.array(z.string()).max(256).optional(),
  }),
  z.object({
    type: z.literal("set_pixels"),
    frame: z.number().int().min(0),
    layer: z.string().min(1),
    pixels: z.array(PixelPlotSchema).max(65536),
  }),
  z.object({
    type: z.literal("flood_fill"),
    frame: z.number().int().min(0),
    layer: z.string().min(1),
    x: z.number().int(),
    y: z.number().int(),
    color: z.string().nullable(),
  }),
  z.object({
    type: z.literal("add_frame"),
    durationMs: z.number().int().min(10).max(10000).optional(),
  }),
  z.object({
    type: z.literal("duplicate_frame"),
    sourceFrame: z.number().int().min(0),
  }),
  z.object({
    type: z.literal("delete_frame"),
    frame: z.number().int().min(0),
  }),
  z.object({
    type: z.literal("set_frame_duration"),
    frame: z.number().int().min(0),
    durationMs: z.number().int().min(10).max(10000),
  }),
  z.object({
    type: z.literal("add_layer"),
    name: z.string().min(1).max(64),
  }),
  z.object({
    type: z.literal("set_layer_visibility"),
    frame: z.number().int().min(0),
    layer: z.string().min(1),
    visible: z.boolean(),
  }),
  z.object({
    type: z.literal("set_layer_props"),
    frame: z.number().int().min(0),
    layer: z.string().min(1),
    visible: z.boolean().optional(),
    opacity: z.number().min(0).max(1).optional(),
    blendMode: z.enum(["normal", "multiply", "screen", "overlay"]).optional(),
    alphaLock: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("delete_layer"),
    layer: z.string().min(1),
  }),
  z.object({
    type: z.literal("move_layer"),
    layer: z.string().min(1),
    direction: z.enum(["up", "down"]),
  }),
  z.object({
    type: z.literal("merge_layer_down"),
    frame: z.number().int().min(0),
    layer: z.string().min(1),
  }),
  z.object({
    type: z.literal("clear_layer"),
    frame: z.number().int().min(0),
    layer: z.string().min(1),
  }),
  z.object({
    type: z.literal("shift_layer"),
    frame: z.number().int().min(0),
    layer: z.string().min(1),
    dx: z.number().int().min(-256).max(256),
    dy: z.number().int().min(-256).max(256),
  }),
]);

export type ClientAction = z.infer<typeof ClientActionSchema>;

export interface LiveSyncHubOptions {
  /** Optional auth verifier called on each incoming WS connection */
  verifyClient?: (req: http.IncomingMessage) => Promise<boolean> | boolean;
}

export function startLiveSyncHub(
  store: ProjectStore,
  port: number,
  httpHandler?: http.RequestListener,
  options: LiveSyncHubOptions = {}
): WebSocketServer | null {
  try {
    let httpServer: http.Server | null = null;
    let wss: WebSocketServer;

    if (httpHandler) {
      httpServer = http.createServer(httpHandler);
      wss = new WebSocketServer({ server: httpServer });
      httpServer.listen(port);
      httpServer.on("error", (err) => {
        console.error(`[MOCHI HTTP/WS] Server error on port ${port}:`, err.message);
      });
      const origClose = wss.close.bind(wss);
      wss.close = ((cb?: (err?: Error) => void) => {
        origClose(() => {
          httpServer?.close(() => cb?.());
        });
      }) as typeof wss.close;
    } else {
      wss = new WebSocketServer({ port });
    }

    const authenticatedClients = new WeakSet<WebSocket>();

    store.subscribe((project, meta) => {
      const payload = meta.deltaPixels
        ? JSON.stringify({
            type: "delta_pixels",
            source: meta.source,
            ...meta.deltaPixels,
            palette: project.palette,
            timestamp: Date.now(),
          })
        : JSON.stringify({
            type: "state",
            source: meta.source,
            project,
            timestamp: Date.now(),
          });

      for (const client of wss.clients) {
        if (client.readyState !== WebSocket.OPEN) continue;
        if (options.verifyClient && !authenticatedClients.has(client)) continue;
        // Avoid echoing optimistic web edits back to the sender socket
        if (meta.origin && client === meta.origin) continue;
        client.send(payload);
      }
    });

    wss.on("connection", (ws, req) => {
      const initSocket = () => {
        if (ws.readyState !== WebSocket.OPEN) return;
        authenticatedClients.add(ws);
        ws.send(
          JSON.stringify({
            type: "state",
            source: "init",
            project: store.get(),
            timestamp: Date.now(),
          })
        );

        ws.on("message", (raw) => {
          try {
            const parsed = ClientActionSchema.safeParse(JSON.parse(raw.toString()));
            if (!parsed.success) {
              ws.send(
                JSON.stringify({
                  type: "error",
                  message: `Invalid action: ${parsed.error.issues[0]?.message ?? "schema mismatch"}`,
                })
              );
              return;
            }
            applyClientAction(store, parsed.data, ws);
          } catch (err) {
            ws.send(
              JSON.stringify({
                type: "error",
                message: err instanceof Error ? err.message : String(err),
              })
            );
          }
        });
      };

      if (!options.verifyClient) {
        initSocket();
        return;
      }

      Promise.resolve(options.verifyClient(req))
        .then((ok) => {
          if (!ok) {
            ws.close(4401, "Unauthorized");
            return;
          }
          initSocket();
        })
        .catch(() => {
          ws.close(4401, "Unauthorized");
        });
    });

    wss.on("error", (err) => {
      console.error(`[MOCHI WS] Server error on port ${port}:`, err.message);
    });

    console.error(`[MOCHI WS] Live canvas sync listening on ws://localhost:${port}`);
    return wss;
  } catch (err) {
    console.error(
      `[MOCHI WS] Could not start WebSocket hub on port ${port}:`,
      err instanceof Error ? err.message : String(err)
    );
    return null;
  }
}

export function applyClientAction(
  store: ProjectStore,
  action: ClientAction,
  origin?: unknown
): void {
  switch (action.type) {
    case "replace_project": {
      const expectedPixels = action.project.width * action.project.height;
      for (const frame of action.project.frames) {
        for (const layer of frame.layers) {
          if (layer.pixels.length !== expectedPixels) {
            throw new Error(
              `Layer "${layer.name}" has ${layer.pixels.length} pixels, expected ${expectedPixels}`
            );
          }
        }
      }
      store.replace(action.project as SpriteProject, "web", origin);
      break;
    }
    case "create_project":
      store.replace(
        createProject(
          action.name || "untitled_sprite",
          action.width,
          action.height,
          action.palette ?? DEFAULT_PALETTE,
          ["base", "outline", "shading"]
        ),
        "web",
        origin
      );
      break;
    case "set_pixels":
      store.mutate(
        (p) => setPixels(p, action.frame, action.layer, action.pixels),
        "web",
        {
          origin,
          deltaPixels: { frame: action.frame, layer: action.layer, pixels: action.pixels },
        }
      );
      break;
    case "flood_fill":
      store.mutate(
        (p) => floodFill(p, action.frame, action.layer, action.x, action.y, action.color),
        "web",
        { origin }
      );
      break;
    case "add_frame":
      store.mutate((p) => addFrame(p, action.durationMs), "web", { origin });
      break;
    case "duplicate_frame":
      store.mutate((p) => duplicateFrame(p, action.sourceFrame), "web", { origin });
      break;
    case "delete_frame":
      store.mutate((p) => deleteFrame(p, action.frame), "web", { origin });
      break;
    case "set_frame_duration":
      store.mutate((p) => setFrameDuration(p, action.frame, action.durationMs), "web", { origin });
      break;
    case "add_layer":
      store.mutate((p) => addLayer(p, action.name), "web", { origin });
      break;
    case "set_layer_visibility":
      store.mutate(
        (p) => setLayerVisibility(p, action.frame, action.layer, action.visible),
        "web",
        { origin }
      );
      break;
    case "set_layer_props":
      store.mutate(
        (p) =>
          setLayerProps(p, action.frame, action.layer, {
            visible: action.visible,
            opacity: action.opacity,
            blendMode: action.blendMode,
            alphaLock: action.alphaLock,
          }),
        "web",
        { origin }
      );
      break;
    case "delete_layer":
      store.mutate((p) => deleteLayer(p, action.layer), "web", { origin });
      break;
    case "move_layer":
      store.mutate((p) => moveLayer(p, action.layer, action.direction), "web", { origin });
      break;
    case "merge_layer_down":
      store.mutate((p) => mergeLayerDown(p, action.frame, action.layer), "web", { origin });
      break;
    case "clear_layer":
      store.mutate((p) => clearLayer(p, action.frame, action.layer), "web", { origin });
      break;
    case "shift_layer":
      store.mutate(
        (p) => shiftLayer(p, action.frame, action.layer, action.dx, action.dy),
        "web",
        { origin }
      );
      break;
  }
}
