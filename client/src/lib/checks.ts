// Built-in composition checks (work without any AI) and the code that applies
// a suggestion's action to the document.
import { SLIDE_H, SLIDE_W, newId, type Analysis, type CarouselDoc, type ImageLayer, type Layer, type Subject, type Suggestion, type SuggestionAction } from '../../../shared/types';
import { layerBounds, textInkBounds } from './render';

export const SAFE_MARGIN = 48; // canvas units kept clear of slide edges

const NO_ACTION: SuggestionAction = { type: 'none', layerId: '', dx: 0, dy: 0, scale: 1, fontSize: 0, color: '', connector: { shape: 'line', x: 0, y: 0, w: 0, h: 0, color: '', strokeWidth: 0 } };
const act = (a: Partial<SuggestionAction>): SuggestionAction => ({ ...NO_ACTION, ...a });

function local(key: string, s: Omit<Suggestion, 'id' | 'source' | 'status'>): Suggestion {
  return { ...s, id: `local:${key}`, source: 'local', status: 'open' };
}

const slideOf = (x: number) => Math.floor(x / SLIDE_W) + 1;
const boundariesCrossed = (x0: number, x1: number, n: number) => {
  const out: number[] = [];
  for (let k = 1; k < n; k++) if (x0 < k * SLIDE_W - 1 && x1 > k * SLIDE_W + 1) out.push(k);
  return out;
};

/** dx that moves [x0,x1] fully inside the slide holding most of it (with margin). */
function dxIntoSlide(x0: number, x1: number, n: number) {
  const w = x1 - x0;
  let best = 1, bestOverlap = -1;
  for (let k = 1; k <= n; k++) {
    const o = Math.min(x1, k * SLIDE_W) - Math.max(x0, (k - 1) * SLIDE_W);
    if (o > bestOverlap) { bestOverlap = o; best = k; }
  }
  const s0 = (best - 1) * SLIDE_W + SAFE_MARGIN, s1 = best * SLIDE_W - SAFE_MARGIN;
  if (w > s1 - s0) return { dx: s0 + (s1 - s0 - w) / 2 - x0, slide: best, fits: false };
  if (x0 < s0) return { dx: s0 - x0, slide: best, fits: true };
  if (x1 > s1) return { dx: s1 - x1, slide: best, fits: true };
  return { dx: 0, slide: best, fits: true };
}

/** dx that moves [x0,x1] inside slide k (with margin), or null if it is too wide. */
function dxIntoGivenSlide(x0: number, x1: number, k: number): number | null {
  const s0 = (k - 1) * SLIDE_W + SAFE_MARGIN, s1 = k * SLIDE_W - SAFE_MARGIN;
  if (x1 - x0 > s1 - s0) return null;
  return x0 < s0 ? s0 - x0 : x1 > s1 ? s1 - x1 : 0;
}

