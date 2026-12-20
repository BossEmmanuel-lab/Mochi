import { zlibSync } from "fflate";
import { RenderOptions, SpriteProject, renderFrameRgba } from "./grid.js";

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  view.setUint32(8 + data.length, crc, false);
  return chunk;
}

/**
 * Encodes an RGBA pixel buffer (width * height * 4) into a standard compressed PNG.
 */
export function encodeRgbaToPng(
  width: number,
  height: number,
  rgba: Uint8Array | Uint8ClampedArray
): Uint8Array {
  if (rgba.length !== width * height * 4) {
    throw new Error(`Expected RGBA length ${width * height * 4}, got ${rgba.length}`);
  }

  // Build IHDR chunk
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  // Prepend filter byte 0 (None) to each scanline
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }

  const compressed = zlibSync(raw, { level: 6 });

  const ihdrChunk = makeChunk("IHDR", ihdr);
  const idatChunk = makeChunk("IDAT", compressed);
  const iendChunk = makeChunk("IEND", new Uint8Array(0));

  const out = new Uint8Array(
    PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length
  );
  let offset = 0;
  out.set(PNG_SIGNATURE, offset);
  offset += PNG_SIGNATURE.length;
  out.set(ihdrChunk, offset);
  offset += ihdrChunk.length;
  out.set(idatChunk, offset);
  offset += idatChunk.length;
  out.set(iendChunk, offset);

  return out;
}

export function encodeFramePng(
  project: SpriteProject,
  frameIndex: number,
  options: RenderOptions = {}
): Uint8Array {
  const { width, height, rgba } = renderFrameRgba(project, frameIndex, options);
  return encodeRgbaToPng(width, height, rgba);
}

/**
 * Renders all frames side-by-side into a single PNG so models can visually
 * verify animation consistency across frames.
 */
export function encodeContactSheetPng(
  project: SpriteProject,
  options: RenderOptions = {}
): Uint8Array {
  const frameCount = project.frames.length;
  const rendered = project.frames.map((_, idx) => renderFrameRgba(project, idx, options));
  const fw = rendered[0].width;
  const fh = rendered[0].height;
  const gap = Math.max(2, Math.round((options.scale ?? 1) / 2));
  const totalW = fw * frameCount + gap * (frameCount - 1);
  const totalH = fh;
  const sheet = new Uint8ClampedArray(totalW * totalH * 4);

  // Dark separator background
  for (let i = 0; i < sheet.length; i += 4) {
    sheet[i] = 20;
    sheet[i + 1] = 22;
    sheet[i + 2] = 28;
    sheet[i + 3] = 255;
  }

  for (let f = 0; f < frameCount; f++) {
    const src = rendered[f].rgba;
    const xOff = f * (fw + gap);
    for (let y = 0; y < fh; y++) {
      for (let x = 0; x < fw; x++) {
        const sIdx = (y * fw + x) * 4;
        const dIdx = (y * totalW + (xOff + x)) * 4;
        sheet[dIdx] = src[sIdx];
        sheet[dIdx + 1] = src[sIdx + 1];
        sheet[dIdx + 2] = src[sIdx + 2];
        sheet[dIdx + 3] = src[sIdx + 3];
      }
    }
  }

  return encodeRgbaToPng(totalW, totalH, sheet);
}
