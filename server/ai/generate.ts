// AI generation pipeline: design plan -> one continuous panorama -> editable carousel document.
import sharp from 'sharp';
import { chooseSize, type ImageProvider } from './providers/types.ts';
import { blendTileHorizontal, blankRaw, cropRaw, pasteFeathered, rawToPng, resizeCover, toRaw } from '../imaging/blend.ts';
import type { DesignPlan } from './design.ts';
import { SLIDE_H, SLIDE_W, newId } from '../../shared/types.ts';
import type { CarouselDoc, Layer, TextLayer } from '../../shared/types.ts';

const SLIDE_RATIO = SLIDE_W / SLIDE_H;

export type Progress = (msg: string) => void;

/** Reference images are sent as PNG, at most 1536 px on the long edge. */
export async function prepReferences(bufs: Buffer[]): Promise<Buffer[]> {
  return Promise.all(bufs.slice(0, 8).map((b) => sharp(b).rotate().resize(1536, 1536, { fit: 'inside', withoutEnlargement: true }).png().toBuffer()));
}

function panoramaPrompt(plan: DesignPlan, style: string, slideCount: number, part?: { from: number; to: number; index: number; total: number }) {
  const slides = plan.slides.filter((s) => !part || (s.slide >= part.from && s.slide <= part.to));
  const lines = [
    `${style} style. One seamless, continuous ultra-wide panoramic artwork that will be cut into ${slideCount} vertical 9:16 panels for a social media carousel.`,
    plan.panoramaPrompt,
    part ? `This image is section ${part.index} of ${part.total} of the panorama, showing panels ${part.from}-${part.to}. Continue the existing scene seamlessly: identical lighting, horizon height, perspective, colour grading and style.` : '',
    `Left to right: ${slides.map((s) => `[panel ${s.slide}] ${s.scene}`).join(' ')}`,
    plan.palette.length ? `Colour palette: ${plan.palette.join(', ')}.` : '',
    'Keep faces, people, vehicles and products fully inside a panel, away from the vertical panel boundaries. Leave calm negative space for headlines.',
    'Absolutely no text, letters, numbers, logos, watermarks, borders, frames or panel dividers in the image.',
  ];
  return lines.filter(Boolean).join('\n');
}

/**
 * Paints the whole carousel as ONE image when the provider allows the aspect ratio,
 * otherwise as overlapping tiles where each new tile is out-painted from the previous one
 * and blended across the overlap. Returns a PNG of exactly slideCount*1080 x 1920.
 */
export async function generatePanorama(provider: ImageProvider, plan: DesignPlan, style: string, slideCount: number, references: Buffer[], progress: Progress): Promise<Buffer> {
  const targetW = slideCount * SLIDE_W;
  const ratio = slideCount * SLIDE_RATIO;
  const lim = provider.limits;

  if (lim.custom && ratio <= lim.maxRatio) {
    const [w, h] = chooseSize(lim, ratio);
    progress(`Painting the full ${slideCount}-slide panorama in one pass (${w}×${h})…`);
    const img = await provider.generate({ prompt: panoramaPrompt(plan, style, slideCount), width: w, height: h, references });
    progress('Upscaling to export resolution…');
    return resizeCover(img, targetW, SLIDE_H);
  }

  // Tiled out-painting.
  const [tw, th] = lim.custom ? chooseSize(lim, Math.min(lim.maxRatio * 0.8, 4 * SLIDE_RATIO)) : chooseSize(lim, 1.5);
  const totalW = Math.round(ratio * th);
  const overlap = Math.round(tw * 0.35);
  const xs: number[] = [0];
  while (xs[xs.length - 1] + tw < totalW) xs.push(Math.min(xs[xs.length - 1] + tw - overlap, totalW - tw));
  const canvas = blankRaw(totalW, th);
  const slideAt = (px: number) => Math.min(slideCount, Math.max(1, Math.floor(px / (th * SLIDE_RATIO)) + 1));
  let filledEnd = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    const part = { from: slideAt(x), to: slideAt(x + tw - 1), index: i + 1, total: xs.length };
    progress(`Painting panorama section ${i + 1} of ${xs.length} (slides ${part.from}–${part.to})…`);
    const prompt = panoramaPrompt(plan, style, slideCount, part);
    let tileBuf: Buffer;
    if (i === 0) {
      tileBuf = await provider.generate({ prompt, width: tw, height: th, references });
    } else {
      // Known pixels on the left, transparent (to be painted) on the right.
      const known = cropRaw(canvas, x, 0, tw, th);
      for (let col = Math.max(0, filledEnd - x); col < tw; col++) for (let y = 0; y < th; y++) known.data[(y * tw + col) * 4 + 3] = 0;
      const png = await rawToPng(known);
      tileBuf = await provider.edit({ prompt, width: tw, height: th, image: png, mask: png, references: references.slice(0, 3) });
    }
    const tile = await toRaw(await sharp(tileBuf).resize(tw, th, { fit: 'cover' }).png().toBuffer());
    blendTileHorizontal(canvas, tile, x, filledEnd, Math.round(Math.max(0, filledEnd - x) * 0.7));
    filledEnd = x + tw;
  }
  progress('Upscaling to export resolution…');
  return resizeCover(await rawToPng(canvas), targetW, SLIDE_H);
}

