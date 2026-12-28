// One renderer for everything: editor, previews and full-resolution export all draw
// through renderDoc(), so the exported slices are exactly what the editor shows.
import { SLIDE_H, SLIDE_W, type CarouselDoc, type Layer, type ShapeLayer, type TextLayer } from '../../../shared/types';
import { nearestWeight } from './fonts';

// ---------------- Image cache ----------------
const images = new Map<string, HTMLImageElement>();
const pending = new Map<string, Promise<HTMLImageElement>>();
const listeners = new Set<() => void>();

// Images live in this browser's storage; each is exposed to <img>/canvas through a cached object URL.
import { getAssetBlob } from './store';
const urls = new Map<string, string>();
export function assetUrlSync(id: string): string { return urls.get(id) ?? ''; }
export async function assetObjectUrl(id: string): Promise<string> {
  let u = urls.get(id);
  if (!u) {
    const blob = await getAssetBlob(id);
    if (!blob) throw new Error('Image missing from this browser');
    u = URL.createObjectURL(blob);
    urls.set(id, u);
  }
  return u;
}
export function onImageLoaded(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }

export function loadImage(id: string): Promise<HTMLImageElement> {
  const ready = images.get(id);
  if (ready) return Promise.resolve(ready);
  let p = pending.get(id);
  if (!p) {
    p = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => { images.set(id, img); pending.delete(id); listeners.forEach((f) => f()); resolve(img); };
      img.onerror = () => { pending.delete(id); reject(new Error(`Image ${id} failed to load`)); };
      assetObjectUrl(id).then((u) => { img.src = u; }, () => { pending.delete(id); reject(new Error(`Image ${id} is missing`)); });
    });
    pending.set(id, p);
  }
  return p;
}
function getImage(id: string): HTMLImageElement | null {
  const img = images.get(id);
  if (!img) loadImage(id).catch(() => {});
  return img ?? null;
}
export async function ensureImages(doc: CarouselDoc) {
  await Promise.all(doc.layers.filter((l) => l.type === 'image').map((l) => loadImage((l as { assetId: string }).assetId)));
}

// ---------------- Text layout ----------------
const measureCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
const mctx = measureCanvas?.getContext('2d') ?? null;

export function fontString(l: TextLayer, size = l.fontSize) {
  return `${l.italic ? 'italic ' : ''}${nearestWeight(l.fontFamily, l.fontWeight)} ${size}px "${l.fontFamily}"`;
}

interface TextLayout { lines: string[]; lineH: number; height: number; widths: number[] }
const layoutCache = new Map<string, TextLayout>();

