import {
  type HexColor,
  type Layer,
  type PixelPlot,
  bresenhamLine,
  parseHexColor,
} from "./grid.js";

export type BrushTip = "square" | "circle";
export type DitherMode = "none" | "checker" | "bayer";
export type ShapeToolType = "line" | "rect" | "filled_rect" | "ellipse" | "filled_ellipse";

export interface SelectionRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PixelBuffer {
  w: number;
  h: number;
  pixels: (HexColor | null)[];
}

/**
 * Returns relative (dx, dy) offsets for a pixel-art brush of given diameter (1..16).
 */
export function getBrushOffsets(size: number, tip: BrushTip = "circle"): { dx: number; dy: number }[] {
  const s = Math.max(1, Math.min(16, Math.round(size)));
  if (s === 1) return [{ dx: 0, dy: 0 }];

  const offsets: { dx: number; dy: number }[] = [];
  const start = -Math.floor((s - 1) / 2);
  const end = start + s - 1;
  const center = (start + end) / 2;
  const radius = s / 2;
  const rSq = radius * radius;

  for (let dy = start; dy <= end; dy++) {
    for (let dx = start; dx <= end; dx++) {
      if (tip === "square") {
        offsets.push({ dx, dy });
      } else {
        const distSq = (dx - center) * (dx - center) + (dy - center) * (dy - center);
        if (distSq <= rSq + 0.01) {
          offsets.push({ dx, dy });
        }
      }
    }
  }
  return offsets;
}

/**
 * Expands a list of anchor points with a brush footprint and deduplicates coordinates.
 */
export function stampBrushPoints(
  points: { x: number; y: number }[],
  size: number,
  tip: BrushTip,
  width: number,
  height: number
): { x: number; y: number }[] {
  const offsets = getBrushOffsets(size, tip);
  const seen = new Set<number>();
  const out: { x: number; y: number }[] = [];

  for (const pt of points) {
    for (const { dx, dy } of offsets) {
      const x = Math.round(pt.x) + dx;
      const y = Math.round(pt.y) + dy;
      if (x < 0 || x >= width || y < 0 || y >= height) continue;
      const key = y * width + x;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ x, y });
      }
    }
  }
  return out;
}

/**
 * Mirrors pixel coordinates across horizontal (X) and/or vertical (Y) symmetry axes.
 */
export function applySymmetry(
  points: { x: number; y: number }[],
  width: number,
  height: number,
  symX: boolean,
  symY: boolean
): { x: number; y: number }[] {
  if (!symX && !symY) return points;
  const seen = new Set<number>();
  const out: { x: number; y: number }[] = [];

  const push = (x: number, y: number) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const key = y * width + x;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ x, y });
    }
  };

  for (const { x, y } of points) {
    const mx = width - 1 - x;
    const my = height - 1 - y;
    push(x, y);
    if (symX) push(mx, y);
    if (symY) push(x, my);
    if (symX && symY) push(mx, my);
  }
  return out;
}

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

/**
 * Deterministic dither predicate for authentic pixel-art textures & transitions.
 */
export function passesDither(x: number, y: number, mode: DitherMode): boolean {
  if (mode === "none") return true;
  const mx = ((x % 4) + 4) % 4;
  const my = ((y % 4) + 4) % 4;
  if (mode === "checker") {
    return (mx + my) % 2 === 0;
  }
  // Bayer 25% ordered dither
  return BAYER_4X4[my][mx] < 6;
}

/**
 * Generates pixel coordinates for Line, Rect, Filled Rect, Ellipse, and Filled Ellipse.
 */