/**
 * Regenerates a rectangle of an image (asset pixel coordinates) with surrounding context,
 * then pastes only that rectangle back with feathered edges. Returns the new full image (PNG).
 */
export async function regenerateRegion(provider: ImageProvider, source: Buffer, region: { x: number; y: number; w: number; h: number }, prompt: string, style: string): Promise<Buffer> {
  const src = await toRaw(source);
  const r = {
    x: Math.max(0, Math.round(region.x)),
    y: Math.max(0, Math.round(region.y)),
    w: 0,
    h: 0,
  };
  r.w = Math.min(src.width - r.x, Math.round(region.w));
  r.h = Math.min(src.height - r.y, Math.round(region.h));
  if (r.w < 16 || r.h < 16) throw Object.assign(new Error('Selected area is too small.'), { status: 400 });

  // Context window: the region plus 50% on each side, inside the image, at a ratio the provider accepts.
  const pad = Math.round(Math.max(r.w, r.h) * 0.5);
  let cx0 = Math.max(0, r.x - pad), cy0 = Math.max(0, r.y - pad);
  let cx1 = Math.min(src.width, r.x + r.w + pad), cy1 = Math.min(src.height, r.y + r.h + pad);
  const [gw, gh] = chooseSize(provider.limits, (cx1 - cx0) / (cy1 - cy0), 1536);
  const want = gw / gh;
  // Grow the shorter dimension to match the generation ratio exactly (no distortion).
  if ((cx1 - cx0) / (cy1 - cy0) < want) {
    const need = Math.min(src.width, Math.round((cy1 - cy0) * want));
    const mid = (cx0 + cx1) / 2;
    cx0 = Math.max(0, Math.round(mid - need / 2)); cx1 = Math.min(src.width, cx0 + need); cx0 = Math.max(0, cx1 - need);
    if (cx1 - cx0 < need) { const hh = Math.round((cx1 - cx0) / want); const m = (cy0 + cy1) / 2; cy0 = Math.max(0, Math.round(m - hh / 2)); cy1 = Math.min(src.height, cy0 + hh); }
  } else {
    const need = Math.min(src.height, Math.round((cx1 - cx0) / want));
    const mid = (cy0 + cy1) / 2;
    cy0 = Math.max(0, Math.round(mid - need / 2)); cy1 = Math.min(src.height, cy0 + need); cy0 = Math.max(0, cy1 - need);
    if (cy1 - cy0 < need) { const ww = Math.round((cy1 - cy0) * want); const m = (cx0 + cx1) / 2; cx0 = Math.max(0, Math.round(m - ww / 2)); cx1 = Math.min(src.width, cx0 + ww); }
  }
  // Make sure the context still contains the whole region.
  cx0 = Math.min(cx0, r.x); cy0 = Math.min(cy0, r.y); cx1 = Math.max(cx1, r.x + r.w); cy1 = Math.max(cy1, r.y + r.h);
  const cw = cx1 - cx0, ch = cy1 - cy0;

  const ctx = cropRaw(src, cx0, cy0, cw, ch);
  const ctxPng = await sharp(await rawToPng(ctx)).resize(gw, gh, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
  const maskRaw = blankRaw(gw, gh);
  maskRaw.data.fill(255);
  const sx = gw / cw, sy = gh / ch;
  const mx0 = Math.floor((r.x - cx0) * sx), my0 = Math.floor((r.y - cy0) * sy);
  const mx1 = Math.ceil((r.x + r.w - cx0) * sx), my1 = Math.ceil((r.y + r.h - cy0) * sy);
  for (let y = my0; y < my1; y++) for (let x = mx0; x < mx1; x++) maskRaw.data[(y * gw + x) * 4 + 3] = 0;
  const mask = await rawToPng(maskRaw);

  const out = await provider.edit({
    prompt: `${style} style. Repaint only the masked area: ${prompt}. Match the surrounding image exactly in lighting, perspective, colour grading, grain and style so the edit is invisible. No text, logos or watermarks.`,
    width: gw,
    height: gh,
    image: ctxPng,
    mask,
  });
  const back = await toRaw(await sharp(out).resize(cw, ch, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer());
  const patch = cropRaw(back, r.x - cx0, r.y - cy0, r.w, r.h);
  pasteFeathered(src, patch, r.x, r.y, Math.max(4, Math.round(Math.min(r.w, r.h) * 0.06)));
  return rawToPng(src);
}

/** Turns a design plan (+ optional panorama and logo assets) into an editable document. */
export function buildDoc(plan: DesignPlan, slideCount: number, panoramaAssetId: string, logo: { id: string; width: number; height: number } | null): CarouselDoc {
  const layers: Layer[] = [];
  const W = slideCount * SLIDE_W;
  if (panoramaAssetId) {
    layers.push({ id: newId('l'), name: 'AI panorama', type: 'image', role: 'background', assetId: panoramaAssetId, x: 0, y: 0, w: W, h: SLIDE_H, rotation: 0, opacity: 1 });
  }
  for (const c of plan.connectors) {
    const a = Math.min(c.fromSlide, c.toSlide), b = Math.max(c.fromSlide, c.toSlide);
    const x = (a - 1) * SLIDE_W + SLIDE_W * 0.1;
    const w = (b - a + 1) * SLIDE_W - SLIDE_W * 0.2;
    const h = Math.max(c.strokeWidth, (c.heightPct / 100) * SLIDE_H);
    layers.push({
      id: newId('l'), name: c.shape === 'wave' ? 'Connecting wave' : 'Connecting line', type: 'shape', shape: c.shape,
      x, y: (c.yPct / 100) * SLIDE_H - h / 2, w, h, rotation: 0, opacity: 0.9,
      fill: '', stroke: c.color, strokeWidth: c.strokeWidth, radius: 0, waves: Math.max(1, b - a + 1),
    });
  }
  for (const t of plan.textLayers) {
    const heading = t.role === 'headline' || t.role === 'cta';
    const layer: TextLayer = {
      id: newId('l'),
      name: `${t.role[0].toUpperCase()}${t.role.slice(1)} · slide ${t.slide}`,
      type: 'text',
      text: t.text,
      x: (t.slide - 1) * SLIDE_W + (t.xPct / 100) * SLIDE_W,
      y: (t.yPct / 100) * SLIDE_H,
      w: (t.wPct / 100) * SLIDE_W,
      h: t.fontSize * 1.2,
      rotation: 0,
      opacity: 1,
      fontFamily: heading ? plan.headingFont : plan.bodyFont,
      fontSize: t.fontSize,
      fontWeight: t.fontWeight,
      italic: false,
      color: t.color,
      align: t.align,
      lineHeight: heading ? 1.05 : 1.3,
      letterSpacing: t.uppercase ? 2 : 0,
      uppercase: t.uppercase,
      shadow: t.shadow,
      allowSpan: t.spanToSlide > t.slide,
    };
    if (!layer.allowSpan) {
      // Keep it inside its slide.
      const s0 = (t.slide - 1) * SLIDE_W + 40, s1 = t.slide * SLIDE_W - 40;
      layer.w = Math.min(layer.w, s1 - s0);
      layer.x = Math.min(Math.max(layer.x, s0), s1 - layer.w);
    }
    layers.push(layer);
  }
  if (logo && plan.logoSlide > 0) {
    const lw = 260, lh = (logo.height / Math.max(1, logo.width)) * lw;
    layers.push({ id: newId('l'), name: 'Logo', type: 'image', role: 'logo', assetId: logo.id, x: (plan.logoSlide - 1) * SLIDE_W + (SLIDE_W - lw) / 2, y: SLIDE_H - lh - 150, w: lw, h: lh, rotation: 0, opacity: 1 });
  }
  return {
    slideCount,
    background: { kind: 'linear', angle: plan.background.angle, stops: plan.background.colors.map((c, i, a) => ({ offset: a.length === 1 ? 0 : i / (a.length - 1), color: c })) },
    layers,
  };
}
