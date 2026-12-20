import React, { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  AuthScreen,
  MenuScreen,
  PixelMochiLogo,
  type AuthUser,
  type SavedProjectSummary,
} from "./AuthAndMenu";
import {
  DEFAULT_PALETTE,
  addFrame,
  addLayer,
  applySymmetry,
  bresenhamLine,
  buildAutoOutlinePlots,
  buildClearRegionPlots,
  buildPasteRegionPlots,
  buildReplaceColorPlots,
  clearLayer,
  compositeFrame,
  createProject,
  deleteFrame,
  deleteLayer,
  duplicateFrame,
  exportSpriteSheet,
  extractRegion,
  filterPixelPerfect,
  flipPixelBuffer,
  floodFill,
  getShapePixels,
  mergeLayerDown,
  moveLayer,
  parseHexColor,
  passesDither,
  renderFrameRgba,
  rotatePixelBuffer90,
  setLayerProps,
  setLayerVisibility,
  setPixels,
  shadeHexColor,
  shiftLayer,
  stampBrushPoints,
  type BlendMode,
  type BrushTip,
  type DitherMode,
  type Frame,
  type PixelBuffer,
  type PixelPlot,
  type SelectionRect,
  type SpriteProject,
} from "@mochi/engine";

type Tool =
  | "pencil"
  | "eraser"
  | "shading"
  | "bucket"
  | "replace"
  | "line"
  | "rect"
  | "ellipse"
  | "marquee"
  | "eyedropper"
  | "hand";
type MenuId = "file" | "edit" | "view" | null;

const MIN_ZOOM = 1;
const MAX_ZOOM = 48;

function resolveEndpoints(): { wsUrl: string; apiBase: string } {
  const env = (import.meta as unknown as { env?: Record<string, string> }).env;
  const envWs = env?.VITE_MOCHI_WS_URL;
  const envApi = env?.VITE_MOCHI_API_URL;
  if (envWs || envApi) {
    const wsUrl =
      envWs || (envApi ? envApi.replace(/^http:/, "ws:").replace(/^https:/, "wss:") : "ws://localhost:4173");
    const apiBase =
      envApi || wsUrl.replace(/^ws:/, "http:").replace(/^wss:/, "https:");
    return { wsUrl, apiBase };
  }
  // Vite dev server runs on 5173 while the MOCHI hub runs on 4173
  if (window.location.port === "5173") {
    return { wsUrl: "ws://localhost:4173", apiBase: "http://localhost:4173" };
  }
  // Self-hosted single-origin deployment (Docker / reverse proxy)
  const wsProto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return {
    wsUrl: `${wsProto}//${window.location.host}`,
    apiBase: "",
  };
}

const { wsUrl: WS_URL, apiBase: API_BASE } = resolveEndpoints();

const TOKEN_KEY = "mochi_auth_token";

const MAX_UNDO = 50;

