export type HexColor = string; // e.g. "#FF5500", "#FF5500CC", or null/transparent

export const DEFAULT_PALETTE: HexColor[] = [
  "#1A1C2C",
  "#5D275D",
  "#B13E53",
  "#EF7D57",
  "#FFCD75",
  "#A7F070",
  "#38B764",
  "#257179",
  "#29366F",
  "#3B5DC9",
  "#41A6F6",
  "#73EFF7",
  "#F4F4F4",
  "#94B0C2",
  "#566C86",
  "#333C57",
];

export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface PixelPlot {
  x: number;
  y: number;
  /** Hex color string, or null / "" / "transparent" to erase */
  color: HexColor | null;
}

export type BlendMode = "normal" | "multiply" | "screen" | "overlay";

export interface Layer {
  name: string;
  visible: boolean;
  /** 0..1 layer opacity (default 1) */
  opacity?: number;
  /** Compositing blend mode (default "normal") */
  blendMode?: BlendMode;
  /** When true, only existing opaque pixels may be painted */
  alphaLock?: boolean;
  /** Row-major flat array of length width * height (null = transparent) */
  pixels: (HexColor | null)[];
}

export interface Frame {
  id: number;
  durationMs: number;
  layers: Layer[];
}

export interface SpriteProject {
  name: string;
  width: number;
  height: number;
  palette: HexColor[];
  frames: Frame[];
}

export type PrimitiveShape =
  | "line"
  | "rect"
  | "filled_rect"
  | "circle"
  | "filled_circle";

export interface PrimitiveCoords {
  x0: number;
  y0: number;
  x1?: number;
  y1?: number;
  radius?: number;
}

export interface RenderOptions {
  /** Nearest-neighbor integer upscale factor (default 1) */
  scale?: number;
  /** Draw light/dark checkerboard behind transparent pixels (default false) */
  checkerboard?: boolean;
  /** Draw 1px grid lines between logical pixels when scale >= 4 (default false) */
  grid?: boolean;
  /** Composite previous/next frames with colored tint (default false) */
  onionSkin?: boolean;
}

export function normalizeHexColor(color: HexColor | null | undefined): HexColor | null {
  if (color === null || color === undefined) return null;
  const trimmed = color.trim();
  if (!trimmed || trimmed.toLowerCase() === "transparent") return null;

  let hex = trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;
  if (hex.length === 3) {
    hex = hex
      .split("")
      .map((c) => c + c)
      .join("");
  } else if (hex.length === 4) {
    hex = hex
      .split("")
      .map((c) => c + c)
      .join("");
  }

  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(hex)) {
    throw new Error(`Invalid hex color: "${color}"`);
  }

  const upper = hex.toUpperCase();
  if (upper.length === 8 && upper.endsWith("00")) {
    return null;
  }
  return `#${upper}`;
}

export function parseHexColor(color: HexColor | null): RGBA {
  const norm = normalizeHexColor(color);
  if (!norm) return { r: 0, g: 0, b: 0, a: 0 };
  const hex = norm.slice(1);
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) : 255;
  return { r, g, b, a };
}

export function blendChannel(dst: number, src: number, mode: BlendMode): number {
  const d = dst / 255;
  const s = src / 255;
  let out = s;
  if (mode === "multiply") {
    out = d * s;
  } else if (mode === "screen") {
    out = 1 - (1 - d) * (1 - s);
  } else if (mode === "overlay") {
    out = d < 0.5 ? 2 * d * s : 1 - 2 * (1 - d) * (1 - s);
  }
  return Math.round(Math.max(0, Math.min(1, out)) * 255);
}

export function blendOver(dst: RGBA, src: RGBA, mode: BlendMode = "normal"): RGBA {
  if (src.a === 0) return dst;
  if (dst.a === 0) return { ...src };

  const blendedR = mode === "normal" ? src.r : blendChannel(dst.r, src.r, mode);
  const blendedG = mode === "normal" ? src.g : blendChannel(dst.g, src.g, mode);
  const blendedB = mode === "normal" ? src.b : blendChannel(dst.b, src.b, mode);

  if (src.a === 255) {
    return { r: blendedR, g: blendedG, b: blendedB, a: 255 };
  }

  const sa = src.a / 255;
  const da = dst.a / 255;
  const outA = sa + da * (1 - sa);
  if (outA === 0) return { r: 0, g: 0, b: 0, a: 0 };

  return {
    r: Math.round((blendedR * sa + dst.r * da * (1 - sa)) / outA),
    g: Math.round((blendedG * sa + dst.g * da * (1 - sa)) / outA),
    b: Math.round((blendedB * sa + dst.b * da * (1 - sa)) / outA),
    a: Math.round(outA * 255),
  };
}