export function getShapePixels(
  shape: ShapeToolType,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { x: number; y: number }[] {
  const rx0 = Math.round(x0);
  const ry0 = Math.round(y0);
  const rx1 = Math.round(x1);
  const ry1 = Math.round(y1);

  if (shape === "line") {
    return bresenhamLine(rx0, ry0, rx1, ry1);
  }

  const minX = Math.min(rx0, rx1);
  const maxX = Math.max(rx0, rx1);
  const minY = Math.min(ry0, ry1);
  const maxY = Math.max(ry0, ry1);
  const pts: { x: number; y: number }[] = [];

  if (shape === "rect" || shape === "filled_rect") {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (shape === "filled_rect" || x === minX || x === maxX || y === minY || y === maxY) {
          pts.push({ x, y });
        }
      }
    }
    return pts;
  }

  // Pixel-accurate ellipse (bounded by [minX..maxX, minY..maxY])
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const a = Math.max(0.5, (maxX - minX) / 2);
  const b = Math.max(0.5, (maxY - minY) / 2);

  if (shape === "filled_ellipse") {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const nx = (x - cx) / (a + 0.25);
        const ny = (y - cy) / (b + 0.25);
        if (nx * nx + ny * ny <= 1.0) {
          pts.push({ x, y });
        }
      }
    }
    return pts;
  }

  // Hollow ellipse outline: cells inside outer ellipse that have a 4-neighbor outside
  const inside = new Set<string>();
  const key = (x: number, y: number) => `${x},${y}`;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const nx = (x - cx) / (a + 0.25);
      const ny = (y - cy) / (b + 0.25);
      if (nx * nx + ny * ny <= 1.0) {
        inside.add(key(x, y));
      }
    }
  }
  for (const k of inside) {
    const [x, y] = k.split(",").map(Number);
    if (
      !inside.has(key(x + 1, y)) ||
      !inside.has(key(x - 1, y)) ||
      !inside.has(key(x, y + 1)) ||
      !inside.has(key(x, y - 1))
    ) {
      pts.push({ x, y });
    }
  }
  return pts;
}

/**
 * Hue-shifted pixel-art shading: lightens toward warm yellow, darkens toward cool blue-violet.
 */
export function shadeHexColor(
  hex: HexColor,
  mode: "lighten" | "darken",
  amount = 0.14
): HexColor {
  const { r, g, b, a } = parseHexColor(hex);
  if (a === 0) return hex;

  // Convert RGB (0..1) -> HSL
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  let l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h *= 60;
  }

  // Hue shift toward yellow (60deg) when lightening, toward indigo-blue (240deg) when darkening
  const targetHue = mode === "lighten" ? 55 : 245;
  let diff = ((targetHue - h + 540) % 360) - 180;
  const hueStep = Math.sign(diff) * Math.min(Math.abs(diff), 12);
  if (s > 0.08) {
    h = (h + hueStep + 360) % 360;
  }

  l = mode === "lighten" ? Math.min(0.97, l + amount) : Math.max(0.05, l - amount);
  s = mode === "lighten" ? Math.max(0.05, s - amount * 0.15) : Math.min(0.95, s + amount * 0.2);

  // Convert HSL -> RGB
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hk = h / 360;
  const outR = Math.round(hue2rgb(p, q, hk + 1 / 3) * 255);
  const outG = Math.round(hue2rgb(p, q, hk) * 255);
  const outB = Math.round(hue2rgb(p, q, hk - 1 / 3) * 255);

  const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).toUpperCase().padStart(2, "0");
  return a === 255
    ? `#${toHex(outR)}${toHex(outG)}${toHex(outB)}`
    : `#${toHex(outR)}${toHex(outG)}${toHex(outB)}${toHex(a)}`;
}

/**
 * Extracts a rectangular region of pixels from a layer.
 */
export function extractRegion(
  layer: Layer,
  width: number,
  height: number,
  rect: SelectionRect
): PixelBuffer {
  const pixels: (HexColor | null)[] = new Array(rect.w * rect.h).fill(null);
  for (let dy = 0; dy < rect.h; dy++) {
    for (let dx = 0; dx < rect.w; dx++) {
      const sx = rect.x + dx;
      const sy = rect.y + dy;
      if (sx >= 0 && sx < width && sy >= 0 && sy < height) {
        pixels[dy * rect.w + dx] = layer.pixels[sy * width + sx];
      }
    }
  }
  return { w: rect.w, h: rect.h, pixels };
}

/**
 * Builds PixelPlot[] to clear a rectangular region on a layer.
 */
export function buildClearRegionPlots(
  rect: SelectionRect,
  width: number,
  height: number
): PixelPlot[] {
  const plots: PixelPlot[] = [];
  for (let dy = 0; dy < rect.h; dy++) {
    for (let dx = 0; dx < rect.w; dx++) {
      const x = rect.x + dx;
      const y = rect.y + dy;
      if (x >= 0 && x < width && y >= 0 && y < height) {
        plots.push({ x, y, color: null });
      }
    }
  }
  return plots;
}

/**
 * Builds PixelPlot[] to stamp a PixelBuffer onto a layer at (destX, destY).
 */