export function runLocalChecks(doc: CarouselDoc, subjects: Subject[] = [], exportScale = 1, assetSizes: Record<string, { width: number; height: number }> = {}): Suggestion[] {
  const n = doc.slideCount;
  const W = n * SLIDE_W;
  const out: Suggestion[] = [];
  const bgImage = doc.layers.find((l) => l.type === 'image' && l.role === 'background' && !l.hidden) as ImageLayer | undefined;

  for (const l of doc.layers) {
    if (l.hidden) continue;
    const b = l.type === 'text' ? textInkBounds(l) : layerBounds(l);
    const x0 = b.x, x1 = b.x + b.w;
    const label = l.type === 'text' ? `“${l.text.slice(0, 32)}${l.text.length > 32 ? '…' : ''}”` : l.name;

    if (l.type === 'text' || (l.type === 'image' && l.role === 'logo')) {
      // Cut off by the canvas edges.
      if (x0 < 0 || x1 > W || b.y < 0 || b.y + b.h > SLIDE_H) {
        const dx = x0 < 0 ? SAFE_MARGIN - x0 : x1 > W ? W - SAFE_MARGIN - x1 : 0;
        const dy = b.y < 0 ? SAFE_MARGIN - b.y : b.y + b.h > SLIDE_H ? SLIDE_H - SAFE_MARGIN - (b.y + b.h) : 0;
        out.push(local(`edge:${l.id}`, {
          title: `${label} runs off the canvas`, detail: 'Part of it will be cut off in the exported slides. Move it back inside.',
          category: 'cropping', severity: 'high', slides: [Math.min(n, Math.max(1, slideOf(Math.max(0, Math.min(W - 1, x0)))))], action: act({ type: 'move_layer', layerId: l.id, dx, dy }),
        }));
        continue;
      }
      const crossed = boundariesCrossed(x0, x1, n);
      const intentional = l.type === 'text' && l.allowSpan;
      if (crossed.length && !intentional) {
        let fix = dxIntoSlide(x0, x1, n);
        if (l.type === 'text' && fix.fits) {
          // Move the whole text box (not just the visible words) so later edits cannot spill over again.
          const boxFix = dxIntoGivenSlide(l.x, l.x + l.w, fix.slide);
          if (boxFix !== null) fix = { ...fix, dx: boxFix };
        }
        out.push(local(`split:${l.id}`, {
          title: `${label} is split between slides ${crossed[0]} and ${crossed[0] + 1}`,
          detail: fix.fits
            ? `Viewers will see it cut in half when swiping. Move it ${Math.abs(Math.round(fix.dx))} px ${fix.dx < 0 ? 'left' : 'right'} so it sits fully in slide ${fix.slide}${l.type === 'text' ? ', or mark it as intentional continuous typography' : ''}.`
            : `It is wider than one slide. Make it smaller, or mark it as intentional continuous typography.`,
          category: 'cropping', severity: 'high', slides: [crossed[0], crossed[0] + 1],
          action: fix.fits ? act({ type: 'move_layer', layerId: l.id, dx: fix.dx }) : act({ type: 'resize_layer', layerId: l.id, scale: Math.max(0.3, (SLIDE_W - 2 * SAFE_MARGIN) / (x1 - x0)) }),
        }));
        continue;
      }
      if (!crossed.length) {
        const k = slideOf((x0 + x1) / 2);
        const s0 = (k - 1) * SLIDE_W, s1 = k * SLIDE_W;
        if (x0 - s0 < SAFE_MARGIN - 1 || s1 - x1 < SAFE_MARGIN - 1) {
          const fix = dxIntoSlide(x0, x1, n);
          if (fix.fits && Math.abs(fix.dx) >= 1) out.push(local(`margin:${l.id}`, {
            title: `${label} is very close to the edge of slide ${k}`,
            detail: `Keep at least ${SAFE_MARGIN} px from slide edges so it never looks cramped or cropped by the app UI.`,
            category: 'spacing', severity: 'low', slides: [k], action: act({ type: 'move_layer', layerId: l.id, dx: fix.dx }),
          }));
        }
      }
    }

    if (l.type === 'image') {
      const a = assetSizes[l.assetId];
      if (a && a.width > 0) {
        const up = (b.w * exportScale) / a.width;
        if (up > 1.6) out.push(local(`res:${l.id}:${exportScale}`, {
          title: `${l.name || 'Image'} is enlarged ${up.toFixed(1)}×`,
          detail: `The source is ${a.width}×${a.height}px; at this export size it will look soft. Use a larger image or a smaller export resolution.`,
          category: 'other', severity: up > 2.5 ? 'medium' : 'low', slides: slidesTouched(x0, x1, n), action: NO_ACTION,
        }));
      }
    }
  }

  // Background image should reach every edge, otherwise the plain background shows through.
  if (bgImage && !bgImage.rotation) {
    const b = layerBounds(bgImage);
    if (b.x > 0.5 || b.y > 0.5 || b.x + b.w < W - 0.5 || b.y + b.h < SLIDE_H - 0.5) {
      out.push(local(`cover:${bgImage.id}:${n}`, {
        title: 'The background image does not cover the whole carousel',
        detail: 'Some slides show the plain background colour at the edges. Fill the canvas with the image (keeps proportions, may crop a little).',
        category: 'balance', severity: 'medium', slides: slidesTouched(0, W, n).filter((k) => (k - 1) * SLIDE_W < b.x || k * SLIDE_W > b.x + b.w),
        action: act({ type: 'cover_canvas', layerId: bgImage.id }),
      }));
    }
  }

  // AI-detected subjects cut by a boundary.
  subjects.forEach((s, i) => {
    if (s.kind === 'text' || s.importance === 'low') return;
    const x0 = s.box.x, x1 = s.box.x + s.box.w;
    const crossed = boundariesCrossed(x0, x1, n);
    if (!crossed.length) return;
    const cut = crossed[0] * SLIDE_W;
    const minSide = Math.min(cut - x0, x1 - cut) / s.box.w;
    if (minSide < 0.12) return; // barely touches the boundary
    const fix = dxIntoSlide(x0, x1, n);
    out.push(local(`subject:${i}:${Math.round(x0)}`, {
      title: `${cap(s.kind)} “${s.label}” is cut by the boundary between slides ${crossed[0]} and ${crossed[0] + 1}`,
      detail: fix.fits && bgImage
        ? `Shift the whole composition ${Math.abs(Math.round(fix.dx))} px ${fix.dx < 0 ? 'left' : 'right'} so it sits inside slide ${fix.slide} (all layers move together).`
        : 'It is too wide for one slide. If it is not a deliberate bridging element, regenerate or reposition it.',
      category: 'cropping', severity: s.kind === 'face' || s.importance === 'high' ? 'high' : 'medium', slides: [crossed[0], crossed[0] + 1],
      action: fix.fits && bgImage ? act({ type: 'shift_composition', dx: fix.dx }) : NO_ACTION,
    }));
  });

  // Completely empty slides (only the plain background).
  for (let k = 1; k <= n; k++) {
    const any = doc.layers.some((l) => { if (l.hidden) return false; const b = layerBounds(l); return b.x < k * SLIDE_W && b.x + b.w > (k - 1) * SLIDE_W; });
    if (!any) out.push(local(`empty:${k}:${n}`, { title: `Slide ${k} is empty`, detail: 'Only the background shows here. Add imagery, text or a connecting element so the story continues.', category: 'balance', severity: 'medium', slides: [k], action: NO_ACTION }));
  }

  const rank = { high: 0, medium: 1, low: 2 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

function slidesTouched(x0: number, x1: number, n: number) {
  const out: number[] = [];
  for (let k = 1; k <= n; k++) if (x0 < k * SLIDE_W && x1 > (k - 1) * SLIDE_W) out.push(k);
  return out;
}
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Applies a suggestion's action. Returns the new doc (and updated subjects for shifts). */
export function applyAction(doc: CarouselDoc, a: SuggestionAction, analysis?: Analysis | null): { doc: CarouselDoc; analysis?: Analysis | null } {
  const mapLayer = (id: string, f: (l: Layer) => Layer) => ({ ...doc, layers: doc.layers.map((l) => (l.id === id ? f(l) : l)) });
  switch (a.type) {
    case 'move_layer':
      return { doc: mapLayer(a.layerId, (l) => ({ ...l, x: l.x + a.dx, y: l.y + a.dy })) };
    case 'resize_layer':
      return {
        doc: mapLayer(a.layerId, (l) => {
          const b = layerBounds(l);
          const s = a.scale > 0 ? a.scale : 1;
          const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
          if (l.type === 'text') return { ...l, fontSize: l.fontSize * s, w: l.w * s, x: cx - (l.w * s) / 2, y: cy - (b.h * s) / 2 };
          return { ...l, w: l.w * s, h: l.h * s, x: cx - (l.w * s) / 2, y: cy - (l.h * s) / 2 };
        }),
      };
    case 'set_text_style':
      return { doc: mapLayer(a.layerId, (l) => (l.type === 'text' ? { ...l, fontSize: a.fontSize > 0 ? a.fontSize : l.fontSize, color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : l.color } : l)) };
    case 'add_connector': {
      const c = a.connector;
      if (c.w <= 0) return { doc };
      const layer: Layer = {
        id: newId('l'), name: `Connector (${c.shape})`, type: 'shape', shape: c.shape,
        x: c.x, y: c.y, w: c.w, h: Math.max(c.h, c.strokeWidth || 4), rotation: 0, opacity: 0.9,
        fill: c.shape === 'rect' || c.shape === 'ellipse' ? (c.color || '#ffffff') : '',
        stroke: c.shape === 'wave' || c.shape === 'line' ? (c.color || '#ffffff') : '',
        strokeWidth: c.strokeWidth || 6, radius: 0, waves: Math.max(1, Math.round(c.w / SLIDE_W)),
      };
      // Insert just above the background image so text stays on top.
      const idx = doc.layers.findIndex((l) => l.type === 'text');
      const layers = [...doc.layers];
      layers.splice(idx < 0 ? layers.length : idx, 0, layer);
      return { doc: { ...doc, layers } };
    }
    case 'shift_composition':
      return {
        doc: { ...doc, layers: doc.layers.map((l) => ({ ...l, x: l.x + a.dx })) },
        analysis: analysis ? { ...analysis, subjects: analysis.subjects.map((s) => ({ ...s, box: { ...s.box, x: s.box.x + a.dx } })) } : analysis,
      };
    case 'cover_canvas':
      return { doc: mapLayer(a.layerId, (l) => coverCanvas(l, doc.slideCount)) };
    default:
      return { doc };
  }
}

/** Scale (uniformly) and centre a layer so it covers the full canvas. Never distorts. */
export function coverCanvas(l: Layer, slideCount: number): Layer {
  const W = slideCount * SLIDE_W;
  const s = Math.max(W / l.w, SLIDE_H / l.h);
  const w = l.w * s, h = l.h * s;
  return { ...l, w, h, x: (W - w) / 2, y: (SLIDE_H - h) / 2, rotation: 0 };
}
export function containCanvas(l: Layer, slideCount: number): Layer {
  const W = slideCount * SLIDE_W;
  const s = Math.min(W / l.w, SLIDE_H / l.h);
  const w = l.w * s, h = l.h * s;
  return { ...l, w, h, x: (W - w) / 2, y: (SLIDE_H - h) / 2, rotation: 0 };
}
