// Pixel helpers used by AI generation: stitching panorama tiles with soft
// seams, and pasting regenerated regions back with feathered edges.
import sharp from 'sharp';

export interface RawImage { data: Buffer; width: number; height: number }

const LIMIT = { limitInputPixels: 400_000_000 };

export async function toRaw(buf: Buffer): Promise<RawImage> {
  const { data, info } = await sharp(buf, LIMIT).rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

export function rawToPng(img: RawImage): Promise<Buffer> {
  return sharp(img.data, { raw: { width: img.width, height: img.height, channels: 4 }, ...LIMIT }).png().toBuffer();
}

export function blankRaw(width: number, height: number): RawImage {
  return { data: Buffer.alloc(width * height * 4), width, height };
}

/** Resize so it fully covers w x h (uniform scale, centre crop). Never distorts. */
export async function resizeCover(buf: Buffer, w: number, h: number): Promise<Buffer> {
  return sharp(buf, LIMIT).resize(w, h, { fit: 'cover', position: 'centre', kernel: 'lanczos3' }).png().toBuffer();
}

export function cropRaw(src: RawImage, x: number, y: number, w: number, h: number): RawImage {
  const out = blankRaw(w, h);
  for (let row = 0; row < h; row++) {
    const sy = y + row;
    if (sy < 0 || sy >= src.height) continue;
    for (let col = 0; col < w; col++) {
      const sx = x + col;
      if (sx < 0 || sx >= src.width) continue;
      src.data.copy(out.data, (row * w + col) * 4, (sy * src.width + sx) * 4, (sy * src.width + sx) * 4 + 4);
    }
  }
  return out;
}

/**
 * Paste `tile` into `canvas` at column offset `x`. Columns before `filledEnd` already
 * hold content: across the overlap the tile fades in (linear ramp) so the seam is invisible.
 */
export function blendTileHorizontal(canvas: RawImage, tile: RawImage, x: number, filledEnd: number, feather: number) {
  const rampStart = filledEnd - feather;
  for (let col = 0; col < tile.width; col++) {
    const gx = x + col;
    if (gx < 0 || gx >= canvas.width) continue;
    let a = 1;
    if (gx < filledEnd) a = feather > 0 ? Math.min(1, Math.max(0, (gx - rampStart) / feather)) : 0;
    if (a === 0) continue;
    for (let y = 0; y < Math.min(tile.height, canvas.height); y++) {
      const ti = (y * tile.width + col) * 4;
      const ci = (y * canvas.width + gx) * 4;
      for (let c = 0; c < 3; c++) canvas.data[ci + c] = Math.round(canvas.data[ci + c] * (1 - a) + tile.data[ti + c] * a);
      canvas.data[ci + 3] = 255;
    }
  }
}

/**
 * Paste `patch` (same size as the region) into `dst` at (rx, ry) with soft edges
 * `feather` px wide, so a regenerated area blends into the untouched surroundings.
 */
export function pasteFeathered(dst: RawImage, patch: RawImage, rx: number, ry: number, feather: number) {
  for (let y = 0; y < patch.height; y++) {
    const gy = ry + y;
    if (gy < 0 || gy >= dst.height) continue;
    const ey = Math.min(y, patch.height - 1 - y);
    for (let x = 0; x < patch.width; x++) {
      const gx = rx + x;
      if (gx < 0 || gx >= dst.width) continue;
      const e = Math.min(ey, x, patch.width - 1 - x);
      const a = feather > 0 ? Math.min(1, e / feather) : 1;
      const pi = (y * patch.width + x) * 4;
      const di = (gy * dst.width + gx) * 4;
      for (let c = 0; c < 3; c++) dst.data[di + c] = Math.round(dst.data[di + c] * (1 - a) + patch.data[pi + c] * a);
    }
  }
}
