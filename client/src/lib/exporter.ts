// Renders the design at full resolution in the browser, then hands it to the
// server's slicing engine (which cuts, validates and zips it).
import { SLIDE_H, SLIDE_W, type CarouselDoc } from '../../../shared/types';
import { api, type ExportResult } from './api';
import { canvasToBlob, ensureImages, renderDoc, renderToCanvas } from './render';
import { ensureFonts } from './fonts';

export const RESOLUTIONS = [
  { id: '1080', label: '1080 × 1920 (Instagram / TikTok standard)', w: 1080, h: 1920 },
  { id: '1440', label: '1440 × 2560 (sharper, 1.33×)', w: 1440, h: 2560 },
  { id: '2160', label: '2160 × 3840 (4K, 2×)', w: 2160, h: 3840 },
] as const;

const MAX_CHUNK_W = 16000; // browsers limit canvas width; render in whole-slide chunks

export interface ExportOptions {
  projectName: string;
  slideW: number;
  slideH: number;
  format: 'png' | 'jpg';
  jpgQuality: number;
  includePanorama: boolean;
}

export async function exportCarousel(doc: CarouselDoc, o: ExportOptions, onStep: (s: string) => void): Promise<ExportResult> {
  onStep('Loading fonts and images…');
  await Promise.all([ensureFonts(doc), ensureImages(doc)]);
  const scale = o.slideW / SLIDE_W;
  if (Math.abs(o.slideH / SLIDE_H - scale) > 1e-9) throw new Error('Export size must be 9:16.');
  const perChunk = Math.max(1, Math.floor(MAX_CHUNK_W / o.slideW));
  const fd = new FormData();
  const offsets: number[] = [];
  for (let start = 0; start < doc.slideCount; start += perChunk) {
    const count = Math.min(perChunk, doc.slideCount - start);
    onStep(`Rendering slides ${start + 1}–${start + count} at ${o.slideW}×${o.slideH}…`);
    const c = document.createElement('canvas');
    c.width = count * o.slideW;
    c.height = o.slideH;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Your browser could not create a canvas this large. Choose a smaller resolution.');
    renderDoc(ctx, doc, { scale, offsetX: start * SLIDE_W });
    fd.append('chunks', await canvasToBlob(c), `chunk_${start}.png`);
    offsets.push(start * o.slideW);
    c.width = c.height = 0; // free memory
  }
  fd.append('offsets', JSON.stringify(offsets));
  fd.append('options', JSON.stringify({ ...o, slideCount: doc.slideCount }));
  onStep('Slicing and running quality checks…');
  return api.exportCanvas(fd);
}

/** Half-scale render used for the AI composition review. */
export async function analysisPreview(doc: CarouselDoc): Promise<Blob> {
  await Promise.all([ensureFonts(doc), ensureImages(doc)]);
  return canvasToBlob(renderToCanvas(doc, 0.5));
}

export function fmtBytes(n: number) {
  return n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`;
}
