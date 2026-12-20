import { SpriteProject, compositeFrame } from "./grid.js";

const SYMBOLS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnopqrstuvwxyz@#$%&*+=-~";

export interface AsciiInspection {
  frameIndex: number;
  width: number;
  height: number;
  legend: Record<string, string>;
  grid: string;
}

function rgbaToHex(r: number, g: number, b: number, a: number): string {
  const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, "0");
  if (a === 255) return `#${hex(r)}${hex(g)}${hex(b)}`;
  return `#${hex(r)}${hex(g)}${hex(b)}${hex(a)}`;
}

/**
 * Produces a compact ASCII representation of a composited frame along with
 * a color legend so an AI model can verify exact (x, y) pixel coordinates.
 */
export function inspectFrameAscii(project: SpriteProject, frameIndex: number): AsciiInspection {
  const rgba = compositeFrame(project, frameIndex);
  const { width, height } = project;
  const colorToSymbol = new Map<string, string>();
  const legend: Record<string, string> = { ".": "transparent" };
  let nextSym = 0;

  const rows: string[] = [];
  const headerTens =
    "    " +
    Array.from({ length: width }, (_, x) => (x % 10 === 0 ? String(Math.floor(x / 10) % 10) : " ")).join("");
  const headerOnes =
    "    " + Array.from({ length: width }, (_, x) => String(x % 10)).join("");
  rows.push(headerTens);
  rows.push(headerOnes);

  for (let y = 0; y < height; y++) {
    let row = `${String(y).padStart(2, " ")}: `;
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const a = rgba[idx + 3];
      if (a === 0) {
        row += ".";
      } else {
        const hex = rgbaToHex(rgba[idx], rgba[idx + 1], rgba[idx + 2], a);
        let sym = colorToSymbol.get(hex);
        if (!sym) {
          sym = SYMBOLS[nextSym % SYMBOLS.length];
          nextSym++;
          colorToSymbol.set(hex, sym);
          legend[sym] = hex;
        }
        row += sym;
      }
    }
    rows.push(row);
  }

  return {
    frameIndex,
    width,
    height,
    legend,
    grid: rows.join("\n"),
  };
}