export function createEmptyLayer(name: string, width: number, height: number): Layer {
  return {
    name,
    visible: true,
    opacity: 1,
    blendMode: "normal",
    alphaLock: false,
    pixels: new Array<HexColor | null>(width * height).fill(null),
  };
}

export function createProject(
  name: string,
  width = 32,
  height = 32,
  palette: HexColor[] = [],
  layerNames: string[] = ["base"]
): SpriteProject {
  if (!Number.isInteger(width) || width < 1 || width > 512) {
    throw new Error(`Invalid width: ${width} (must be integer 1..512)`);
  }
  if (!Number.isInteger(height) || height < 1 || height > 512) {
    throw new Error(`Invalid height: ${height} (must be integer 1..512)`);
  }

  const normalizedPalette = palette
    .map((c) => normalizeHexColor(c))
    .filter((c): c is HexColor => c !== null);

  const layers = (layerNames.length > 0 ? layerNames : ["base"]).map((layerName) =>
    createEmptyLayer(layerName, width, height)
  );

  return {
    name,
    width,
    height,
    palette: normalizedPalette,
    frames: [
      {
        id: 0,
        durationMs: 120,
        layers,
      },
    ],
  };
}

function getFrame(project: SpriteProject, frameIndex: number): Frame {
  const frame = project.frames[frameIndex];
  if (!frame) {
    throw new Error(`Frame ${frameIndex} not found (project has ${project.frames.length} frames)`);
  }
  return frame;
}

function getOrCreateLayer(
  project: SpriteProject,
  frameIndex: number,
  layerName: string,
  autoCreate = false
): Layer {
  const frame = getFrame(project, frameIndex);
  let layer = frame.layers.find((l) => l.name === layerName);
  if (!layer) {
    if (!autoCreate) {
      const available = frame.layers.map((l) => l.name).join(", ");
      throw new Error(`Layer "${layerName}" not found on frame ${frameIndex} (available: ${available})`);
    }
    layer = createEmptyLayer(layerName, project.width, project.height);
    frame.layers.push(layer);
  }
  return layer;
}

export function addLayer(
  project: SpriteProject,
  layerName: string,
  frameIndex?: number
): void {
  const targetFrames =
    frameIndex !== undefined ? [getFrame(project, frameIndex)] : project.frames;

  for (const frame of targetFrames) {
    if (!frame.layers.some((l) => l.name === layerName)) {
      frame.layers.push(createEmptyLayer(layerName, project.width, project.height));
    }
  }
}

export function setLayerVisibility(
  project: SpriteProject,
  frameIndex: number,
  layerName: string,
  visible: boolean
): void {
  const layer = getOrCreateLayer(project, frameIndex, layerName);
  layer.visible = visible;
}

export function setLayerProps(
  project: SpriteProject,
  frameIndex: number,
  layerName: string,
  props: { opacity?: number; blendMode?: BlendMode; alphaLock?: boolean; visible?: boolean }
): void {
  const layer = getOrCreateLayer(project, frameIndex, layerName);
  if (props.visible !== undefined) layer.visible = props.visible;
  if (props.opacity !== undefined) {
    layer.opacity = Math.max(0, Math.min(1, props.opacity));
  }
  if (props.blendMode !== undefined) layer.blendMode = props.blendMode;
  if (props.alphaLock !== undefined) layer.alphaLock = props.alphaLock;
}

export function deleteLayer(project: SpriteProject, layerName: string): void {
  for (const frame of project.frames) {
    if (frame.layers.length <= 1) {
      throw new Error("Cannot delete the last remaining layer");
    }
    const idx = frame.layers.findIndex((l) => l.name === layerName);
    if (idx !== -1) frame.layers.splice(idx, 1);
  }
}

export function moveLayer(
  project: SpriteProject,
  layerName: string,
  direction: "up" | "down"
): void {
  for (const frame of project.frames) {
    const idx = frame.layers.findIndex((l) => l.name === layerName);
    if (idx === -1) continue;
    const target = direction === "up" ? idx + 1 : idx - 1;
    if (target < 0 || target >= frame.layers.length) continue;
    const [removed] = frame.layers.splice(idx, 1);
    frame.layers.splice(target, 0, removed);
  }
}