function fitBox(w: number, h: number, maxW: number, maxH: number): { width: number; height: number } {
  const scale = Math.min(maxW / w, maxH / h);
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

function cloneFrame(frame: Frame): Frame {
  return {
    ...frame,
    layers: frame.layers.map((l) => ({
      ...l,
      pixels: [...l.pixels],
    })),
  };
}

function cloneProject(project: SpriteProject): SpriteProject {
  return {
    ...project,
    palette: [...project.palette],
    frames: project.frames.map(cloneFrame),
  };
}

function cloneWithMutatedFrame(
  project: SpriteProject,
  frameIndex: number,
  mutator: (p: SpriteProject) => void
): SpriteProject {
  const nextFrames = project.frames.slice();
  if (nextFrames[frameIndex]) {
    nextFrames[frameIndex] = cloneFrame(nextFrames[frameIndex]);
  }
  const next: SpriteProject = {
    ...project,
    palette: [...project.palette],
    frames: nextFrames,
  };
  mutator(next);
  return next;
}

/* Consistent 14x14 UI icon set (1.75px stroke) */
function Icon({
  name,
}: {
  name:
    | "play"
    | "pause"
    | "left"
    | "up"
    | "down"
    | "right"
    | "copy"
    | "plus"
    | "trash"
    | "chevron";
}) {
  const props = {
    width: 14,
    height: 14,
    viewBox: "0 0 16 16",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (name) {
    case "play":
      return (
        <svg {...props}>
          <polygon points="4,2.5 13,8 4,13.5" fill="currentColor" stroke="none" />
        </svg>
      );
    case "pause":
      return (
        <svg {...props}>
          <rect x="3.5" y="2.5" width="3" height="11" rx="0.75" fill="currentColor" stroke="none" />
          <rect x="9.5" y="2.5" width="3" height="11" rx="0.75" fill="currentColor" stroke="none" />
        </svg>
      );
    case "left":
      return (
        <svg {...props}>
          <path d="M10 3.5L5.5 8l4.5 4.5" />
        </svg>
      );
    case "right":
      return (
        <svg {...props}>
          <path d="M6 3.5L10.5 8 6 12.5" />
        </svg>
      );
    case "up":
      return (
        <svg {...props}>
          <path d="M3.5 10L8 5.5l4.5 4.5" />
        </svg>
      );
    case "down":
      return (
        <svg {...props}>
          <path d="M3.5 6L8 10.5 12.5 6" />
        </svg>
      );
    case "copy":
      return (
        <svg {...props}>
          <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
          <path d="M3.5 10.5H3A1.5 1.5 0 0 1 1.5 9V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5" />
        </svg>
      );
    case "plus":
      return (
        <svg {...props}>
          <path d="M8 3v10M3 8h10" />
        </svg>
      );
    case "trash":
      return (
        <svg {...props}>
          <path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 8.5h5.6l.7-8.5" />
        </svg>
      );
    case "chevron":
      return (
        <svg {...props} width={11} height={11}>
          <path d="M4 6l4 4 4-4" />
        </svg>
      );
  }
}

const FrameThumbnail = memo(function FrameThumbnail({
  frame,
  width,
  height,
  frameIndex,
  selected,
  onSelect,
}: {
  frame: Frame;
  width: number;
  height: number;
  frameIndex: number;
  selected: boolean;
  onSelect: (idx: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const box = fitBox(width, height, 56, 40);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const rgba = compositeFrame({ name: "", width, height, palette: [], frames: [frame] }, 0);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  }, [frame, width, height]);

  return (
    <button
      type="button"
      className={`frame-card ${selected ? "selected" : ""}`}
      onClick={() => onSelect(frameIndex)}
      aria-label={`Select frame ${frameIndex + 1}`}
    >
      <div className="frame-thumb-stage">
        <canvas
          ref={ref}
          className="frame-thumb"
          style={{ width: box.width, height: box.height }}
        />
      </div>
      <span className="frame-label tabular">#{frameIndex}</span>
    </button>
  );
});

export default function App() {
  const [screen, setScreen] = useState<"login" | "signup" | "menu" | "studio">("signup");
  const [isFirstSetup, setIsFirstSetup] = useState(true);
  const [allowSignup, setAllowSignup] = useState(true);
  const [wsStatus, setWsStatus] = useState<"connected" | "connecting" | "offline">("offline");
  const [mcpActive, setMcpActive] = useState(false);
  const mcpPulseTimerRef = useRef<number | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(() =>
    window.localStorage.getItem(TOKEN_KEY)
  );
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [savedProjects, setSavedProjects] = useState<SavedProjectSummary[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [currentProjectId, setCurrentProjectId] = useState<number | null>(null);
  const [saveLabel, setSaveLabel] = useState<string>("Save");

  const [project, setProject] = useState<SpriteProject>(() =>
    createProject("mochi_sprite", 16, 16, DEFAULT_PALETTE, ["base", "outline", "shading"])
  );
  const [undoStack, setUndoStack] = useState<SpriteProject[]>([]);
  const [redoStack, setRedoStack] = useState<SpriteProject[]>([]);
  const [activeFrame, setActiveFrame] = useState(0);
  const [activeLayer, setActiveLayer] = useState("base");
  const [tool, setTool] = useState<Tool>("pencil");
  const prevDrawToolRef = useRef<Tool>("pencil");
  const [brushSize, setBrushSize] = useState(1);
  const [brushTip, setBrushTip] = useState<BrushTip>("circle");
  const [pixelPerfect, setPixelPerfect] = useState(true);
  const [replaceAllFrames, setReplaceAllFrames] = useState(false);
  const [tileGridSize, setTileGridSize] = useState<0 | 8 | 16>(0);
  const [symX, setSymX] = useState(false);
  const [symY, setSymY] = useState(false);
  const [ditherMode, setDitherMode] = useState<DitherMode>("none");
  const [shapeFilled, setShapeFilled] = useState(false);
  const [shadeMode, setShadeMode] = useState<"lighten" | "darken">("lighten");
  const [selection, setSelection] = useState<SelectionRect | null>(null);
  const [floating, setFloating] = useState<{ x: number; y: number; buffer: PixelBuffer } | null>(
    null
  );
  const clipboardRef = useRef<PixelBuffer | null>(null);
  const [hoverCell, setHoverCell] = useState<{ x: number; y: number } | null>(null);
  const [pixelPerfectDraft, setPixelPerfectDraft] = useState<{ x: number; y: number }[] | null>(
    null
  );
  const ppRawPathRef = useRef<{ x: number; y: number }[]>([]);
  const [shapeDraft, setShapeDraft] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);
  const marqueeDragRef = useRef<
    | { mode: "select"; x0: number; y0: number }
    | { mode: "move"; startX: number; startY: number; origX: number; origY: number }
    | null
  >(null);
  const shadedThisStrokeRef = useRef<Set<number>>(new Set());
  const [color, setColor] = useState(DEFAULT_PALETTE[3]);
  const [zoom, setZoom] = useState(12);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [onionSkin, setOnionSkin] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [fpsOverride, setFpsOverride] = useState<number | null>(null);
  const [mobilePanel, setMobilePanel] = useState<"tools" | "layers">("tools");
  const [openMenu, setOpenMenu] = useState<MenuId>(null);
  const [panels, setPanels] = useState({
    top: true,
    bottom: true,
    left: true,
    right: true,
  });

  const togglePanel = useCallback((side: "top" | "bottom" | "left" | "right") => {
    setPanels((prev) => ({ ...prev, [side]: !prev[side] }));
  }, []);

  const toggleAllPanels = useCallback(() => {
    setPanels((prev) => {
      const anyOpen = prev.top || prev.bottom || prev.left || prev.right;
      const next = !anyOpen;
      return { top: next, bottom: next, left: next, right: next };
    });
  }, []);

  const wsRef = useRef<WebSocket | null>(null);
  const viewportRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const menuBarRef = useRef<HTMLDivElement>(null);
  const drawingRef = useRef(false);
  const lastCellRef = useRef<{ x: number; y: number } | null>(null);
  const pendingPixelsRef = useRef<PixelPlot[]>([]);
  const rafFlushRef = useRef<number | null>(null);
  const strokeTargetRef = useRef<{ frame: number; layer: string }>({ frame: 0, layer: "base" });
  const panStartRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number } | null>(
    null
  );
  const spaceDraggedRef = useRef(false);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  zoomRef.current = zoom;
  panRef.current = pan;

  const fetchSavedProjects = useCallback(async (token: string) => {
    setLoadingProjects(true);
    try {
      const res = await fetch(`${API_BASE}/api/projects`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { projects: SavedProjectSummary[] };
        setSavedProjects(data.projects || []);
      }
    } catch {
      // ignore offline error
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  // Verify existing session token on mount, or check first-setup status -> signup vs login
  useEffect(() => {
    let cancelled = false;

    const checkFirstSetup = () => {
      fetch(`${API_BASE}/api/auth/setup-status`)
        .then((r) => (r.ok ? r.json() : { hasUsers: false, allowSignup: true }))
        .then((data: { hasUsers?: boolean; allowSignup?: boolean }) => {
          if (cancelled) return;
          const first = !data.hasUsers;
          setIsFirstSetup(first);
          setAllowSignup(data.allowSignup !== false);
          setScreen(first ? "signup" : "login");
        })
        .catch(() => {
          if (!cancelled) {
            setIsFirstSetup(true);
            setAllowSignup(true);
            setScreen("signup");
          }
        });
    };

    if (!authToken) {
      checkFirstSetup();
      return () => {
        cancelled = true;
      };
    }

    fetch(`${API_BASE}/api/auth/me`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("Invalid session");
        const data = (await res.json()) as { user: AuthUser };
        if (cancelled) return;
        setAuthUser(data.user);
        setIsFirstSetup(false);
        setScreen("menu");
        fetchSavedProjects(authToken);
      })
      .catch(() => {
        if (cancelled) return;
        window.localStorage.removeItem(TOKEN_KEY);
        setAuthToken(null);
        setAuthUser(null);
        checkFirstSetup();
      });
    return () => {
      cancelled = true;
    };
  }, [authToken, fetchSavedProjects]);

  const handleAuthSuccess = useCallback(
    (token: string, user: AuthUser) => {
      window.localStorage.setItem(TOKEN_KEY, token);
      setAuthToken(token);
      setAuthUser(user);
      setIsFirstSetup(false);
      setScreen("menu");
      fetchSavedProjects(token);
    },
    [fetchSavedProjects]
  );

  const handleLogout = useCallback(() => {
    window.localStorage.removeItem(TOKEN_KEY);
    setAuthToken(null);
    setAuthUser(null);
    setSavedProjects([]);
    setCurrentProjectId(null);
    setScreen("login");
  }, []);

  const handleSaveToDb = useCallback(async () => {
    if (!authToken) return;
    setSaveLabel("Saving...");
    try {
      const res = await fetch(`${API_BASE}/api/projects`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          id: currentProjectId ?? undefined,
          project,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { project: { id: number } };
        setCurrentProjectId(data.project.id);
        setSaveLabel("Saved!");
        fetchSavedProjects(authToken);
        window.setTimeout(() => setSaveLabel("Save"), 1400);
        return;
      }
      setSaveLabel("Error");
      window.setTimeout(() => setSaveLabel("Save"), 1600);
    } catch {
      setSaveLabel("Offline");
      window.setTimeout(() => setSaveLabel("Save"), 1600);
    }
  }, [authToken, currentProjectId, project, fetchSavedProjects]);

  const handleOpenSaved = useCallback(
    async (id: number) => {
      if (!authToken) return;
      try {
        const res = await fetch(`${API_BASE}/api/projects/${id}`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { id: number; project: SpriteProject };
        setProject(data.project);
        setCurrentProjectId(data.id);
        setActiveFrame(0);
        setActiveLayer(data.project.frames[0]?.layers[0]?.name ?? "base");
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "replace_project", project: data.project }));
        }
        setScreen("studio");
      } catch {
        // ignore
      }
    },
    [authToken]
  );

  const handleDeleteSaved = useCallback(
    async (id: number) => {
      if (!authToken) return;
      try {
        await fetch(`${API_BASE}/api/projects/${id}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (currentProjectId === id) setCurrentProjectId(null);
        fetchSavedProjects(authToken);
      } catch {
        // ignore
      }
    },
    [authToken, currentProjectId, fetchSavedProjects]
  );

  // Close open dropdown menu on outside click or Escape
  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  // Clamp activeFrame & activeLayer whenever project changes
  useEffect(() => {
    if (activeFrame >= project.frames.length) {
      setActiveFrame(Math.max(0, project.frames.length - 1));
    }
    const frame = project.frames[Math.min(activeFrame, project.frames.length - 1)];
    if (frame && !frame.layers.some((l) => l.name === activeLayer)) {
      setActiveLayer(frame.layers[0]?.name ?? "base");
    }
  }, [project, activeFrame, activeLayer]);

  // Authenticated WebSocket live sync with MOCHI MCP server (full state + delta_pixels)
  useEffect(() => {
    if (!authToken) {
      setWsStatus("offline");
      return;
    }
    let closed = false;
    let retryTimer: number | undefined;

    const connect = () => {
      if (closed) return;
      setWsStatus("connecting");
      const sep = WS_URL.includes("?") ? "&" : "?";
      const ws = new WebSocket(`${WS_URL}${sep}token=${encodeURIComponent(authToken)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!closed) setWsStatus("connected");
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.source === "mcp") {
            setMcpActive(true);
            if (mcpPulseTimerRef.current) window.clearTimeout(mcpPulseTimerRef.current);
            mcpPulseTimerRef.current = window.setTimeout(() => setMcpActive(false), 1800);
          }
          if (msg.type === "state" && msg.project) {
            setProject(msg.project);
          } else if (msg.type === "delta_pixels" && Array.isArray(msg.pixels)) {
            setProject((prev) =>
              cloneWithMutatedFrame(prev, msg.frame, (p) => {
                setPixels(p, msg.frame, msg.layer, msg.pixels);
                if (Array.isArray(msg.palette)) p.palette = msg.palette;
              })
            );
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = (ev) => {
        wsRef.current = null;
        if (!closed) {
          setWsStatus("offline");
          // Don't hammer reconnect if server explicitly rejected auth
          if (ev.code !== 4401) {
            retryTimer = window.setTimeout(connect, 2000);
          }
        }
      };

      ws.onerror = () => ws.close();
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      if (mcpPulseTimerRef.current) window.clearTimeout(mcpPulseTimerRef.current);
      wsRef.current?.close();
    };
  }, [authToken]);

  // Playback loop honoring per-frame durationMs unless FPS is overridden
  useEffect(() => {
    if (!isPlaying || project.frames.length <= 1) return;
    const safeIdx = Math.min(activeFrame, project.frames.length - 1);
    const delayMs =
      fpsOverride !== null
        ? Math.max(25, Math.round(1000 / fpsOverride))
        : Math.max(25, project.frames[safeIdx]?.durationMs ?? 120);

    const timer = window.setTimeout(() => {
      setActiveFrame((prev) => (prev + 1) % project.frames.length);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [isPlaying, activeFrame, fpsOverride, project.frames]);

  // Fit & center sprite inside viewport
  const fitToView = useCallback((w: number, h: number) => {
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const pad = 72;
    const rawFit = Math.min((rect.width - pad) / w, (rect.height - pad) / h);
    const nextZoom = Math.max(MIN_ZOOM, Math.min(28, Math.floor(rawFit * 2) / 2 || 1));
    setZoom(nextZoom);
    setPan({
      x: Math.round((rect.width - w * nextZoom) / 2),
      y: Math.round((rect.height - h * nextZoom) / 2),
    });
  }, []);

  // Auto-center & fit whenever canvas dimensions change or entering studio
  useEffect(() => {
    if (screen === "studio") {
      fitToView(project.width, project.height);
    }
  }, [screen, project.width, project.height, fitToView]);

  // Smooth zoom anchored around a viewport point (default: viewport center)
  const zoomAtPoint = useCallback((nextZoomRaw: number, clientX?: number, clientY?: number) => {
    const vp = viewportRef.current;
    const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoomRaw));
    if (!vp) {
      setZoom(nextZoom);
      return;
    }
    const rect = vp.getBoundingClientRect();
    const mx = clientX !== undefined ? clientX - rect.left : rect.width / 2;
    const my = clientY !== undefined ? clientY - rect.top : rect.height / 2;
    const curZoom = zoomRef.current;
    const curPan = panRef.current;
    const worldX = (mx - curPan.x) / curZoom;
    const worldY = (my - curPan.y) / curZoom;
    setZoom(nextZoom);
    setPan({
      x: mx - worldX * nextZoom,
      y: my - worldY * nextZoom,
    });
  }, []);

  // Non-passive wheel listener: 2-finger scroll pans; pinch (ctrlKey) or Cmd/Ctrl+scroll zooms
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * 0.008);
        zoomAtPoint(zoomRef.current * factor, e.clientX, e.clientY);
      } else {
        setPan((prev) => ({
          x: prev.x - e.deltaX,
          y: prev.y - e.deltaY,
        }));
      }
    };
    vp.addEventListener("wheel", onWheel, { passive: false });
    return () => vp.removeEventListener("wheel", onWheel);
  }, [zoomAtPoint]);

  // Render main canvas at native 1x resolution (GPU-scaled via CSS for 60fps pan & zoom) + live preview
  useEffect(() => {
    const safeFrame = Math.min(activeFrame, project.frames.length - 1);
    const canvas = canvasRef.current;
    if (canvas) {
      const { width, height, rgba } = renderFrameRgba(project, safeFrame, {
        scale: 1,
        checkerboard: true,
        grid: false,
        onionSkin: onionSkin && !isPlaying,
      });
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
      }
    }

    const preview = previewRef.current;
    if (preview) {
      preview.width = project.width;
      preview.height = project.height;
      const pctx = preview.getContext("2d");
      if (pctx) {
        const rgba = compositeFrame(project, safeFrame);
        pctx.putImageData(
          new ImageData(new Uint8ClampedArray(rgba), project.width, project.height),
          0,
          0
        );
      }
    }
  }, [project, activeFrame, onionSkin, isPlaying]);

  const pushUndo = useCallback((snapshot: SpriteProject) => {
    setUndoStack((prev) => [...prev.slice(-(MAX_UNDO - 1)), cloneProject(snapshot)]);
    setRedoStack([]);
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "replace_project", project: restored }));
      }
      setProject((cur) => {
        setRedoStack((r) => [...r.slice(-(MAX_UNDO - 1)), cloneProject(cur)]);
        return restored;
      });
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const restored = prev[prev.length - 1];
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: "replace_project", project: restored }));
      }
      setProject((cur) => {
        setUndoStack((u) => [...u.slice(-(MAX_UNDO - 1)), cloneProject(cur)]);
        return restored;
      });
      return prev.slice(0, -1);
    });
  }, []);

  const applyPixelBatch = useCallback(
    (frame: number, layer: string, pixels: PixelPlot[], recordUndo = true) => {
      if (pixels.length === 0) return;
      if (recordUndo) {
        setProject((cur) => {
          pushUndo(cur);
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: "set_pixels", frame, layer, pixels }));
          }
          return cloneWithMutatedFrame(cur, frame, (p) => setPixels(p, frame, layer, pixels));
        });
      } else {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: "set_pixels", frame, layer, pixels }));
        }
        setProject((cur) =>
          cloneWithMutatedFrame(cur, frame, (p) => setPixels(p, frame, layer, pixels))
        );
      }
    },
    [pushUndo]
  );

  // Commit floating selection back onto the active layer
  const commitFloating = useCallback(() => {
    if (!floating) return;
    const safeIdx = Math.min(activeFrame, project.frames.length - 1);
    const plots = buildPasteRegionPlots(
      floating.buffer,
      floating.x,
      floating.y,
      project.width,
      project.height,
      true
    );
    applyPixelBatch(safeIdx, activeLayer, plots, false);
    setFloating(null);
  }, [floating, activeFrame, activeLayer, project.frames.length, project.width, project.height, applyPixelBatch]);

  const handleCopySelection = useCallback(
    (cut = false) => {
      const safeIdx = Math.min(activeFrame, project.frames.length - 1);
      if (floating) {
        clipboardRef.current = {
          w: floating.buffer.w,
          h: floating.buffer.h,
          pixels: [...floating.buffer.pixels],
        };
        if (cut) {
          setFloating(null);
          setSelection(null);
        }
        return;
      }
      if (!selection) return;
      const layer = project.frames[safeIdx]?.layers.find((l) => l.name === activeLayer);
      if (!layer) return;
      clipboardRef.current = extractRegion(layer, project.width, project.height, selection);
      if (cut) {
        const clears = buildClearRegionPlots(selection, project.width, project.height);
        applyPixelBatch(safeIdx, activeLayer, clears, true);
        setSelection(null);
      }
    },
    [floating, selection, project, activeFrame, activeLayer, applyPixelBatch]
  );

  const handlePasteSelection = useCallback(() => {
    const clip = clipboardRef.current;
    if (!clip) return;
    if (floating) commitFloating();
    pushUndo(project);
    const destX = selection ? selection.x : Math.max(0, Math.floor((project.width - clip.w) / 2));
    const destY = selection ? selection.y : Math.max(0, Math.floor((project.height - clip.h) / 2));
    setTool("marquee");
    setSelection({ x: destX, y: destY, w: clip.w, h: clip.h });
    setFloating({
      x: destX,
      y: destY,
      buffer: { w: clip.w, h: clip.h, pixels: [...clip.pixels] },
    });
  }, [floating, commitFloating, pushUndo, project, selection]);

  const handleDeleteSelection = useCallback(() => {
    if (floating) {
      setFloating(null);
      setSelection(null);
      return;
    }
    if (!selection) return;
    const safeIdx = Math.min(activeFrame, project.frames.length - 1);
    const clears = buildClearRegionPlots(selection, project.width, project.height);
    applyPixelBatch(safeIdx, activeLayer, clears, true);
  }, [floating, selection, activeFrame, activeLayer, project.frames.length, project.width, project.height, applyPixelBatch]);

  const handleTransform = useCallback(
    (op: "flip_h" | "flip_v" | "rotate_cw") => {
      if (floating) {
        const nextBuf =
          op === "flip_h"
            ? flipPixelBuffer(floating.buffer, "h")
            : op === "flip_v"
              ? flipPixelBuffer(floating.buffer, "v")
              : rotatePixelBuffer90(floating.buffer, "cw");
        setFloating({ x: floating.x, y: floating.y, buffer: nextBuf });
        setSelection({ x: floating.x, y: floating.y, w: nextBuf.w, h: nextBuf.h });
        return;
      }
      const safeIdx = Math.min(activeFrame, project.frames.length - 1);
      const layer = project.frames[safeIdx]?.layers.find((l) => l.name === activeLayer);
      if (!layer) return;
      const rect: SelectionRect = selection ?? {
        x: 0,
        y: 0,
        w: project.width,
        h: project.height,
      };
      const buf = extractRegion(layer, project.width, project.height, rect);
      const nextBuf =
        op === "flip_h"
          ? flipPixelBuffer(buf, "h")
          : op === "flip_v"
            ? flipPixelBuffer(buf, "v")
            : rotatePixelBuffer90(buf, "cw");
      const clears = buildClearRegionPlots(rect, project.width, project.height);
      const destX =
        op === "rotate_cw"
          ? Math.max(0, Math.min(project.width - nextBuf.w, rect.x + Math.floor((rect.w - nextBuf.w) / 2)))
          : rect.x;
      const destY =
        op === "rotate_cw"
          ? Math.max(0, Math.min(project.height - nextBuf.h, rect.y + Math.floor((rect.h - nextBuf.h) / 2)))
          : rect.y;
      const pastes = buildPasteRegionPlots(nextBuf, destX, destY, project.width, project.height, false);
      applyPixelBatch(safeIdx, activeLayer, [...clears, ...pastes], true);
      if (selection) {
        setSelection({ x: destX, y: destY, w: nextBuf.w, h: nextBuf.h });
      }
    },
    [floating, selection, project, activeFrame, activeLayer, applyPixelBatch]
  );

  // Compute preview points for current shape draft
  const getDraftPoints = useCallback(
    (draft: { x0: number; y0: number; x1: number; y1: number }, activeTool: Tool) => {
      const shapeType =
        activeTool === "line"
          ? "line"
          : activeTool === "rect"
            ? shapeFilled
              ? "filled_rect"
              : "rect"
            : shapeFilled
              ? "filled_ellipse"
              : "ellipse";
      let pts = getShapePixels(shapeType, draft.x0, draft.y0, draft.x1, draft.y1);
      if (activeTool === "line" && brushSize > 1) {
        pts = stampBrushPoints(pts, brushSize, brushTip, project.width, project.height);
      }
      pts = applySymmetry(pts, project.width, project.height, symX, symY);
      if (ditherMode !== "none") {
        pts = pts.filter((p) => passesDither(p.x, p.y, ditherMode));
      }
      return pts;
    },
    [shapeFilled, brushSize, brushTip, project.width, project.height, symX, symY, ditherMode]
  );

  // Render live overlay canvas (floating selection, shape preview ghost, or brush cursor preview)
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    overlay.width = project.width;
    overlay.height = project.height;
    const ctx = overlay.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, project.width, project.height);

    // 1. Floating selection pixels
    if (floating) {
      for (let dy = 0; dy < floating.buffer.h; dy++) {
        for (let dx = 0; dx < floating.buffer.w; dx++) {
          const hex = floating.buffer.pixels[dy * floating.buffer.w + dx];
          if (!hex) continue;
          const x = floating.x + dx;
          const y = floating.y + dy;
          if (x < 0 || x >= project.width || y < 0 || y >= project.height) continue;
          ctx.fillStyle = hex;
          ctx.fillRect(x, y, 1, 1);
        }
      }
      return;
    }

    // 2. Live Pixel-Perfect stroke preview (jaggy-free 1px curves)
    if (pixelPerfectDraft && pixelPerfectDraft.length > 0) {
      const pts = applySymmetry(pixelPerfectDraft, project.width, project.height, symX, symY);
      const rgba = parseHexColor(color);
      ctx.fillStyle = `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, ${rgba.a / 255})`;
      for (const p of pts) {
        ctx.fillRect(p.x, p.y, 1, 1);
      }
      return;
    }

    // 3. Live shape draft preview
    if (shapeDraft && (tool === "line" || tool === "rect" || tool === "ellipse")) {
      const pts = getDraftPoints(shapeDraft, tool);
      const rgba = parseHexColor(color);
      ctx.fillStyle = `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, 0.78)`;
      for (const p of pts) {
        ctx.fillRect(p.x, p.y, 1, 1);
      }
      return;
    }

    // 4. Hover brush footprint preview (with symmetry mirrors)
    if (hoverCell && !isPanning && !spacePressed && (tool === "pencil" || tool === "eraser" || tool === "shading")) {
      let pts = stampBrushPoints([hoverCell], brushSize, brushTip, project.width, project.height);
      pts = applySymmetry(pts, project.width, project.height, symX, symY);
      if (tool === "eraser") {
        ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
      } else if (tool === "shading") {
        ctx.fillStyle =
          shadeMode === "lighten" ? "rgba(255, 240, 180, 0.45)" : "rgba(40, 50, 120, 0.45)";
      } else {
        const rgba = parseHexColor(color);
        ctx.fillStyle = `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, 0.55)`;
      }
      for (const p of pts) {
        ctx.fillRect(p.x, p.y, 1, 1);
      }
    }
  }, [
    floating,
    pixelPerfectDraft,
    shapeDraft,
    hoverCell,
    tool,
    color,
    brushSize,
    brushTip,
    symX,
    symY,
    shadeMode,
    isPanning,
    spacePressed,
    project.width,
    project.height,
    getDraftPoints,
  ]);

  // Keyboard shortcuts
  useEffect(() => {
    if (screen !== "studio") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const meta = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (meta && key === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (meta && key === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (meta && key === "c") {
        if (selection || floating) {
          e.preventDefault();
          handleCopySelection(false);
        }
        return;
      }
      if (meta && key === "x") {
        if (selection || floating) {
          e.preventDefault();
          handleCopySelection(true);
        }
        return;
      }
      if (meta && key === "v") {
        if (clipboardRef.current) {
          e.preventDefault();
          handlePasteSelection();
        }
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (selection || floating) {
          e.preventDefault();
          handleDeleteSelection();
        }
        return;
      }
      if (e.key === "Escape") {
        if (floating) commitFloating();
        setSelection(null);
        setShapeDraft(null);
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        toggleAllPanels();
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        if (!e.repeat) {
          spaceDraggedRef.current = false;
          setSpacePressed(true);
        }
        return;
      }

      if (key === "b") setTool("pencil");
      else if (key === "e") setTool("eraser");
      else if (key === "s") setTool("shading");
      else if (key === "g") setTool("bucket");
      else if (key === "r") setTool("replace");
      else if (key === "l") setTool("line");
      else if (key === "u") setTool("rect");
      else if (key === "o") setTool("ellipse");
      else if (key === "m") setTool("marquee");
      else if (key === "i") {
        if (tool !== "eyedropper" && tool !== "hand") prevDrawToolRef.current = tool;
        setTool("eyedropper");
      } else if (key === "h") setTool("hand");
      else if (e.key === "[") setBrushSize((s) => Math.max(1, s - 1));
      else if (e.key === "]") setBrushSize((s) => Math.min(16, s + 1));
      else if (key === "0") fitToView(project.width, project.height);
      else if (key === "=" || key === "+") zoomAtPoint(zoomRef.current * 1.25);
      else if (key === "-") zoomAtPoint(zoomRef.current / 1.25);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " ") {
        setSpacePressed(false);
        if (
          !spaceDraggedRef.current &&
          !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
        ) {
          setIsPlaying((p) => !p);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [
    screen,
    handleUndo,
    handleRedo,
    handleCopySelection,
    handlePasteSelection,
    handleDeleteSelection,
    commitFloating,
    selection,
    floating,
    tool,
    fitToView,
    zoomAtPoint,
    toggleAllPanels,
    project.width,
    project.height,
  ]);

  const sendOrApply = (
    wsAction: Record<string, unknown>,
    localMutator: (p: SpriteProject) => void,
    singleFrameIndex?: number
  ) => {
    pushUndo(project);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(wsAction));
    }
    setProject((prev) => {
      if (singleFrameIndex !== undefined) {
        return cloneWithMutatedFrame(prev, singleFrameIndex, localMutator);
      }
      const next = cloneProject(prev);
      localMutator(next);
      return next;
    });
  };

  const flushPendingPixels = useCallback(() => {
    rafFlushRef.current = null;
    const batch = pendingPixelsRef.current;
    if (batch.length === 0) return;
    pendingPixelsRef.current = [];
    const { frame, layer } = strokeTargetRef.current;

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "set_pixels", frame, layer, pixels: batch }));
    }
    setProject((prev) =>
      cloneWithMutatedFrame(prev, frame, (p) => setPixels(p, frame, layer, batch))
    );
  }, []);

  const queueStroke = (
    from: { x: number; y: number },
    to: { x: number; y: number },
    shiftHeld = false
  ) => {
    const linePts = bresenhamLine(from.x, from.y, to.x, to.y);
    let pts = stampBrushPoints(linePts, brushSize, brushTip, project.width, project.height);
    pts = applySymmetry(pts, project.width, project.height, symX, symY);

    if (tool === "pencil" && ditherMode !== "none") {
      pts = pts.filter((p) => passesDither(p.x, p.y, ditherMode));
    }

    strokeTargetRef.current = { frame: activeFrame, layer: activeLayer };

    if (tool === "shading") {
      const safeIdx = Math.min(activeFrame, project.frames.length - 1);
      const layer = project.frames[safeIdx]?.layers.find((l) => l.name === activeLayer);
      if (!layer) return;
      const effectiveMode = shiftHeld
        ? shadeMode === "lighten"
          ? "darken"
          : "lighten"
        : shadeMode;
      for (const pt of pts) {
        const idx = pt.y * project.width + pt.x;
        if (shadedThisStrokeRef.current.has(idx)) continue;
        const existing = layer.pixels[idx];
        if (!existing) continue;
        shadedThisStrokeRef.current.add(idx);
        pendingPixelsRef.current.push({
          x: pt.x,
          y: pt.y,
          color: shadeHexColor(existing, effectiveMode),
        });
      }
    } else {
      const plotColor = tool === "eraser" ? null : color;
      for (const pt of pts) {
        pendingPixelsRef.current.push({ x: pt.x, y: pt.y, color: plotColor });
      }
    }

    if (pendingPixelsRef.current.length > 0 && rafFlushRef.current === null) {
      rafFlushRef.current = window.requestAnimationFrame(flushPendingPixels);
    }
  };

  const getCellFromEvent = (e: React.PointerEvent<HTMLCanvasElement>, clamp = false) => {
    const rect = e.currentTarget.getBoundingClientRect();
    let x = Math.floor(((e.clientX - rect.left) / rect.width) * project.width);
    let y = Math.floor(((e.clientY - rect.top) / rect.height) * project.height);
    if (clamp) {
      x = Math.max(0, Math.min(project.width - 1, x));
      y = Math.max(0, Math.min(project.height - 1, y));
      return { x, y };
    }
    if (x < 0 || x >= project.width || y < 0 || y >= project.height) return null;
    return { x, y };
  };

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    // Pan with middle-click, right-click, Hand tool, Space+drag, or dragging empty canvas background
    const wantsPan =
      e.button === 1 ||
      e.button === 2 ||
      tool === "hand" ||
      spacePressed ||
      e.target === viewportRef.current;

    if (!wantsPan) return;
    e.preventDefault();
    if (spacePressed) spaceDraggedRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPanning(true);
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: panRef.current.x,
      panY: panRef.current.y,
    };
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const start = panStartRef.current;
    if (!start) return;
    if (spacePressed) spaceDraggedRef.current = true;
    setPan({
      x: start.panX + (e.clientX - start.clientX),
      y: start.panY + (e.clientY - start.clientY),
    });
  };

  const handleViewportPointerUp = () => {
    if (!panStartRef.current) return;
    panStartRef.current = null;
    setIsPanning(false);
  };

  const constrainEndPoint = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    activeTool: Tool,
    shiftHeld: boolean
  ) => {
    if (!shiftHeld) return { x1, y1 };
    const dx = x1 - x0;
    const dy = y1 - y0;
    if (activeTool === "line") {
      // Snap to nearest 45-degree angle
      const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      const dist = Math.hypot(dx, dy);
      return {
        x1: Math.round(x0 + Math.cos(angle) * dist),
        y1: Math.round(y0 + Math.sin(angle) * dist),
      };
    }
    // Constrain rect / ellipse to square / circle
    const size = Math.max(Math.abs(dx), Math.abs(dy));
    return {
      x1: x0 + (dx >= 0 ? size : -size),
      y1: y0 + (dy >= 0 ? size : -size),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Let middle/right-click, Hand tool, or Space+drag bubble to viewport for panning
    if (e.button !== 0 || tool === "hand" || spacePressed) return;
    e.stopPropagation();

    const cell = getCellFromEvent(e);
    if (!cell) return;
    e.currentTarget.setPointerCapture(e.pointerId);

    // If switching away from marquee with a floating selection, commit it first
    if (tool !== "marquee" && floating) {
      commitFloating();
    }

    if (tool === "eyedropper") {
      const rgba = compositeFrame(project, activeFrame);
      const idx = (cell.y * project.width + cell.x) * 4;
      if (rgba[idx + 3] > 0) {
        const hex =
          "#" +
          [rgba[idx], rgba[idx + 1], rgba[idx + 2]]
            .map((n) => n.toString(16).toUpperCase().padStart(2, "0"))
            .join("");
        setColor(hex);
        setTool(prevDrawToolRef.current);
      }
      return;
    }

    if (tool === "bucket") {
      const seeds = applySymmetry([cell], project.width, project.height, symX, symY);
      pushUndo(project);
      for (const seed of seeds) {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: "flood_fill",
              frame: activeFrame,
              layer: activeLayer,
              x: seed.x,
              y: seed.y,
              color,
            })
          );
        }
      }
      setProject((prev) =>
        cloneWithMutatedFrame(prev, activeFrame, (p) => {
          for (const seed of seeds) {
            floodFill(p, activeFrame, activeLayer, seed.x, seed.y, color);
          }
        })
      );
      return;
    }

    if (tool === "replace") {
      const safeIdx = Math.min(activeFrame, project.frames.length - 1);
      const layer = project.frames[safeIdx]?.layers.find((l) => l.name === activeLayer);
      const targetColor = layer?.pixels[cell.y * project.width + cell.x];
      if (!targetColor || targetColor.toUpperCase() === color.toUpperCase()) return;

      pushUndo(project);
      const targetFrames = replaceAllFrames
        ? project.frames.map((_, i) => i)
        : [safeIdx];

      for (const fi of targetFrames) {
        const l = project.frames[fi]?.layers.find((ly) => ly.name === activeLayer);
        if (!l) continue;
        const plots = buildReplaceColorPlots(l, project.width, project.height, targetColor, color);
        if (plots.length === 0) continue;
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({ type: "set_pixels", frame: fi, layer: activeLayer, pixels: plots })
          );
        }
      }
      setProject((prev) => {
        const next = cloneProject(prev);
        for (const fi of targetFrames) {
          const l = next.frames[fi]?.layers.find((ly) => ly.name === activeLayer);
          if (!l) continue;
          const plots = buildReplaceColorPlots(l, next.width, next.height, targetColor, color);
          if (plots.length > 0) setPixels(next, fi, activeLayer, plots);
        }
        return next;
      });
      return;
    }

    if (tool === "line" || tool === "rect" || tool === "ellipse") {
      setShapeDraft({ x0: cell.x, y0: cell.y, x1: cell.x, y1: cell.y });
      return;
    }

    if (tool === "marquee") {
      // Clicking inside existing selection lifts/moves it
      if (
        selection &&
        cell.x >= selection.x &&
        cell.x < selection.x + selection.w &&
        cell.y >= selection.y &&
        cell.y < selection.y + selection.h
      ) {
        if (!floating) {
          const safeIdx = Math.min(activeFrame, project.frames.length - 1);
          const layer = project.frames[safeIdx]?.layers.find((l) => l.name === activeLayer);
          if (layer) {
            const buf = extractRegion(layer, project.width, project.height, selection);
            const clears = buildClearRegionPlots(selection, project.width, project.height);
            applyPixelBatch(safeIdx, activeLayer, clears, true);
            setFloating({ x: selection.x, y: selection.y, buffer: buf });
          }
        }
        marqueeDragRef.current = {
          mode: "move",
          startX: cell.x,
          startY: cell.y,
          origX: selection.x,
          origY: selection.y,
        };
      } else {
        if (floating) commitFloating();
        setSelection({ x: cell.x, y: cell.y, w: 1, h: 1 });
        marqueeDragRef.current = { mode: "select", x0: cell.x, y0: cell.y };
      }
      return;
    }

    // Pixel-Perfect 1px pencil mode: accumulate jaggy-free path on overlay and commit cleanly on pointerUp
    if (tool === "pencil" && pixelPerfect && brushSize === 1 && ditherMode === "none") {
      drawingRef.current = true;
      lastCellRef.current = cell;
      ppRawPathRef.current = [cell];
      setPixelPerfectDraft([cell]);
      return;
    }

    // Pencil, Eraser, Shading
    pushUndo(project);
    shadedThisStrokeRef.current.clear();
    drawingRef.current = true;
    lastCellRef.current = cell;
    queueStroke(cell, cell, e.shiftKey);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rawCell = getCellFromEvent(e);
    setHoverCell(rawCell);

    if (shapeDraft && (tool === "line" || tool === "rect" || tool === "ellipse")) {
      const clamped = getCellFromEvent(e, true)!;
      const { x1, y1 } = constrainEndPoint(
        shapeDraft.x0,
        shapeDraft.y0,
        clamped.x,
        clamped.y,
        tool,
        e.shiftKey
      );
      setShapeDraft((prev) => (prev ? { ...prev, x1, y1 } : null));
      return;
    }

    if (marqueeDragRef.current && tool === "marquee") {
      const clamped = getCellFromEvent(e, true)!;
      if (marqueeDragRef.current.mode === "select") {
        const { x0, y0 } = marqueeDragRef.current;
        const x = Math.min(x0, clamped.x);
        const y = Math.min(y0, clamped.y);
        const w = Math.abs(clamped.x - x0) + 1;
        const h = Math.abs(clamped.y - y0) + 1;
        setSelection({ x, y, w, h });
      } else {
        const { startX, startY, origX, origY } = marqueeDragRef.current;
        const nx = origX + (clamped.x - startX);
        const ny = origY + (clamped.y - startY);
        setFloating((prev) => (prev ? { ...prev, x: nx, y: ny } : null));
        setSelection((prev) => (prev ? { ...prev, x: nx, y: ny } : null));
      }
      return;
    }

    if (!drawingRef.current || !rawCell) return;
    const prev = lastCellRef.current ?? rawCell;
    if (prev.x === rawCell.x && prev.y === rawCell.y) return;

    if (pixelPerfectDraft !== null) {
      const seg = bresenhamLine(prev.x, prev.y, rawCell.x, rawCell.y);
      for (let i = 1; i < seg.length; i++) {
        ppRawPathRef.current.push(seg[i]);
      }
      setPixelPerfectDraft(filterPixelPerfect(ppRawPathRef.current));
      lastCellRef.current = rawCell;
      return;
    }

    queueStroke(prev, rawCell, e.shiftKey);
    lastCellRef.current = rawCell;
  };

  const handlePointerUp = () => {
    if (pixelPerfectDraft !== null) {
      const pts = applySymmetry(pixelPerfectDraft, project.width, project.height, symX, symY);
      const plots: PixelPlot[] = pts.map((p) => ({ x: p.x, y: p.y, color }));
      applyPixelBatch(Math.min(activeFrame, project.frames.length - 1), activeLayer, plots, true);
      setPixelPerfectDraft(null);
      ppRawPathRef.current = [];
      drawingRef.current = false;
      lastCellRef.current = null;
      return;
    }

    if (shapeDraft && (tool === "line" || tool === "rect" || tool === "ellipse")) {
      const pts = getDraftPoints(shapeDraft, tool);
      const plots: PixelPlot[] = pts.map((p) => ({ x: p.x, y: p.y, color }));
      applyPixelBatch(Math.min(activeFrame, project.frames.length - 1), activeLayer, plots, true);
      setShapeDraft(null);
      return;
    }

    if (marqueeDragRef.current) {
      marqueeDragRef.current = null;
      return;
    }

    if (rafFlushRef.current !== null) {
      window.cancelAnimationFrame(rafFlushRef.current);
      flushPendingPixels();
    }
    drawingRef.current = false;
    lastCellRef.current = null;
    shadedThisStrokeRef.current.clear();
  };

  const handleSelectFrame = useCallback((idx: number) => {
    setIsPlaying(false);
    setActiveFrame(idx);
  }, []);

  const handleNewProject = (size: number, customName?: string, heightOverride?: number) => {
    const h = heightOverride ?? size;
    const name = customName || `sprite_${size}x${h}`;
    pushUndo(project);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "create_project", name, width: size, height: h }));
    }
    setProject(createProject(name, size, h, DEFAULT_PALETTE, ["base", "outline", "shading"]));
    setCurrentProjectId(null);
    setActiveFrame(0);
    setActiveLayer("base");
    setOpenMenu(null);
    setScreen("studio");
  };

  const handleExport = () => {
    const { png, metadata } = exportSpriteSheet(project, "horizontal");
    const pngBlob = new Blob([new Uint8Array(png)], { type: "image/png" });
    const pngUrl = URL.createObjectURL(pngBlob);
    const a = document.createElement("a");
    a.href = pngUrl;
    a.download = `${project.name}.png`;
    a.click();
    URL.revokeObjectURL(pngUrl);

    const jsonBlob = new Blob([JSON.stringify(metadata, null, 2)], { type: "application/json" });
    const jsonUrl = URL.createObjectURL(jsonBlob);
    const b = document.createElement("a");
    b.href = jsonUrl;
    b.download = `${project.name}.json`;
    b.click();
    URL.revokeObjectURL(jsonUrl);
    setOpenMenu(null);
  };

  const safeFrameIdx = Math.min(activeFrame, project.frames.length - 1);
  const currentFrame = project.frames[safeFrameIdx];
  const activeLayerObj = currentFrame?.layers.find((l) => l.name === activeLayer);
  const activeLayerIdx = currentFrame?.layers.findIndex((l) => l.name === activeLayer) ?? -1;
  const previewBox = fitBox(project.width, project.height, 118, 86);
  const effectiveFps =
    fpsOverride ?? Math.round(1000 / Math.max(10, currentFrame?.durationMs ?? 120));

  const hoveredHex = hoverCell
    ? activeLayerObj?.pixels[hoverCell.y * project.width + hoverCell.x] ?? null
    : null;

  const handleAutoOutline = (connectivity: 4 | 8) => {
    if (!activeLayerObj) return;
    const plots = buildAutoOutlinePlots(
      activeLayerObj,
      project.width,
      project.height,
      color,
      connectivity
    );
    if (plots.length === 0) return;
    applyPixelBatch(safeFrameIdx, activeLayer, plots, true);
  };

  if (screen === "login" || screen === "signup") {
    return (
      <AuthScreen
        mode={allowSignup ? screen : "login"}
        isFirstSetup={isFirstSetup}
        allowSignup={allowSignup}
        apiBase={API_BASE}
        onSwitchMode={setScreen}
        onSuccess={handleAuthSuccess}
      />
    );
  }

  if (screen === "menu" && authUser && authToken) {
    return (
      <MenuScreen
        user={authUser}
        apiBase={API_BASE}
        authToken={authToken}
        projects={savedProjects}
        currentProject={project}
        loading={loadingProjects}
        onResumeStudio={() => setScreen("studio")}
        onCreateNew={(name, w, h) => handleNewProject(w, name, h)}
        onOpenSaved={handleOpenSaved}
        onDeleteSaved={handleDeleteSaved}
        onTotpStatusChange={(enabled) =>
          setAuthUser((prev) => (prev ? { ...prev, totpEnabled: enabled } : prev))
        }
        onMcpTokenStatusChange={(hasMcpToken) =>
          setAuthUser((prev) => (prev ? { ...prev, hasMcpToken } : prev))
        }
        onLogout={handleLogout}
      />
    );
  }

  return (
    <div className={`studio ${!panels.top ? "hide-top" : ""} ${!panels.bottom ? "hide-bottom" : ""}`}>
      {/* Categorized Top Menu Bar */}
      {panels.top && (
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="brand brand-btn"
            title="Back to Studio Menu"
            onClick={() => {
              if (authToken) fetchSavedProjects(authToken);
              setScreen("menu");
            }}
          >
            <PixelMochiLogo size={30} />
            <span>MOCHI</span>
          </button>

          <nav className="menu-bar" ref={menuBarRef} aria-label="Studio menu">
            {/* File Menu */}
            <div className="menu-group">
              <button
                type="button"
                className={`menu-trigger ${openMenu === "file" ? "open" : ""}`}
                aria-expanded={openMenu === "file"}
                onClick={() => setOpenMenu((m) => (m === "file" ? null : "file"))}
              >
                File <Icon name="chevron" />
              </button>
              {openMenu === "file" && (
                <div className="menu-dropdown" role="menu">
                  <div className="menu-section-label">New Sprite</div>
                  <button className="menu-item" role="menuitem" onClick={() => handleNewProject(16)}>
                    <span>Small Sprite</span>
                    <span className="kbd-hint tabular">16×16</span>
                  </button>
                  <button className="menu-item" role="menuitem" onClick={() => handleNewProject(32)}>
                    <span>Standard Sprite</span>
                    <span className="kbd-hint tabular">32×32</span>
                  </button>
                  <button className="menu-item" role="menuitem" onClick={() => handleNewProject(64)}>
                    <span>Detailed Sprite</span>
                    <span className="kbd-hint tabular">64×64</span>
                  </button>
                  <div className="menu-divider" />
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      handleSaveToDb();
                      setOpenMenu(null);
                    }}
                  >
                    <span>Save Project</span>
                    <span className="kbd-hint">DB</span>
                  </button>
                  <button className="menu-item" role="menuitem" onClick={handleExport}>
                    <span>Export Sprite Sheet</span>
                    <span className="kbd-hint">PNG + JSON</span>
                  </button>
                  <div className="menu-divider" />
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      if (authToken) fetchSavedProjects(authToken);
                      setScreen("menu");
                    }}
                  >
                    <span>Studio Menu</span>
                  </button>
                </div>
              )}
            </div>

            {/* Edit Menu */}
            <div className="menu-group">
              <button
                type="button"
                className={`menu-trigger ${openMenu === "edit" ? "open" : ""}`}
                aria-expanded={openMenu === "edit"}
                onClick={() => setOpenMenu((m) => (m === "edit" ? null : "edit"))}
              >
                Edit <Icon name="chevron" />
              </button>
              {openMenu === "edit" && (
                <div className="menu-dropdown" role="menu">
                  <button
                    className="menu-item"
                    role="menuitem"
                    disabled={undoStack.length === 0}
                    onClick={() => {
                      handleUndo();
                      setOpenMenu(null);
                    }}
                  >
                    <span>Undo</span>
                    <span className="kbd-hint">⌘Z</span>
                  </button>
                  <button
                    className="menu-item"
                    role="menuitem"
                    disabled={redoStack.length === 0}
                    onClick={() => {
                      handleRedo();
                      setOpenMenu(null);
                    }}
                  >
                    <span>Redo</span>
                    <span className="kbd-hint">⇧⌘Z</span>
                  </button>
                  <div className="menu-divider" />
                  <button
                    className="menu-item"
                    role="menuitem"
                    disabled={!selection && !floating}
                    onClick={() => {
                      handleCopySelection(false);
                      setOpenMenu(null);
                    }}
                  >
                    <span>Copy Selection</span>
                    <span className="kbd-hint">⌘C</span>
                  </button>
                  <button
                    className="menu-item"
                    role="menuitem"
                    disabled={!selection && !floating}
                    onClick={() => {
                      handleCopySelection(true);
                      setOpenMenu(null);
                    }}
                  >
                    <span>Cut Selection</span>
                    <span className="kbd-hint">⌘X</span>
                  </button>
                  <button
                    className="menu-item"
                    role="menuitem"
                    disabled={!clipboardRef.current}
                    onClick={() => {
                      handlePasteSelection();
                      setOpenMenu(null);
                    }}
                  >
                    <span>Paste</span>
                    <span className="kbd-hint">⌘V</span>
                  </button>
                  <div className="menu-divider" />
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      handleTransform("flip_h");
                      setOpenMenu(null);
                    }}
                  >
                    <span>Flip Horizontal</span>
                    <span className="kbd-hint">{selection ? "Sel" : "Layer"}</span>
                  </button>
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      handleTransform("flip_v");
                      setOpenMenu(null);
                    }}
                  >
                    <span>Flip Vertical</span>
                    <span className="kbd-hint">{selection ? "Sel" : "Layer"}</span>
                  </button>
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      handleTransform("rotate_cw");
                      setOpenMenu(null);
                    }}
                  >
                    <span>Rotate 90° CW</span>
                    <span className="kbd-hint">{selection ? "Sel" : "Layer"}</span>
                  </button>
                  <div className="menu-divider" />
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      sendOrApply(
                        { type: "clear_layer", frame: safeFrameIdx, layer: activeLayer },
                        (p) => clearLayer(p, safeFrameIdx, activeLayer),
                        safeFrameIdx
                      );
                      setOpenMenu(null);
                    }}
                  >
                    <span>Clear Active Layer</span>
                    <span className="kbd-hint">{activeLayer}</span>
                  </button>
                </div>
              )}
            </div>

            {/* View Menu */}
            <div className="menu-group">
              <button
                type="button"
                className={`menu-trigger ${openMenu === "view" ? "open" : ""}`}
                aria-expanded={openMenu === "view"}
                onClick={() => setOpenMenu((m) => (m === "view" ? null : "view"))}
              >
                View <Icon name="chevron" />
              </button>
              {openMenu === "view" && (
                <div className="menu-dropdown" role="menu">
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() => setShowGrid((g) => !g)}
                  >
                    <span>Pixel Grid</span>
                    <span className="kbd-hint">{showGrid ? "On" : "Off"}</span>
                  </button>
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() => setOnionSkin((o) => !o)}
                  >
                    <span>Onion Skin</span>
                    <span className="kbd-hint">{onionSkin ? "On" : "Off"}</span>
                  </button>
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() =>
                      setTileGridSize((s) => (s === 0 ? 8 : s === 8 ? 16 : 0))
                    }
                  >
                    <span>Tile Sub-Grid</span>
                    <span className="kbd-hint tabular">
                      {tileGridSize === 0 ? "Off" : `${tileGridSize}×${tileGridSize}`}
                    </span>
                  </button>
                  <div className="menu-divider" />
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      fitToView(project.width, project.height);
                      setOpenMenu(null);
                    }}
                  >
                    <span>Fit to Screen</span>
                    <span className="kbd-hint">0</span>
                  </button>
                  <label className="menu-slider-row tabular">
                    <span>Zoom ({Math.round(zoom * 100)}%)</span>
                    <input
                      type="range"
                      min={MIN_ZOOM}
                      max={MAX_ZOOM}
                      step={0.5}
                      value={zoom}
                      onChange={(e) => zoomAtPoint(Number(e.target.value))}
                    />
                  </label>
                  <div className="menu-divider" />
                  <div className="menu-section-label">Panels</div>
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() => togglePanel("left")}
                  >
                    <span>Tools &amp; Palette</span>
                    <span className="kbd-hint">{panels.left ? "On" : "Off"}</span>
                  </button>
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() => togglePanel("right")}
                  >
                    <span>Preview &amp; Layers</span>
                    <span className="kbd-hint">{panels.right ? "On" : "Off"}</span>
                  </button>
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() => togglePanel("bottom")}
                  >
                    <span>Timeline</span>
                    <span className="kbd-hint">{panels.bottom ? "On" : "Off"}</span>
                  </button>
                  <button
                    className="menu-item"
                    role="menuitem"
                    onClick={() => {
                      toggleAllPanels();
                      setOpenMenu(null);
                    }}
                  >
                    <span>Toggle All Panels</span>
                    <span className="kbd-hint">Tab</span>
                  </button>
                </div>
              )}
            </div>
          </nav>
        </div>

        <div className="topbar-right">
          <span
            className={`ws-pill ${mcpActive ? "ai" : wsStatus}`}
            title={
              mcpActive
                ? "AI agent is drawing via MCP"
                : wsStatus === "connected"
                  ? "Live sync connected (MCP ready)"
                  : wsStatus === "connecting"
                    ? "Connecting to MOCHI server..."
                    : "Offline (changes stay local until reconnected)"
            }
          >
            <span className="ws-dot" />
            {mcpActive ? "AI Drawing" : wsStatus === "connected" ? "Live" : wsStatus === "connecting" ? "Syncing" : "Offline"}
          </span>
          <span className="project-title tabular" title={`${project.name} · ${project.width}×${project.height}`}>
            {project.name} · {project.width}×{project.height}
          </span>
          <button
            type="button"
            className="btn small"
            onClick={() => {
              if (authToken) fetchSavedProjects(authToken);
              setScreen("menu");
            }}
          >
            Menu
          </button>
          <button type="button" className="btn small" onClick={handleSaveToDb}>
            {saveLabel}
          </button>
          <button type="button" className="btn small primary" onClick={handleExport}>
            Export
          </button>
        </div>
      </header>
      )}

      {/* Main 3-column Workspace */}
      <main className={`workspace ${!panels.left ? "hide-left" : ""} ${!panels.right ? "hide-right" : ""}`}>
        <div className="mobile-tabs">
          <button
            className={`btn small ${mobilePanel === "tools" ? "active" : ""}`}
            onClick={() => setMobilePanel("tools")}
          >
            Tools &amp; Palette
          </button>
          <button
            className={`btn small ${mobilePanel === "layers" ? "active" : ""}`}
            onClick={() => setMobilePanel("layers")}
          >
            Preview &amp; Layers
          </button>
        </div>

        {/* Left Sidebar: Tools + Palette */}
        {panels.left && (
        <aside className={`sidebar ${mobilePanel === "tools" ? "mobile-open" : ""}`}>
          <div>
            <div className="section-title">Tools</div>
            <div className="tool-grid">
              {(
                [
                  { id: "pencil", label: "Pencil", key: "B" },
                  { id: "eraser", label: "Eraser", key: "E" },
                  { id: "shading", label: "Shade", key: "S" },
                  { id: "bucket", label: "Bucket", key: "G" },
                  { id: "replace", label: "Swap", key: "R" },
                  { id: "line", label: "Line", key: "L" },
                  { id: "rect", label: "Rect", key: "U" },
                  { id: "ellipse", label: "Ellipse", key: "O" },
                  { id: "marquee", label: "Select", key: "M" },
                  { id: "eyedropper", label: "Picker", key: "I" },
                  { id: "hand", label: "Pan", key: "H" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  className={`btn small ${tool === t.id ? "active" : ""}`}
                  onClick={() => {
                    if (t.id === "eyedropper" && tool !== "eyedropper" && tool !== "hand") {
                      prevDrawToolRef.current = tool;
                    }
                    if (t.id !== "marquee" && floating) commitFloating();
                    setTool(t.id);
                  }}
                >
                  <span>{t.label}</span>
                  <span className="kbd-hint">{t.key}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Context-aware Pro Tool Options */}
          <div className="tool-options">
            <div className="section-title">
              <span>Tool Options</span>
              <span className="tabular">{brushSize}px</span>
            </div>

            {(tool === "pencil" || tool === "eraser" || tool === "shading" || tool === "line") && (
              <div className="option-block">
                <input
                  type="range"
                  aria-label="Brush size"
                  min={1}
                  max={16}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                />
                <div className="option-row">
                  <button
                    type="button"
                    className={`btn small ${brushTip === "circle" ? "active" : ""}`}
                    onClick={() => setBrushTip("circle")}
                  >
                    Round
                  </button>
                  <button
                    type="button"
                    className={`btn small ${brushTip === "square" ? "active" : ""}`}
                    onClick={() => setBrushTip("square")}
                  >
                    Square
                  </button>
                </div>
              </div>
            )}

            {tool === "pencil" && brushSize === 1 && (
              <button
                type="button"
                className={`btn small ${pixelPerfect ? "active" : ""}`}
                title="Automatically remove 1px L-corner jaggies"
                onClick={() => setPixelPerfect((v) => !v)}
              >
                Pixel-Perfect: {pixelPerfect ? "On" : "Off"}
              </button>
            )}

            {tool === "replace" && (
              <div className="option-row">
                <button
                  type="button"
                  className={`btn small ${!replaceAllFrames ? "active" : ""}`}
                  onClick={() => setReplaceAllFrames(false)}
                >
                  This Frame
                </button>
                <button
                  type="button"
                  className={`btn small ${replaceAllFrames ? "active" : ""}`}
                  onClick={() => setReplaceAllFrames(true)}
                >
                  All Frames
                </button>
              </div>
            )}

            {tool === "shading" && (
              <div className="option-row">
                <button
                  type="button"
                  className={`btn small ${shadeMode === "lighten" ? "active" : ""}`}
                  onClick={() => setShadeMode("lighten")}
                >
                  Lighten
                </button>
                <button
                  type="button"
                  className={`btn small ${shadeMode === "darken" ? "active" : ""}`}
                  onClick={() => setShadeMode("darken")}
                >
                  Darken
                </button>
              </div>
            )}

            {(tool === "rect" || tool === "ellipse") && (
              <div className="option-row">
                <button
                  type="button"
                  className={`btn small ${!shapeFilled ? "active" : ""}`}
                  onClick={() => setShapeFilled(false)}
                >
                  Outline
                </button>
                <button
                  type="button"
                  className={`btn small ${shapeFilled ? "active" : ""}`}
                  onClick={() => setShapeFilled(true)}
                >
                  Filled
                </button>
              </div>
            )}

            {(tool === "pencil" || tool === "line" || tool === "rect" || tool === "ellipse") && (
              <div className="option-block">
                <span className="option-label">Dither</span>
                <div className="option-row three">
                  {(["none", "checker", "bayer"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`btn small ${ditherMode === m ? "active" : ""}`}
                      onClick={() => setDitherMode(m)}
                    >
                      {m === "none" ? "Off" : m === "checker" ? "50%" : "Bayer"}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="option-block">
              <span className="option-label">Symmetry</span>
              <div className="option-row">
                <button
                  type="button"
                  className={`btn small ${symX ? "active" : ""}`}
                  onClick={() => setSymX((v) => !v)}
                >
                  Mirror X
                </button>
                <button
                  type="button"
                  className={`btn small ${symY ? "active" : ""}`}
                  onClick={() => setSymY((v) => !v)}
                >
                  Mirror Y
                </button>
              </div>
            </div>

            <div className="option-block">
              <span className="option-label">Auto-Outline</span>
              <div className="option-row">
                <button
                  type="button"
                  className="btn small"
                  title="Add 4-connected 1px outline using active color"
                  onClick={() => handleAutoOutline(4)}
                >
                  4-Way 1px
                </button>
                <button
                  type="button"
                  className="btn small"
                  title="Add 8-connected 1px bold outline using active color"
                  onClick={() => handleAutoOutline(8)}
                >
                  8-Way Bold
                </button>
              </div>
            </div>

            <div className="option-block">
              <span className="option-label">{selection ? "Selection" : "Transform Layer"}</span>
              <div className="option-row three">
                <button
                  type="button"
                  className="btn small"
                  title="Flip horizontal"
                  onClick={() => handleTransform("flip_h")}
                >
                  Flip H
                </button>
                <button
                  type="button"
                  className="btn small"
                  title="Flip vertical"
                  onClick={() => handleTransform("flip_v")}
                >
                  Flip V
                </button>
                <button
                  type="button"
                  className="btn small"
                  title="Rotate 90° clockwise"
                  onClick={() => handleTransform("rotate_cw")}
                >
                  Rot 90°
                </button>
              </div>
            </div>
          </div>

          <div>
            <div className="section-title">Palette</div>
            <div className="palette-grid">
              {(project.palette.length > 0 ? project.palette : DEFAULT_PALETTE).map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={hex}
                  aria-label={`Color ${hex}`}
                  className={`swatch ${color.toUpperCase() === hex.toUpperCase() ? "selected" : ""}`}
                  style={{ backgroundColor: hex }}
                  onClick={() => {
                    setColor(hex);
                    if (tool === "eraser") setTool("pencil");
                  }}
                />
              ))}
            </div>
            <div className="color-row">
              <input
                type="color"
                aria-label="Custom color"
                className="color-input"
                value={color.slice(0, 7)}
                onChange={(e) => setColor(e.target.value.toUpperCase())}
              />
              <span className="hex-label">{color.toUpperCase()}</span>
            </div>
          </div>
        </aside>
        )}

        {/* Center Freely Pannable & Zoomable Infinite Canvas */}
        <section
          ref={viewportRef}
          className={`viewport ${isPanning ? "panning" : tool === "hand" || spacePressed ? "can-pan" : ""}`}
          style={{
            backgroundPosition: `${pan.x}px ${pan.y}px`,
          }}
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={handleViewportPointerUp}
          onPointerCancel={handleViewportPointerUp}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div
            className="canvas-stage"
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0)`,
              width: project.width * zoom,
              height: project.height * zoom,
            }}
          >
            <canvas
              ref={canvasRef}
              className="pixel-canvas"
              style={{
                cursor: isPanning
                  ? "grabbing"
                  : tool === "hand" || spacePressed
                    ? "grab"
                    : "crosshair",
              }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={() => {
                setHoverCell(null);
                handlePointerUp();
              }}
            />
            <canvas ref={overlayRef} className="overlay-canvas" />
            {showGrid && zoom >= 4 && (
              <div
                className="pixel-grid-overlay"
                style={{
                  backgroundSize: `${zoom}px ${zoom}px`,
                }}
              />
            )}
            {tileGridSize > 0 && zoom >= 2 && (
              <div
                className="tile-grid-overlay"
                style={{
                  backgroundSize: `${tileGridSize * zoom}px ${tileGridSize * zoom}px`,
                }}
              />
            )}
            {symX && <div className="symmetry-guide vertical" />}
            {symY && <div className="symmetry-guide horizontal" />}
            {selection && (
              <div
                className="selection-marquee"
                style={{
                  left: selection.x * zoom,
                  top: selection.y * zoom,
                  width: selection.w * zoom,
                  height: selection.h * zoom,
                }}
              />
            )}
          </div>

          {/* Edge Panel Collapse / Expand Handles */}
          <button
            type="button"
            className="panel-toggle edge-top"
            title={panels.top ? "Collapse top bar" : "Show top bar"}
            aria-label={panels.top ? "Collapse top bar" : "Show top bar"}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => togglePanel("top")}
          >
            <Icon name={panels.top ? "up" : "down"} />
          </button>
          <button
            type="button"
            className="panel-toggle edge-bottom"
            title={panels.bottom ? "Collapse timeline" : "Show timeline"}
            aria-label={panels.bottom ? "Collapse timeline" : "Show timeline"}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => togglePanel("bottom")}
          >
            <Icon name={panels.bottom ? "down" : "up"} />
          </button>
          <button
            type="button"
            className="panel-toggle edge-left"
            title={panels.left ? "Collapse tools panel" : "Show tools panel"}
            aria-label={panels.left ? "Collapse tools panel" : "Show tools panel"}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => togglePanel("left")}
          >
            <Icon name={panels.left ? "left" : "right"} />
          </button>
          <button
            type="button"
            className="panel-toggle edge-right"
            title={panels.right ? "Collapse layers panel" : "Show layers panel"}
            aria-label={panels.right ? "Collapse layers panel" : "Show layers panel"}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => togglePanel("right")}
          >
            <Icon name={panels.right ? "right" : "left"} />
          </button>

          {/* Floating Zoom / Fit / Coords HUD (ComfyUI / n8n style) */}
          <div
            className="canvas-hud"
            onPointerDown={(e) => e.stopPropagation()}
          >
            {hoverCell && (
              <>
                <span className="hud-coords tabular">
                  {hoverCell.x}, {hoverCell.y}
                  {shapeDraft
                    ? ` · Δ${Math.abs(shapeDraft.x1 - shapeDraft.x0) + 1}×${Math.abs(shapeDraft.y1 - shapeDraft.y0) + 1}`
                    : selection
                      ? ` · ${selection.w}×${selection.h}`
                      : ""}
                </span>
                {hoveredHex && (
                  <span className="hud-color-chip tabular">
                    <span className="hud-dot" style={{ backgroundColor: hoveredHex }} />
                    {hoveredHex}
                  </span>
                )}
                <div className="hud-sep" />
              </>
            )}
            <button
              type="button"
              className="hud-btn"
              title="Zoom out (-)"
              aria-label="Zoom out"
              onClick={() => zoomAtPoint(zoomRef.current / 1.25)}
            >
              −
            </button>
            <span className="hud-zoom tabular">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className="hud-btn"
              title="Zoom in (+)"
              aria-label="Zoom in"
              onClick={() => zoomAtPoint(zoomRef.current * 1.25)}
            >
              +
            </button>
            <div className="hud-sep" />
            <button
              type="button"
              className="hud-btn"
              title="Fit to screen (0)"
              onClick={() => fitToView(project.width, project.height)}
            >
              Fit
            </button>
          </div>
        </section>

        {/* Right Sidebar: Preview + Layers */}
        {panels.right && (
        <aside className={`sidebar right ${mobilePanel === "layers" ? "mobile-open" : ""}`}>
          <div>
            <div className="section-title">Preview</div>
            <div className="preview-box">
              <div className="preview-stage">
                <canvas
                  ref={previewRef}
                  className="preview-canvas"
                  style={{ width: previewBox.width, height: previewBox.height }}
                />
              </div>
              <button className="btn small" onClick={() => setIsPlaying((p) => !p)}>
                <Icon name={isPlaying ? "pause" : "play"} />
                {isPlaying ? "Pause" : "Play"}
              </button>
            </div>
          </div>

          <div>
            <div className="section-title">
              <span>Layers</span>
              <button
                className="btn small"
                onClick={() => {
                  const name = `layer_${(currentFrame?.layers.length ?? 0) + 1}`;
                  sendOrApply({ type: "add_layer", name }, (p) => addLayer(p, name));
                  setActiveLayer(name);
                }}
              >
                <Icon name="plus" /> Add
              </button>
            </div>
            {/* Active Layer Pro Controls: Opacity, Blend Mode, Alpha-Lock, Reorder, Merge, Delete */}
            {activeLayerObj && (
              <div className="layer-inspector">
                <div className="option-row">
                  <select
                    aria-label="Layer blend mode"
                    className="blend-select"
                    value={activeLayerObj.blendMode ?? "normal"}
                    onChange={(e) => {
                      const blendMode = e.target.value as BlendMode;
                      sendOrApply(
                        {
                          type: "set_layer_props",
                          frame: safeFrameIdx,
                          layer: activeLayer,
                          blendMode,
                        },
                        (p) => setLayerProps(p, safeFrameIdx, activeLayer, { blendMode }),
                        safeFrameIdx
                      );
                    }}
                  >
                    <option value="normal">Normal</option>
                    <option value="multiply">Multiply</option>
                    <option value="screen">Screen</option>
                    <option value="overlay">Overlay</option>
                  </select>
                  <button
                    type="button"
                    className={`btn small ${activeLayerObj.alphaLock ? "active" : ""}`}
                    title="Alpha-Lock: only paint existing opaque pixels"
                    onClick={() => {
                      const alphaLock = !activeLayerObj.alphaLock;
                      sendOrApply(
                        {
                          type: "set_layer_props",
                          frame: safeFrameIdx,
                          layer: activeLayer,
                          alphaLock,
                        },
                        (p) => setLayerProps(p, safeFrameIdx, activeLayer, { alphaLock }),
                        safeFrameIdx
                      );
                    }}
                  >
                    {activeLayerObj.alphaLock ? "α Locked" : "α Lock"}
                  </button>
                </div>

                <label className="opacity-row tabular">
                  <span>Opacity</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round((activeLayerObj.opacity ?? 1) * 100)}
                    onChange={(e) => {
                      const opacity = Number(e.target.value) / 100;
                      sendOrApply(
                        {
                          type: "set_layer_props",
                          frame: safeFrameIdx,
                          layer: activeLayer,
                          opacity,
                        },
                        (p) => setLayerProps(p, safeFrameIdx, activeLayer, { opacity }),
                        safeFrameIdx
                      );
                    }}
                  />
                  <span>{Math.round((activeLayerObj.opacity ?? 1) * 100)}%</span>
                </label>

                <div className="layer-actions">
                  <button
                    type="button"
                    className="btn small"
                    title="Move layer up"
                    disabled={activeLayerIdx >= (currentFrame?.layers.length ?? 1) - 1}
                    onClick={() =>
                      sendOrApply(
                        { type: "move_layer", layer: activeLayer, direction: "up" },
                        (p) => moveLayer(p, activeLayer, "up")
                      )
                    }
                  >
                    <Icon name="up" />
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    title="Move layer down"
                    disabled={activeLayerIdx <= 0}
                    onClick={() =>
                      sendOrApply(
                        { type: "move_layer", layer: activeLayer, direction: "down" },
                        (p) => moveLayer(p, activeLayer, "down")
                      )
                    }
                  >
                    <Icon name="down" />
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    title="Merge layer down"
                    disabled={activeLayerIdx <= 0}
                    onClick={() => {
                      const lowerName = currentFrame?.layers[activeLayerIdx - 1]?.name ?? "base";
                      sendOrApply(
                        { type: "merge_layer_down", frame: safeFrameIdx, layer: activeLayer },
                        (p) => mergeLayerDown(p, safeFrameIdx, activeLayer),
                        safeFrameIdx
                      );
                      setActiveLayer(lowerName);
                    }}
                  >
                    Merge
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    title="Delete layer"
                    disabled={(currentFrame?.layers.length ?? 1) <= 1}
                    onClick={() => {
                      const fallback =
                        currentFrame?.layers.find((l) => l.name !== activeLayer)?.name ?? "base";
                      sendOrApply(
                        { type: "delete_layer", layer: activeLayer },
                        (p) => deleteLayer(p, activeLayer)
                      );
                      setActiveLayer(fallback);
                    }}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              </div>
            )}

            <div className="layer-list">
              {[...(currentFrame?.layers ?? [])].reverse().map((layer) => (
                <div
                  key={layer.name}
                  role="button"
                  tabIndex={0}
                  className={`layer-item ${activeLayer === layer.name ? "selected" : ""}`}
                  onClick={() => setActiveLayer(layer.name)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") setActiveLayer(layer.name);
                  }}
                >
                  <span className="layer-name">{layer.name}</span>
                  <button
                    className="btn small"
                    onClick={(e) => {
                      e.stopPropagation();
                      const nextVis = !layer.visible;
                      sendOrApply(
                        {
                          type: "set_layer_visibility",
                          frame: safeFrameIdx,
                          layer: layer.name,
                          visible: nextVis,
                        },
                        (p) => setLayerVisibility(p, safeFrameIdx, layer.name, nextVis),
                        safeFrameIdx
                      );
                    }}
                  >
                    {layer.visible ? "Hide" : "Show"}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="section-title">Nudge Layer</div>
            <div className="nudge-grid">
              {(
                [
                  { icon: "left", label: "Nudge left", dx: -1, dy: 0 },
                  { icon: "up", label: "Nudge up", dx: 0, dy: -1 },
                  { icon: "down", label: "Nudge down", dx: 0, dy: 1 },
                  { icon: "right", label: "Nudge right", dx: 1, dy: 0 },
                ] as const
              ).map((dir) => (
                <button
                  key={dir.icon}
                  aria-label={dir.label}
                  className="btn small"
                  onClick={() =>
                    sendOrApply(
                      {
                        type: "shift_layer",
                        frame: safeFrameIdx,
                        layer: activeLayer,
                        dx: dir.dx,
                        dy: dir.dy,
                      },
                      (p) => shiftLayer(p, safeFrameIdx, activeLayer, dir.dx, dir.dy),
                      safeFrameIdx
                    )
                  }
                >
                  <Icon name={dir.icon} />
                </button>
              ))}
            </div>
          </div>
        </aside>
        )}
      </main>

      {/* Bottom Timeline */}
      {panels.bottom && (
      <footer className="timeline">
        <div className="timeline-header">
          <div className="timeline-controls">
            <button
              className="btn small"
              onClick={() => setIsPlaying((p) => !p)}
              title="Play / Pause (Space)"
            >
              <Icon name={isPlaying ? "pause" : "play"} />
              {isPlaying ? "Pause" : "Play"}
            </button>
            <label className="tabular" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span>{effectiveFps} FPS</span>
              <input
                type="range"
                min={1}
                max={30}
                value={effectiveFps}
                onChange={(e) => setFpsOverride(Number(e.target.value))}
              />
            </label>
            {fpsOverride !== null && (
              <button className="btn small" onClick={() => setFpsOverride(null)}>
                Auto
              </button>
            )}
          </div>

          <div className="timeline-controls">
            <button
              className="btn small"
              onClick={() => {
                const dur = Math.round(1000 / effectiveFps);
                const nextIdx = project.frames.length;
                sendOrApply({ type: "add_frame", durationMs: dur }, (p) => addFrame(p, dur));
                setActiveFrame(nextIdx);
              }}
            >
              <Icon name="plus" /> Frame
            </button>
            <button
              className="btn small"
              onClick={() => {
                const nextIdx = project.frames.length;
                sendOrApply({ type: "duplicate_frame", sourceFrame: safeFrameIdx }, (p) =>
                  duplicateFrame(p, safeFrameIdx)
                );
                setActiveFrame(nextIdx);
              }}
            >
              <Icon name="copy" /> Duplicate
            </button>
            <button
              className="btn small"
              disabled={project.frames.length <= 1}
              onClick={() => {
                if (project.frames.length <= 1) return;
                sendOrApply({ type: "delete_frame", frame: safeFrameIdx }, (p) =>
                  deleteFrame(p, safeFrameIdx)
                );
                setActiveFrame((prev) => Math.max(0, prev - 1));
              }}
            >
              <Icon name="trash" /> Delete
            </button>
          </div>
        </div>

        <div className="frames-strip">
          {project.frames.map((frame, idx) => (
            <FrameThumbnail
              key={frame.id}
              frame={frame}
              width={project.width}
              height={project.height}
              frameIndex={idx}
              selected={idx === safeFrameIdx}
              onSelect={handleSelectFrame}
            />
          ))}
        </div>
      </footer>
      )}
    </div>
  );
}
