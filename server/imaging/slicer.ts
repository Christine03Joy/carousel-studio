// The slicing engine: cuts a panoramic canvas into exact 9:16 slides and
// proves the result is correct (quality control) before anything is exported.
import sharp from 'sharp';
import JSZip from 'jszip';
import { sliceRects, slideFileName } from '../../shared/types.ts';

sharp.cache(false);
const PIXEL_LIMIT = 400_000_000;

export interface SliceOptions {
  slideCount: number;
  slideW: number;
  slideH: number;
  format: 'png' | 'jpg';
  jpgQuality: number; // 1..100
  projectName: string;
}

export interface QcCheck { id: string; label: string; ok: boolean; detail: string }
export interface QcReport { ok: boolean; checks: QcCheck[] }

export interface SliceResult {
  slides: { name: string; buffer: Buffer; width: number; height: number }[];
  panorama: { name: string; buffer: Buffer; width: number; height: number };
  qc: QcReport;
}

/** Peak signal-to-noise ratio between two equal-length RGBA buffers (alpha ignored). */
function psnr(a: Buffer, b: Buffer): number {
  let se = 0;
  let n = 0;
  for (let i = 0; i < a.length; i += 4) {
    for (let c = 0; c < 3; c++) { const d = a[i + c] - b[i + c]; se += d * d; }
    n += 3;
  }
  if (se === 0) return Infinity;
  return 10 * Math.log10((255 * 255) / (se / n));
}

/** Copies a rectangle out of a raw RGBA image. */
function rawRegion(src: Buffer, srcW: number, x: number, y: number, w: number, h: number): Buffer {
  const out = Buffer.alloc(w * h * 4);
  for (let row = 0; row < h; row++) {
    const s = ((y + row) * srcW + x) * 4;
    src.copy(out, row * w * 4, s, s + w * 4);
  }
  return out;
}

