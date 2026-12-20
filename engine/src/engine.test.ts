import test from "node:test";
import assert from "node:assert/strict";
import {
  createProject,
  addLayer,
  setPixels,
  drawPrimitive,
  floodFill,
  duplicateFrame,
  shiftLayer,
  compositeFrame,
  inspectFrameAscii,
  encodeFramePng,
  exportSpriteSheet,
  getBrushOffsets,
  applySymmetry,
  passesDither,
  getShapePixels,
  shadeHexColor,
  extractRegion,
  flipPixelBuffer,
  rotatePixelBuffer90,
  filterPixelPerfect,
  buildAutoOutlinePlots,
  buildReplaceColorPlots,
  setLayerProps,
  mergeLayerDown,
} from "./index.js";

test("pixel plotting, primitives, and flood fill", () => {
  const project = createProject("slime", 8, 8, ["#222034", "#63C74D"]);

  // Draw a 6x6 hollow box from (1,1) to (6,6)
  const borderCount = drawPrimitive(project, 0, "base", "rect", { x0: 1, y0: 1, x1: 6, y1: 6 }, "#222034");
  assert.equal(borderCount, 20);

  // Flood fill inside the box (4x4 = 16 pixels)
  const filled = floodFill(project, 0, "base", 3, 3, "#63C74D");
  assert.equal(filled, 16);

  // Plot two eyes
  const plotted = setPixels(project, 0, "base", [
    { x: 3, y: 3, color: "#FFFFFF" },
    { x: 5, y: 3, color: "#FFFFFF" },
  ]);
  assert.equal(plotted, 2);

  const ascii = inspectFrameAscii(project, 0);
  assert.equal(ascii.width, 8);
  assert.equal(ascii.height, 8);
  assert.ok(Object.values(ascii.legend).includes("#222034"));
  assert.ok(Object.values(ascii.legend).includes("#63C74D"));
  assert.ok(Object.values(ascii.legend).includes("#FFFFFF"));
});

test("multi-layer compositing, duplicateFrame, and shiftLayer", () => {
  const project = createProject("hero", 4, 4);
  addLayer(project, "fx");
  setPixels(project, 0, "base", [{ x: 1, y: 1, color: "#FF0000" }]);
  setPixels(project, 0, "fx", [{ x: 1, y: 1, color: "#0000FF80" }]);

  const rgba = compositeFrame(project, 0);
  const idx = (1 * 4 + 1) * 4;
  // Semi-transparent blue over opaque red -> purple-ish, opaque
  assert.equal(rgba[idx + 3], 255);
  assert.ok(rgba[idx] > 100 && rgba[idx + 2] > 100);

  duplicateFrame(project, 0);
  assert.equal(project.frames.length, 2);
  shiftLayer(project, 1, "base", 1, 0);
  assert.equal(project.frames[1].layers[0].pixels[1 * 4 + 1], null);
  assert.equal(project.frames[1].layers[0].pixels[1 * 4 + 2], "#FF0000");
});

