import { SpriteProject, compositeFrame } from "./grid.js";
import { encodeRgbaToPng } from "./png.js";

export type SpriteSheetLayout = "horizontal" | "vertical" | "grid";

export interface SpriteSheetFrameMeta {
  filename: string;
  frame: { x: number; y: number; w: number; h: number };
  rotated: false;
  trimmed: false;
  spriteSourceSize: { x: number; y: number; w: number; h: number };
  sourceSize: { w: number; h: number };
  duration: number;
}

export interface SpriteSheetMetadata {
  frames: SpriteSheetFrameMeta[];
  meta: {
    app: string;
    version: string;
    image: string;
    format: "RGBA8888";
    size: { w: number; h: number };
    scale: string;
    layers: { name: string }[];
  };
}

export interface SpriteSheetExport {
  png: Uint8Array;
  metadata: SpriteSheetMetadata;
}

/**
 * Exports a SpriteProject into a deterministic PNG sprite sheet and
 * Aseprite/Godot/Unity-compatible JSON metadata.
 */
export function exportSpriteSheet(
  project: SpriteProject,
  layout: SpriteSheetLayout = "horizontal",
  columns?: number
): SpriteSheetExport {
  const count = project.frames.length;
  const fw = project.width;
  const fh = project.height;

  let cols: number;
  let rows: number;
  if (layout === "horizontal") {
    cols = count;
    rows = 1;
  } else if (layout === "vertical") {
    cols = 1;
    rows = count;
  } else {
    cols = columns && columns > 0 ? Math.min(count, Math.round(columns)) : Math.ceil(Math.sqrt(count));
    rows = Math.ceil(count / cols);
  }

  const sheetW = cols * fw;
  const sheetH = rows * fh;
  const sheetRgba = new Uint8ClampedArray(sheetW * sheetH * 4);
  const framesMeta: SpriteSheetFrameMeta[] = [];

  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const xOff = col * fw;
    const yOff = row * fh;
    const frameRgba = compositeFrame(project, i);

    for (let y = 0; y < fh; y++) {
      const srcStart = y * fw * 4;
      const dstStart = ((yOff + y) * sheetW + xOff) * 4;
      sheetRgba.set(frameRgba.subarray(srcStart, srcStart + fw * 4), dstStart);
    }

    framesMeta.push({
      filename: `${project.name}_${i}.png`,
      frame: { x: xOff, y: yOff, w: fw, h: fh },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: fw, h: fh },
      sourceSize: { w: fw, h: fh },
      duration: project.frames[i].durationMs,
    });
  }

  const png = encodeRgbaToPng(sheetW, sheetH, sheetRgba);
  const metadata: SpriteSheetMetadata = {
    frames: framesMeta,
    meta: {
      app: "MOCHI",
      version: "0.1.0",
      image: `${project.name}.png`,
      format: "RGBA8888",
      size: { w: sheetW, h: sheetH },
      scale: "1",
      layers: (project.frames[0]?.layers ?? []).map((l) => ({ name: l.name })),
    },
  };

  return { png, metadata };
}