export async function sliceCanvas(input: Buffer, opts: SliceOptions): Promise<SliceResult> {
  const { slideCount, slideW, slideH } = opts;
  const checks: QcCheck[] = [];
  const add = (id: string, label: string, ok: boolean, detail: string) => checks.push({ id, label, ok, detail });

  const meta = await sharp(input, { limitInputPixels: PIXEL_LIMIT }).metadata();
  const W = meta.width ?? 0;
  const H = meta.height ?? 0;
  const expectedW = slideCount * slideW;

  // 5. Proportions: the canvas must already be exactly N slides wide. We never stretch to fix it.
  const propsOk = W === expectedW && H === slideH;
  add('proportions', 'Original proportions preserved (no stretching)', propsOk,
    propsOk ? `Canvas is exactly ${W} × ${H} = ${slideCount} × (${slideW} × ${slideH}).`
      : `Canvas is ${W} × ${H} but ${expectedW} × ${slideH} was expected. Nothing was stretched; fix the canvas size and export again.`);
  if (!propsOk) return { slides: [], panorama: { name: '', buffer: Buffer.alloc(0), width: W, height: H }, qc: { ok: false, checks } };

  // Flatten onto white so JPG and PNG look identical (the canvas is normally opaque already).
  const flat = sharp(input, { limitInputPixels: PIXEL_LIMIT }).flatten({ background: '#ffffff' });
  const pngSource = await flat.clone().png({ compressionLevel: 6 }).toBuffer();
  const raw = await sharp(pngSource, { limitInputPixels: PIXEL_LIMIT }).ensureAlpha().raw().toBuffer();

  // 3 + 4. Boundaries: contiguous, gap-free, overlap-free, covering every column.
  const rects = sliceRects(slideCount, slideW, slideH);
  let cursor = 0;
  let geomOk = true;
  let geomDetail = '';
  for (const r of rects) {
    if (r.x !== cursor) { geomOk = false; geomDetail = `Slide ${r.index + 1} starts at x=${r.x}, expected ${cursor}.`; break; }
    cursor = r.x + r.w;
  }
  if (geomOk && cursor !== W) { geomOk = false; geomDetail = `Slices cover ${cursor}px of ${W}px.`; }
  add('no_gaps', 'No missing pixels between slices', geomOk, geomOk ? `${slideCount} cuts at x = ${rects.map((r) => r.x).join(', ')} cover all ${W} columns.` : geomDetail);
  add('no_overlap', 'No duplicated or overlapping sections', geomOk, geomOk ? 'Each column belongs to exactly one slide.' : geomDetail);

  const ext = opts.format === 'jpg' ? 'jpg' : 'png';
  const slides: SliceResult['slides'] = [];
  for (const r of rects) {
    let img = sharp(pngSource, { limitInputPixels: PIXEL_LIMIT }).extract({ left: r.x, top: r.y, width: r.w, height: r.h });
    img = ext === 'jpg'
      ? img.jpeg({ quality: Math.min(100, Math.max(60, opts.jpgQuality)), chromaSubsampling: '4:4:4', mozjpeg: true })
      : img.png({ compressionLevel: 9 });
    const buffer = await img.toBuffer();
    const m = await sharp(buffer).metadata();
    slides.push({ name: slideFileName(opts.projectName, r.index, ext), buffer, width: m.width ?? 0, height: m.height ?? 0 });
  }

  // 1. Exact size of every slide.
  const bad = slides.filter((s) => s.width !== slideW || s.height !== slideH);
  add('size', `Every slide is exactly ${slideW} × ${slideH}`, bad.length === 0,
    bad.length === 0 ? `${slides.length} slides checked.` : `Wrong size: ${bad.map((s) => `${s.name} (${s.width}×${s.height})`).join(', ')}`);

  // 2 + 6 + 8. Decode every exported slide and compare it with its region of the original canvas.
  // Matching each slide to the correct region also proves the order and the seams.
  const lossless = ext === 'png';
  let minPsnr = Infinity;
  let orderOk = true;
  let matchOk = true;
  let seamOk = true;
  const decoded: Buffer[] = [];
  for (let i = 0; i < slides.length; i++) {
    const got = await sharp(slides[i].buffer).ensureAlpha().raw().toBuffer();
    decoded.push(got);
    const want = rawRegion(raw, W, rects[i].x, 0, slideW, slideH);
    const p = psnr(got, want);
    minPsnr = Math.min(minPsnr, p);
    if (lossless ? !got.equals(want) : p < 32) matchOk = false;
    // Order: a slide must match its own region better than its neighbours' regions.
    for (const j of [i - 1, i + 1]) {
      if (j < 0 || j >= slides.length) continue;
      const other = rawRegion(raw, W, rects[j].x, 0, slideW, slideH);
      if (!other.equals(want) && psnr(got, other) > p) orderOk = false;
    }
  }
  // Seams: the last column of slide i + first column of slide i+1 must equal the source columns either side of the cut.
  for (let i = 0; i + 1 < slides.length && lossless; i++) {
    const cut = rects[i + 1].x;
    for (let y = 0; y < slideH; y += 7) {
      const leftGot = decoded[i].readUInt32LE((y * slideW + slideW - 1) * 4);
      const rightGot = decoded[i + 1].readUInt32LE((y * slideW) * 4);
      if (leftGot !== raw.readUInt32LE((y * W + cut - 1) * 4) || rightGot !== raw.readUInt32LE((y * W + cut) * 4)) { seamOk = false; break; }
    }
  }
  const qualityNote = lossless ? 'pixel-identical (lossless PNG)' : `JPG quality, lowest PSNR ${minPsnr.toFixed(1)} dB`;
  add('order', 'Slides are in the correct order', orderOk, orderOk ? `Slide 1 → ${slides.length} match their positions left to right.` : 'A slide matched a neighbouring position better than its own.');
  add('transitions', 'Transitions between neighbouring slides preserved', seamOk && matchOk,
    lossless ? (seamOk ? `All ${Math.max(0, slides.length - 1)} seams continue exactly across the cut.` : 'A seam column did not match the original.')
      : (matchOk ? 'Seams match the original within JPG compression.' : 'JPG compression changed the image too much; use a higher quality or PNG.'));
  add('reassembly', 'Slides placed side by side recreate the full canvas', matchOk,
    matchOk ? `Reassembled ${W} × ${H} canvas matches the original: ${qualityNote}.` : `Mismatch against the original (${qualityNote}).`);

  const panorama = ext === 'jpg'
    ? await sharp(pngSource, { limitInputPixels: PIXEL_LIMIT }).jpeg({ quality: Math.min(100, Math.max(60, opts.jpgQuality)), chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer()
    : pngSource;
  const panoName = slideFileName(opts.projectName, 0, ext).replace(/_Slide_01\./, '_Full_Carousel.');

  return {
    slides,
    panorama: { name: panoName, buffer: panorama, width: W, height: H },
    qc: { ok: checks.every((c) => c.ok), checks },
  };
}

export async function buildZip(result: SliceResult, includePanorama: boolean): Promise<Buffer> {
  const zip = new JSZip();
  for (const s of result.slides) zip.file(s.name, s.buffer);
  if (includePanorama) zip.file(result.panorama.name, result.panorama.buffer);
  const report = result.qc.checks.map((c) => `${c.ok ? 'PASS' : 'FAIL'}  ${c.label}\n      ${c.detail}`).join('\n');
  zip.file('quality-check.txt', `Upload order: ${result.slides.map((s) => s.name).join(', ')}\n\n${report}\n`);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' }); // images are already compressed
}
