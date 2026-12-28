// Image-generation provider interface. Add a new provider by implementing this
// and registering it in providers/index.ts - nothing else in the app changes.

export interface SizeLimits {
  /** Provider accepts arbitrary WIDTHxHEIGHT within these limits. */
  custom: boolean;
  multiple: number;
  maxEdge: number;
  minPixels: number;
  maxPixels: number;
  maxRatio: number; // widest allowed width/height (and tallest 1/maxRatio)
  /** Used when custom === false. */
  fixedSizes: [number, number][];
}

export interface GenerateRequest {
  prompt: string;
  width: number;
  height: number;
  /** Reference images (style, subject, product, logo). */
  references?: Buffer[];
}

export interface EditRequest extends GenerateRequest {
  /** PNG to edit, exactly width x height. */
  image: Buffer;
  /** PNG mask, same size: fully transparent pixels = area to repaint. */
  mask: Buffer;
}

export interface ImageProvider {
  id: string;
  label: string;
  model: string;
  configured(): boolean;
  limits: SizeLimits;
  generate(req: GenerateRequest): Promise<Buffer>;
  edit(req: EditRequest): Promise<Buffer>;
}

export class ProviderError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 502) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** Best generation size for an aspect ratio (width / height) under the provider's limits. */
export function chooseSize(limits: SizeLimits, ratio: number, maxHeight = 1920): [number, number] {
  if (!limits.custom) {
    let best = limits.fixedSizes[0];
    for (const s of limits.fixedSizes) {
      if (Math.abs(Math.log((s[0] / s[1]) / ratio)) < Math.abs(Math.log((best[0] / best[1]) / ratio))) best = s;
    }
    return best;
  }
  const r = Math.min(limits.maxRatio, Math.max(1 / limits.maxRatio, ratio));
  const m = limits.multiple;
  let h = Math.min(maxHeight, limits.maxEdge, limits.maxEdge / r, Math.sqrt(limits.maxPixels / r));
  h = Math.floor(h / m) * m;
  let w = Math.round((h * r) / m) * m;
  while ((w > limits.maxEdge || w * h > limits.maxPixels) && h > m) { h -= m; w = Math.round((h * r) / m) * m; }
  while (w * h < limits.minPixels) { h += m; w = Math.round((h * r) / m) * m; }
  return [w, h];
}