export function layoutText(l: TextLayer): TextLayout {
  const key = [l.text, l.fontFamily, l.fontWeight, l.italic, l.fontSize, l.w, l.lineHeight, l.letterSpacing, l.uppercase, document.fonts?.status].join('|');
  const hit = layoutCache.get(key);
  if (hit) return hit;
  const ctx = mctx!;
  ctx.font = fontString(l);
  (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${l.letterSpacing}px`;
  const text = l.uppercase ? l.text.toUpperCase() : l.text;
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    const words = para.split(/(\s+)/).filter((w) => w.length);
    let line = '';
    for (const w of words) {
      const test = line + w;
      if (line && ctx.measureText(test.trimEnd()).width > l.w) {
        lines.push(line.trimEnd());
        line = w.trimStart();
        // A single word longer than the box is kept on its own line (never cut mid-word).
      } else line = test;
    }
    lines.push(line.trimEnd());
  }
  const lineH = l.fontSize * l.lineHeight;
  const widths = lines.map((s) => ctx.measureText(s).width);
  const out = { lines, lineH, height: Math.max(lineH, lines.length * lineH), widths };
  if (layoutCache.size > 500) layoutCache.clear();
  layoutCache.set(key, out);
  return out;
}

/** Real bounds of a layer in canvas units (text height comes from its layout). */
export function layerBounds(l: Layer) {
  if (l.type === 'text') return { x: l.x, y: l.y, w: l.w, h: layoutText(l).height };
  return { x: l.x, y: l.y, w: l.w, h: l.h };
}

/** Visible ink width of text (for boundary checks, tighter than the box). */
export function textInkBounds(l: TextLayer) {
  const lay = layoutText(l);
  const maxW = Math.max(0, ...lay.widths);
  const x = l.align === 'left' ? l.x : l.align === 'right' ? l.x + l.w - maxW : l.x + (l.w - maxW) / 2;
  return { x, y: l.y, w: maxW, h: lay.height };
}

// ---------------- Drawing ----------------
export interface RenderOptions {
  /** output pixels per canvas unit */
  scale: number;
  /** canvas-unit x of the left edge of the output (for rendering one slide or a chunk) */
  offsetX?: number;
  hideIds?: Set<string>;
  /** extra translation in output pixels (editor pan) */
  tx?: number;
  ty?: number;
}

export function renderDoc(ctx: CanvasRenderingContext2D, doc: CarouselDoc, opt: RenderOptions) {
  const W = doc.slideCount * SLIDE_W;
  const H = SLIDE_H;
  const ox = opt.offsetX ?? 0;
  ctx.save();
  ctx.setTransform(opt.scale, 0, 0, opt.scale, (opt.tx ?? 0) - ox * opt.scale, opt.ty ?? 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  ctx.clip();
  drawBackground(ctx, doc, W, H);
  for (const l of doc.layers) {
    if (l.hidden || opt.hideIds?.has(l.id)) continue;
    drawLayer(ctx, l);
  }
  ctx.restore();
}

function drawBackground(ctx: CanvasRenderingContext2D, doc: CarouselDoc, W: number, H: number) {
  const bg = doc.background;
  if (bg.kind === 'solid') {
    ctx.fillStyle = bg.color;
  } else {
    const a = ((bg.angle - 90) * Math.PI) / 180; // CSS convention: 90deg = left -> right
    const len = Math.abs(W * Math.cos(a)) + Math.abs(H * Math.sin(a));
    const cx = W / 2, cy = H / 2;
    const dx = (Math.cos(a) * len) / 2, dy = (Math.sin(a) * len) / 2;
    const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    for (const s of bg.stops) g.addColorStop(Math.min(1, Math.max(0, s.offset)), s.color);
    ctx.fillStyle = g;
  }
  ctx.fillRect(0, 0, W, H);
}

export function drawLayer(ctx: CanvasRenderingContext2D, l: Layer) {
  const b = layerBounds(l);
  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, l.opacity));
  ctx.translate(b.x + b.w / 2, b.y + b.h / 2);
  if (l.rotation) ctx.rotate((l.rotation * Math.PI) / 180);
  if (l.type === 'image') {
    const img = getImage(l.assetId);
    if (l.flipX) ctx.scale(-1, 1);
    if (img) ctx.drawImage(img, -b.w / 2, -b.h / 2, b.w, b.h);
    else { ctx.fillStyle = 'rgba(128,128,160,0.25)'; ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); }
  } else if (l.type === 'text') {
    drawText(ctx, l, b.w, b.h);
  } else {
    drawShape(ctx, l, b.w, b.h);
  }
  ctx.restore();
}

function drawText(ctx: CanvasRenderingContext2D, l: TextLayer, w: number, h: number) {
  const lay = layoutText(l);
  ctx.font = fontString(l);
  (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${l.letterSpacing}px`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  if (l.boxColor) {
    const pad = l.fontSize * 0.35;
    ctx.fillStyle = l.boxColor;
    ctx.beginPath();
    ctx.roundRect(-w / 2 - pad, -h / 2 - pad * 0.6, w + pad * 2, h + pad * 1.2, pad);
    ctx.fill();
  }
  if (l.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = l.fontSize * 0.18;
    ctx.shadowOffsetY = l.fontSize * 0.05;
  }
  ctx.fillStyle = l.color;
  lay.lines.forEach((line, i) => {
    const lw = lay.widths[i];
    const x = l.align === 'left' ? -w / 2 : l.align === 'right' ? w / 2 - lw : -lw / 2;
    ctx.fillText(line, x, -h / 2 + lay.lineH * (i + 0.5));
  });
}

function drawShape(ctx: CanvasRenderingContext2D, l: ShapeLayer, w: number, h: number) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (l.shape === 'rect') ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(l.radius, w / 2, h / 2));
  else if (l.shape === 'ellipse') ctx.ellipse(0, 0, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
  else if (l.shape === 'line') { ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); }
  else {
    const periods = Math.max(0.5, l.waves ?? 2);
    const amp = h / 2 - l.strokeWidth / 2;
    const steps = Math.max(32, Math.round(w / 8));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = -w / 2 + t * w;
      const y = Math.sin(t * periods * Math.PI * 2) * amp;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
  }
  if (l.fill && (l.shape === 'rect' || l.shape === 'ellipse')) { ctx.fillStyle = l.fill; ctx.fill(); }
  if (l.stroke && l.strokeWidth > 0) { ctx.strokeStyle = l.stroke; ctx.lineWidth = l.strokeWidth; ctx.stroke(); }
}

// ---------------- Off-screen renders ----------------
export function renderToCanvas(doc: CarouselDoc, scale: number, offsetX = 0, widthUnits = doc.slideCount * SLIDE_W): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(widthUnits * scale);
  c.height = Math.round(SLIDE_H * scale);
  const ctx = c.getContext('2d')!;
  renderDoc(ctx, doc, { scale, offsetX });
  return c;
}

export function canvasToBlob(c: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), type, quality));
}