export function buildPasteRegionPlots(
  buffer: PixelBuffer,
  destX: number,
  destY: number,
  width: number,
  height: number,
  skipTransparent = true
): PixelPlot[] {
  const plots: PixelPlot[] = [];
  for (let dy = 0; dy < buffer.h; dy++) {
    for (let dx = 0; dx < buffer.w; dx++) {
      const color = buffer.pixels[dy * buffer.w + dx];
      if (skipTransparent && color === null) continue;
      const x = destX + dx;
      const y = destY + dy;
      if (x >= 0 && x < width && y >= 0 && y < height) {
        plots.push({ x, y, color });
      }
    }
  }
  return plots;
}

/**
 * Flips a PixelBuffer horizontally or vertically.
 */
export function flipPixelBuffer(buffer: PixelBuffer, axis: "h" | "v"): PixelBuffer {
  const pixels: (HexColor | null)[] = new Array(buffer.w * buffer.h).fill(null);
  for (let y = 0; y < buffer.h; y++) {
    for (let x = 0; x < buffer.w; x++) {
      const dstX = axis === "h" ? buffer.w - 1 - x : x;
      const dstY = axis === "v" ? buffer.h - 1 - y : y;
      pixels[dstY * buffer.w + dstX] = buffer.pixels[y * buffer.w + x];
    }
  }
  return { w: buffer.w, h: buffer.h, pixels };
}

/**
 * Rotates a PixelBuffer 90 degrees clockwise or counter-clockwise.
 */
export function rotatePixelBuffer90(
  buffer: PixelBuffer,
  dir: "cw" | "ccw" = "cw"
): PixelBuffer {
  const outW = buffer.h;
  const outH = buffer.w;
  const pixels: (HexColor | null)[] = new Array(outW * outH).fill(null);
  for (let y = 0; y < buffer.h; y++) {
    for (let x = 0; x < buffer.w; x++) {
      const dstX = dir === "cw" ? buffer.h - 1 - y : y;
      const dstY = dir === "cw" ? x : buffer.w - 1 - x;
      pixels[dstY * outW + dstX] = buffer.pixels[y * buffer.w + x];
    }
  }
  return { w: outW, h: outH, pixels };
}

/**
 * Aseprite-style Pixel-Perfect stroke filter:
 * Removes L-shaped double-pixel "jaggies" from a 1px stroke path so diagonal curves stay crisp.
 */
export function filterPixelPerfect(
  path: { x: number; y: number }[]
): { x: number; y: number }[] {
  if (path.length < 3) return path;
  const out: { x: number; y: number }[] = [path[0]];

  for (let i = 1; i < path.length; i++) {
    const curr = path[i];
    const prev = out[out.length - 1];
    if (curr.x === prev.x && curr.y === prev.y) continue;

    if (out.length >= 2) {
      const prev2 = out[out.length - 2];
      const isCorner =
        (prev.x === prev2.x && prev.y !== prev2.y && curr.y === prev.y && curr.x !== prev.x) ||
        (prev.y === prev2.y && prev.x !== prev2.x && curr.x === prev.x && curr.y !== prev.y);
      if (isCorner && Math.abs(curr.x - prev2.x) === 1 && Math.abs(curr.y - prev2.y) === 1) {
        out.pop();
      }
    }
    out.push(curr);
  }
  return out;
}

/**
 * Generates crisp 1px pixel-art outline plots around all opaque pixels on a layer.
 * connectivity = 4 gives clean classic outlines without bulky corners; 8 gives bold sticker outlines.
 */
export function buildAutoOutlinePlots(
  layer: Layer,
  width: number,
  height: number,
  outlineColor: HexColor,
  connectivity: 4 | 8 = 4
): PixelPlot[] {
  const dirs =
    connectivity === 4
      ? [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]
      : [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ];

  const plots: PixelPlot[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (layer.pixels[y * width + x] !== null) continue;
      let touchesOpaque = false;
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < width && ny >= 0 && ny < height && layer.pixels[ny * width + nx] !== null) {
          touchesOpaque = true;
          break;
        }
      }
      if (touchesOpaque) {
        plots.push({ x, y, color: outlineColor });
      }
    }
  }
  return plots;
}

/**
 * Builds PixelPlot[] to replace every occurrence of `fromColor` with `toColor` on a layer.
 */
export function buildReplaceColorPlots(
  layer: Layer,
  width: number,
  height: number,
  fromColor: HexColor,
  toColor: HexColor | null
): PixelPlot[] {
  const target = fromColor.toUpperCase();
  const plots: PixelPlot[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const c = layer.pixels[y * width + x];
      if (c && c.toUpperCase() === target) {
        plots.push({ x, y, color: toColor });
      }
    }
  }
  return plots;
}