export function mergeLayerDown(
  project: SpriteProject,
  frameIndex: number,
  layerName: string
): string {
  const frame = getFrame(project, frameIndex);
  const idx = frame.layers.findIndex((l) => l.name === layerName);
  if (idx <= 0) {
    throw new Error(`Cannot merge down layer "${layerName}" (already at bottom)`);
  }
  const upper = frame.layers[idx];
  const lower = frame.layers[idx - 1];
  const upperOpacity = upper.opacity ?? 1;
  const upperMode = upper.blendMode ?? "normal";

  const toHex = (n: number) =>
    Math.max(0, Math.min(255, n)).toString(16).toUpperCase().padStart(2, "0");

  for (let i = 0; i < project.width * project.height; i++) {
    const upColor = upper.pixels[i];
    if (!upColor) continue;
    const upRgba = parseHexColor(upColor);
    const scaledUp: RGBA = { ...upRgba, a: Math.round(upRgba.a * upperOpacity) };
    const lowRgba = parseHexColor(lower.pixels[i]);
    const out = blendOver(lowRgba, scaledUp, upperMode);
    if (out.a === 0) {
      lower.pixels[i] = null;
    } else {
      lower.pixels[i] =
        out.a === 255
          ? `#${toHex(out.r)}${toHex(out.g)}${toHex(out.b)}`
          : `#${toHex(out.r)}${toHex(out.g)}${toHex(out.b)}${toHex(out.a)}`;
    }
  }
  frame.layers.splice(idx, 1);
  return lower.name;
}

export function clearLayer(
  project: SpriteProject,
  frameIndex: number,
  layerName: string
): void {
  const layer = getOrCreateLayer(project, frameIndex, layerName);
  layer.pixels.fill(null);
}

export function setPixels(
  project: SpriteProject,
  frameIndex: number,
  layerName: string,
  plots: PixelPlot[]
): number {
  const layer = getOrCreateLayer(project, frameIndex, layerName, true);
  let plotted = 0;

  for (const { x, y, color } of plots) {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi >= 0 && xi < project.width && yi >= 0 && yi < project.height) {
      const idx = yi * project.width + xi;
      if (layer.alphaLock && layer.pixels[idx] === null) continue;
      const norm = normalizeHexColor(color);
      layer.pixels[idx] = norm;
      if (norm && !project.palette.includes(norm)) {
        project.palette.push(norm);
      }
      plotted++;
    }
  }

  return plotted;
}

function plotPoint(
  layer: Layer,
  width: number,
  height: number,
  x: number,
  y: number,
  color: HexColor | null
): boolean {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || xi >= width || yi < 0 || yi >= height) return false;
  layer.pixels[yi * width + xi] = color;
  return true;
}

export function bresenhamLine(
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  let cx = Math.round(x0);
  let cy = Math.round(y0);
  const tx = Math.round(x1);
  const ty = Math.round(y1);
  const dx = Math.abs(tx - cx);
  const dy = -Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx + dy;

  while (true) {
    pts.push({ x: cx, y: cy });
    if (cx === tx && cy === ty) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      cx += sx;
    }
    if (e2 <= dx) {
      err += dx;
      cy += sy;
    }
  }
  return pts;
}

export function drawPrimitive(
  project: SpriteProject,
  frameIndex: number,
  layerName: string,
  shape: PrimitiveShape,
  coords: PrimitiveCoords,
  color: HexColor | null
): number {
  const layer = getOrCreateLayer(project, frameIndex, layerName, true);
  const norm = normalizeHexColor(color);
  if (norm && !project.palette.includes(norm)) {
    project.palette.push(norm);
  }

  const { width, height } = project;
  let plotted = 0;
  const put = (x: number, y: number) => {
    if (plotPoint(layer, width, height, x, y, norm)) plotted++;
  };

  if (shape === "line") {
    for (const pt of bresenhamLine(coords.x0, coords.y0, coords.x1 ?? coords.x0, coords.y1 ?? coords.y0)) {
      put(pt.x, pt.y);
    }
  } else if (shape === "rect" || shape === "filled_rect") {
    const minX = Math.min(Math.round(coords.x0), Math.round(coords.x1 ?? coords.x0));
    const maxX = Math.max(Math.round(coords.x0), Math.round(coords.x1 ?? coords.x0));
    const minY = Math.min(Math.round(coords.y0), Math.round(coords.y1 ?? coords.y0));
    const maxY = Math.max(Math.round(coords.y0), Math.round(coords.y1 ?? coords.y0));

    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (shape === "filled_rect" || x === minX || x === maxX || y === minY || y === maxY) {
          put(x, y);
        }
      }
    }
  } else if (shape === "circle" || shape === "filled_circle") {
    const cx = Math.round(coords.x0);
    const cy = Math.round(coords.y0);
    const r = Math.max(0, Math.round(coords.radius ?? 0));

    if (shape === "filled_circle") {
      const rSq = r * r + r;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy <= rSq) {
            put(cx + dx, cy + dy);
          }
        }
      }
    } else {
      let x = r;
      let y = 0;
      let err = 1 - r;
      while (x >= y) {
        put(cx + x, cy + y);
        put(cx + y, cy + x);
        put(cx - y, cy + x);
        put(cx - x, cy + y);
        put(cx - x, cy - y);
        put(cx - y, cy - x);
        put(cx + y, cy - x);
        put(cx + x, cy - y);
        y++;
        if (err < 0) {
          err += 2 * y + 1;
        } else {
          x--;
          err += 2 * (y - x + 1);
        }
      }
    }
  }

  return plotted;
}