test("PNG encoding and sprite sheet export", () => {
  const project = createProject("bounce", 8, 8);
  drawPrimitive(project, 0, "base", "filled_circle", { x0: 4, y0: 4, radius: 2 }, "#FF5500");
  duplicateFrame(project, 0);
  shiftLayer(project, 1, "base", 0, -1);

  const png = encodeFramePng(project, 0, { scale: 4, checkerboard: true, grid: true });
  // Check PNG signature
  assert.deepEqual(Array.from(png.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  // Check IHDR width & height (8 * 4 = 32)
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  assert.equal(view.getUint32(16, false), 32);
  assert.equal(view.getUint32(20, false), 32);

  const sheet = exportSpriteSheet(project, "horizontal");
  assert.equal(sheet.metadata.frames.length, 2);
  assert.equal(sheet.metadata.meta.size.w, 16);
  assert.equal(sheet.metadata.meta.size.h, 8);
  assert.deepEqual(Array.from(sheet.png.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
});

test("pro brush footprints, symmetry, dither, shapes, shading, and region transforms", () => {
  // Brush footprints
  assert.equal(getBrushOffsets(1, "circle").length, 1);
  assert.equal(getBrushOffsets(3, "square").length, 9);
  assert.ok(getBrushOffsets(3, "circle").length >= 5);

  // Symmetry X & Y on 16x16
  const mirrored = applySymmetry([{ x: 2, y: 3 }], 16, 16, true, true);
  assert.equal(mirrored.length, 4);
  assert.ok(mirrored.some((p) => p.x === 13 && p.y === 3));
  assert.ok(mirrored.some((p) => p.x === 2 && p.y === 12));
  assert.ok(mirrored.some((p) => p.x === 13 && p.y === 12));

  // Dither
  assert.equal(passesDither(0, 0, "checker"), true);
  assert.equal(passesDither(1, 0, "checker"), false);

  // Ellipse shape
  const ellipsePts = getShapePixels("ellipse", 2, 2, 10, 8);
  assert.ok(ellipsePts.length > 10);

  // Hue-shifted shading
  const lighter = shadeHexColor("#E89248", "lighten");
  const darker = shadeHexColor("#E89248", "darken");
  assert.notEqual(lighter, "#E89248");
  assert.notEqual(darker, "#E89248");

  // Selection extract, flip, rotate
  const proj = createProject("sel", 4, 4);
  setPixels(proj, 0, "base", [
    { x: 0, y: 0, color: "#FF0000" },
    { x: 1, y: 0, color: "#00FF00" },
  ]);
  const buf = extractRegion(proj.frames[0].layers[0], 4, 4, { x: 0, y: 0, w: 2, h: 2 });
  const flipped = flipPixelBuffer(buf, "h");
  assert.equal(flipped.pixels[0], "#00FF00");
  assert.equal(flipped.pixels[1], "#FF0000");

  const rotated = rotatePixelBuffer90(buf, "cw");
  assert.equal(rotated.w, 2);
  assert.equal(rotated.h, 2);
  assert.equal(rotated.pixels[1], "#FF0000");
  assert.equal(rotated.pixels[3], "#00FF00");
});

test("pixel-perfect filter, auto-outline, replace color, alpha-lock, and layer blend/merge", () => {
  // Pixel-perfect removes L-corner jaggy (1,0)
  const clean = filterPixelPerfect([
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
    { x: 2, y: 2 },
  ]);
  assert.deepEqual(clean, [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
    { x: 2, y: 2 },
  ]);

  // Auto-outline around a single center pixel -> 4 neighbors (4-way) or 8 neighbors (8-way)
  const proj = createProject("detail", 5, 5);
  setPixels(proj, 0, "base", [{ x: 2, y: 2, color: "#FF5500" }]);
  assert.equal(buildAutoOutlinePlots(proj.frames[0].layers[0], 5, 5, "#000000", 4).length, 4);
  assert.equal(buildAutoOutlinePlots(proj.frames[0].layers[0], 5, 5, "#000000", 8).length, 8);

  // Alpha-lock prevents painting transparent pixels
  setLayerProps(proj, 0, "base", { alphaLock: true });
  setPixels(proj, 0, "base", [
    { x: 0, y: 0, color: "#00FF00" },
    { x: 2, y: 2, color: "#00FF00" },
  ]);
  assert.equal(proj.frames[0].layers[0].pixels[0], null);
  assert.equal(proj.frames[0].layers[0].pixels[2 * 5 + 2], "#00FF00");

  // Replace color
  const swaps = buildReplaceColorPlots(proj.frames[0].layers[0], 5, 5, "#00FF00", "#0000FF");
  assert.equal(swaps.length, 1);

  // Layer multiply blend & merge down
  addLayer(proj, "shade");
  setLayerProps(proj, 0, "shade", { opacity: 0.5, blendMode: "multiply" });
  setPixels(proj, 0, "shade", [{ x: 2, y: 2, color: "#808080" }]);
  const rgba = compositeFrame(proj, 0);
  const idx = (2 * 5 + 2) * 4;
  // Green (#00FF00) multiplied by 50% gray at 50% opacity -> dimmer green
  assert.ok(rgba[idx + 1] > 150 && rgba[idx + 1] < 220);

  const mergedInto = mergeLayerDown(proj, 0, "shade");
  assert.equal(mergedInto, "base");
  assert.equal(proj.frames[0].layers.length, 1);
});
