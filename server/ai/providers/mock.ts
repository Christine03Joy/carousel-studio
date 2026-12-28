// Test-only provider (IMAGE_PROVIDER=mock): draws a smooth synthetic landscape so the
// generation pipeline (tiling, stitching, regeneration) can be tested without an API key.
// It is NOT AI - the app labels it clearly as a test provider.
import sharp from 'sharp';
import type { EditRequest, GenerateRequest, ImageProvider } from './types.ts';

function hash(s: string) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

async function paint(w: number, h: number, seed: number): Promise<Buffer> {
  const data = Buffer.alloc(w * h * 3);
  const hue = (seed % 360) / 360;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = y / h;
      const horizon = 0.62 + 0.06 * Math.sin((x / w) * Math.PI * 3 + seed);
      const i = (y * w + x) * 3;
      if (t < horizon) {
        data[i] = 40 + 120 * t + 60 * hue; data[i + 1] = 60 + 90 * t; data[i + 2] = 140 + 80 * (1 - t);
      } else {
        data[i] = 30 + 40 * hue; data[i + 1] = 50 + 60 * (1 - t); data[i + 2] = 60;
      }
    }
  }
  return sharp(data, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

export const mockProvider: ImageProvider = {
  id: 'mock',
  label: 'Test pattern (not AI)',
  model: 'mock',
  configured: () => true,
  limits: { custom: true, multiple: 16, maxEdge: 3840, minPixels: 655_360, maxPixels: 8_294_400, maxRatio: 3, fixedSizes: [[1536, 1024]] },
  generate: (req: GenerateRequest) => paint(req.width, req.height, hash(req.prompt) % 1000),
  async edit(req: EditRequest) {
    // Keep unmasked pixels, paint the masked area.
    const fresh = await paint(req.width, req.height, hash(req.prompt) % 1000);
    return sharp(fresh).composite([{ input: req.image }]).png().toBuffer();
  },
};