export function floodFill(
  project: SpriteProject,
  frameIndex: number,
  layerName: string,
  startX: number,
  startY: number,
  color: HexColor | null
): number {
  const layer = getOrCreateLayer(project, frameIndex, layerName, true);
  const { width, height } = project;
  const sx = Math.round(startX);
  const sy = Math.round(startY);
  if (sx < 0 || sx >= width || sy < 0 || sy >= height) return 0;

  const replacement = normalizeHexColor(color);
  const target = layer.pixels[sy * width + sx];
  if (target === replacement) return 0;

  if (replacement && !project.palette.includes(replacement)) {
    project.palette.push(replacement);
  }

  const visited = new Uint8Array(width * height);
  const stack: number[] = [sy * width + sx];
  let filled = 0;

  while (stack.length > 0) {
    const idx = stack.pop()!;
    if (visited[idx]) continue;
    visited[idx] = 1;

    if (layer.pixels[idx] !== target) continue;
    layer.pixels[idx] = replacement;
    filled++;

    const x = idx % width;
    const y = (idx - x) / width;

    if (x > 0 && !visited[idx - 1]) stack.push(idx - 1);
    if (x < width - 1 && !visited[idx + 1]) stack.push(idx + 1);
    if (y > 0 && !visited[idx - width]) stack.push(idx - width);
    if (y < height - 1 && !visited[idx + width]) stack.push(idx + width);
  }

  return filled;
}

function nextFrameId(project: SpriteProject): number {
  return project.frames.reduce((max, f) => Math.max(max, f.id), -1) + 1;
}

export function addFrame(project: SpriteProject, durationMs = 120): Frame {
  const templateLayers = project.frames[0]?.layers.map((l) => l.name) ?? ["base"];
  const frame: Frame = {
    id: nextFrameId(project),
    durationMs,
    layers: templateLayers.map((name) => createEmptyLayer(name, project.width, project.height)),
  };
  project.frames.push(frame);
  return frame;
}

export function duplicateFrame(
  project: SpriteProject,
  sourceIndex: number,
  insertAt?: number
): Frame {
  const source = getFrame(project, sourceIndex);
  const copy: Frame = {
    id: nextFrameId(project),
    durationMs: source.durationMs,
    layers: source.layers.map((l) => ({
      name: l.name,
      visible: l.visible,
      opacity: l.opacity ?? 1,
      blendMode: l.blendMode ?? "normal",
      alphaLock: l.alphaLock ?? false,
      pixels: [...l.pixels],
    })),
  };

  if (insertAt !== undefined && insertAt >= 0 && insertAt <= project.frames.length) {
    project.frames.splice(insertAt, 0, copy);
  } else {
    project.frames.push(copy);
  }

  return copy;
}

export function deleteFrame(project: SpriteProject, frameIndex: number): void {
  if (project.frames.length <= 1) {
    throw new Error("Cannot delete the last remaining frame");
  }
  getFrame(project, frameIndex);
  project.frames.splice(frameIndex, 1);
}

export function setFrameDuration(
  project: SpriteProject,
  frameIndex: number,
  durationMs: number
): void {
  const frame = getFrame(project, frameIndex);
  if (!Number.isFinite(durationMs) || durationMs < 10) {
    throw new Error(`Invalid durationMs: ${durationMs} (must be >= 10)`);
  }
  frame.durationMs = Math.round(durationMs);
}

export function shiftLayer(
  project: SpriteProject,
  frameIndex: number,
  layerName: string,
  dx: number,
  dy: number,
  wrap = false
): void {
  const layer = getOrCreateLayer(project, frameIndex, layerName);
  const { width, height } = project;
  const shiftX = Math.round(dx);
  const shiftY = Math.round(dy);
  const next = new Array<HexColor | null>(width * height).fill(null);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = layer.pixels[y * width + x];
      if (pixel === null) continue;

      let nx = x + shiftX;
      let ny = y + shiftY;
      if (wrap) {
        nx = ((nx % width) + width) % width;
        ny = ((ny % height) + height) % height;
      }

      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        next[ny * width + nx] = pixel;
      }
    }
  }

  layer.pixels = next;
}

/**
 * Composites all visible layers of a frame into a flat RGBA buffer (width * height * 4).
 */
export function compositeFrame(project: SpriteProject, frameIndex: number): Uint8ClampedArray {
  const frame = getFrame(project, frameIndex);
  const { width, height } = project;
  const out = new Uint8ClampedArray(width * height * 4);

  for (let i = 0; i < width * height; i++) {
    let acc: RGBA = { r: 0, g: 0, b: 0, a: 0 };
    for (const layer of frame.layers) {
      if (!layer.visible) continue;
      const opacity = layer.opacity ?? 1;
      if (opacity <= 0) continue;
      const color = layer.pixels[i];
      if (!color) continue;
      const rgba = parseHexColor(color);
      const scaled: RGBA = opacity < 1 ? { ...rgba, a: Math.round(rgba.a * opacity) } : rgba;
      acc = blendOver(acc, scaled, layer.blendMode ?? "normal");
    }
    const off = i * 4;
    out[off] = acc.r;
    out[off + 1] = acc.g;
    out[off + 2] = acc.b;
    out[off + 3] = acc.a;
  }

  return out;
}

/**
 * Renders a frame to an RGBA buffer with optional nearest-neighbor upscaling,
 * checkerboard background, pixel grid overlay, and onion-skinning.
 */
export function renderFrameRgba(
  project: SpriteProject,
  frameIndex: number,
  options: RenderOptions = {}
): { width: number; height: number; rgba: Uint8ClampedArray } {
  const scale = Math.max(1, Math.round(options.scale ?? 1));
  const { width, height } = project;
  const base = compositeFrame(project, frameIndex);

  const prev =
    options.onionSkin && frameIndex > 0 ? compositeFrame(project, frameIndex - 1) : null;
  const next =
    options.onionSkin && frameIndex < project.frames.length - 1
      ? compositeFrame(project, frameIndex + 1)
      : null;

  const outW = width * scale;
  const outH = height * scale;
  const out = new Uint8ClampedArray(outW * outH * 4);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      let acc: RGBA = options.checkerboard
        ? (x + y) % 2 === 0
          ? { r: 42, g: 45, b: 54, a: 255 }
          : { r: 54, g: 58, b: 70, a: 255 }
        : { r: 0, g: 0, b: 0, a: 0 };

      if (prev && prev[idx + 3] > 0) {
        acc = blendOver(acc, {
          r: Math.round(prev[idx] * 0.4 + 60 * 0.6),
          g: Math.round(prev[idx + 1] * 0.4 + 140 * 0.6),
          b: Math.round(prev[idx + 2] * 0.4 + 255 * 0.6),
          a: Math.round(prev[idx + 3] * 0.3),
        });
      }

      if (next && next[idx + 3] > 0) {
        acc = blendOver(acc, {
          r: Math.round(next[idx] * 0.4 + 255 * 0.6),
          g: Math.round(next[idx + 1] * 0.4 + 90 * 0.6),
          b: Math.round(next[idx + 2] * 0.4 + 130 * 0.6),
          a: Math.round(next[idx + 3] * 0.25),
        });
      }

      if (base[idx + 3] > 0) {
        acc = blendOver(acc, {
          r: base[idx],
          g: base[idx + 1],
          b: base[idx + 2],
          a: base[idx + 3],
        });
      }

      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const ox = x * scale + sx;
          const oy = y * scale + sy;
          const oIdx = (oy * outW + ox) * 4;
          const isGridLine = options.grid && scale >= 4 && (sx === 0 || sy === 0);
          if (isGridLine) {
            const gridColor = blendOver(acc, { r: 255, g: 255, b: 255, a: 28 });
            out[oIdx] = gridColor.r;
            out[oIdx + 1] = gridColor.g;
            out[oIdx + 2] = gridColor.b;
            out[oIdx + 3] = gridColor.a;
          } else {
            out[oIdx] = acc.r;
            out[oIdx + 1] = acc.g;
            out[oIdx + 2] = acc.b;
            out[oIdx + 3] = acc.a;
          }
        }
      }
    }
  }

  return { width: outW, height: outH, rgba: out };
}
