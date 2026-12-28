// Claude as art director: plans one continuous panoramic design, and reviews compositions.
import sharp from 'sharp';
import { askClaudeJson, imageBlock } from './claude.ts';
import { FONT_FAMILIES, SLIDE_W, SLIDE_H, newId } from '../../shared/types.ts';
import type { Brief, Layer, Subject, Suggestion, SuggestionAction } from '../../shared/types.ts';
import type Anthropic from '@anthropic-ai/sdk';

// ---------------- Design plan ----------------

export interface DesignPlan {
  title: string;
  concept: string;
  panoramaPrompt: string;
  slides: { slide: number; scene: string; purpose: string }[];
  palette: string[];
  headingFont: string;
  bodyFont: string;
  textLayers: {
    slide: number;
    spanToSlide: number;
    role: 'headline' | 'subhead' | 'body' | 'cta' | 'label';
    text: string;
    xPct: number;
    yPct: number;
    wPct: number;
    fontSize: number;
    fontWeight: number;
    color: string;
    align: 'left' | 'center' | 'right';
    uppercase: boolean;
    shadow: boolean;
  }[];
  connectors: { shape: 'wave' | 'line'; fromSlide: number; toSlide: number; yPct: number; heightPct: number; color: string; strokeWidth: number }[];
  background: { angle: number; colors: string[] };
  logoSlide: number;
}

const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'concept', 'panoramaPrompt', 'slides', 'palette', 'headingFont', 'bodyFont', 'textLayers', 'connectors', 'background', 'logoSlide'],
  properties: {
    title: { type: 'string' },
    concept: { type: 'string' },
    panoramaPrompt: { type: 'string' },
    slides: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['slide', 'scene', 'purpose'], properties: { slide: { type: 'integer' }, scene: { type: 'string' }, purpose: { type: 'string' } } },
    },
    palette: { type: 'array', items: { type: 'string' } },
    headingFont: { type: 'string', enum: [...FONT_FAMILIES] },
    bodyFont: { type: 'string', enum: [...FONT_FAMILIES] },
    textLayers: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['slide', 'spanToSlide', 'role', 'text', 'xPct', 'yPct', 'wPct', 'fontSize', 'fontWeight', 'color', 'align', 'uppercase', 'shadow'],
        properties: {
          slide: { type: 'integer' },
          spanToSlide: { type: 'integer' },
          role: { type: 'string', enum: ['headline', 'subhead', 'body', 'cta', 'label'] },
          text: { type: 'string' },
          xPct: { type: 'number' },
          yPct: { type: 'number' },
          wPct: { type: 'number' },
          fontSize: { type: 'number' },
          fontWeight: { type: 'integer' },
          color: { type: 'string' },
          align: { type: 'string', enum: ['left', 'center', 'right'] },
          uppercase: { type: 'boolean' },
          shadow: { type: 'boolean' },
        },
      },
    },
    connectors: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['shape', 'fromSlide', 'toSlide', 'yPct', 'heightPct', 'color', 'strokeWidth'],
        properties: {
          shape: { type: 'string', enum: ['wave', 'line'] },
          fromSlide: { type: 'integer' },
          toSlide: { type: 'integer' },
          yPct: { type: 'number' },
          heightPct: { type: 'number' },
          color: { type: 'string' },
          strokeWidth: { type: 'number' },
        },
      },
    },
    background: { type: 'object', additionalProperties: false, required: ['angle', 'colors'], properties: { angle: { type: 'number' }, colors: { type: 'array', items: { type: 'string' } } } },
    logoSlide: { type: 'integer' },
  },
};

const PLAN_SYSTEM = `You are the senior art director of a carousel design studio. You design ONE continuous panoramic artwork for Instagram/TikTok carousels: N vertical 9:16 slides (each ${SLIDE_W}×${SLIDE_H}) placed side by side form a single ${'N×' + SLIDE_W}×${SLIDE_H} canvas. When a viewer swipes, the scene must flow: the background, horizon line, light direction, colour grade, architecture, roads, paths, waves and decorative lines continue across every boundary. Never design N separate posters.

Rules:
- panoramaPrompt is a single, rich prompt for an image model that will paint the ENTIRE wide canvas at once. Describe the scene left to right, mention that it is one seamless ultra-wide panorama with consistent lighting, perspective, colour grading and camera height. Place important subjects (faces, people, cars, products) clearly INSIDE a slide, never on a boundary (boundaries are at 1/N, 2/N, … of the width). Reserve calm negative space where text will sit. The image must contain NO text, letters, logos, watermarks or UI.
- slides: one entry per slide describing what that part of the panorama shows and its storytelling purpose (hook, build-up, reveal, proof, call to action...).
- textLayers are separate, crisp, editable text boxes on top of the image (the image model must not draw them). Positions are percentages of ONE slide: xPct/yPct = top-left corner (0-100), wPct = box width (10-90). fontSize is in px on a ${SLIDE_W}×${SLIDE_H} slide (headline 90-180, subhead 44-70, body 32-44, cta 40-56). Keep text at least 6% away from slide edges so nothing is cropped. Only for deliberate continuous typography set spanToSlide = slide + 1 and then xPct/wPct are percentages of ONE slide width but the box may extend into the next slide (wPct up to 190). Otherwise spanToSlide = slide. Use the user's headlines exactly when provided. Keep copy short and punchy.
- Choose fonts only from the allowed list. Colours as #RRGGBB with strong contrast against the image area behind them.
- connectors: optional graphic lines/waves that run across boundaries to tie slides together (yPct/heightPct are percentages of slide height). Use 0-2. Return [] if the imagery already connects strongly.
- background: a gradient (angle in degrees, 2-4 colours) used as a fallback and visible where no image covers the canvas.
- logoSlide: which slide shows the brand logo (usually the last), or 0 if no logo was provided.`;

export async function planDesign(brief: Brief, slideCount: number, references: Buffer[], hasLogo: boolean, imagesEnabled: boolean) {
  const content: Anthropic.ContentBlockParam[] = [];
  for (let i = 0; i < references.length && i < 6; i++) {
    const jpg = await sharp(references[i]).resize(1024, 1024, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer();
    content.push({ type: 'text', text: `Reference image ${i + 1}:` }, imageBlock(jpg));
  }
  content.push({
    type: 'text',
    text: [
      `Number of slides: ${slideCount} (canvas ${slideCount * SLIDE_W}×${SLIDE_H}).`,
      `Creative brief: ${brief.prompt || '(none given - propose a strong concept that fits the style)'}`,
      `Visual style: ${brief.style}`,
      brief.headlines.length ? `Headlines / copy to use (in order): ${brief.headlines.map((h, i) => `${i + 1}. ${h}`).join(' ')}` : 'No copy provided: write short, professional copy.',
      brief.brandColors.length ? `Brand colours: ${brief.brandColors.join(', ')}` : 'No brand colours: choose a cohesive palette.',
      hasLogo ? 'A brand logo will be placed by the app; choose logoSlide and leave space for it.' : 'No logo. logoSlide = 0.',
      references.length ? 'Use the reference images for subject, product, mood and style. Keep the same subjects recognisable.' : '',
      imagesEnabled ? '' : 'IMPORTANT: no image model is available. The design will be built only from the gradient background, connectors and text, so make those carry the design (use 1-2 bold connectors).',
    ].filter(Boolean).join('\n'),
  });
  const { data, model } = await askClaudeJson<DesignPlan>({ purpose: 'design_plan', system: PLAN_SYSTEM, content, schema: PLAN_SCHEMA, effort: 'medium' });
  return { plan: sanitizePlan(data, slideCount), model };
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(v) ? v : a));
const color = (c: string, d: string) => (HEX.test(c) ? c : d);

function sanitizePlan(p: DesignPlan, n: number): DesignPlan {
  p.palette = (p.palette || []).filter((c) => HEX.test(c)).slice(0, 8);
  if (!FONT_FAMILIES.includes(p.headingFont as never)) p.headingFont = 'Playfair Display';
  if (!FONT_FAMILIES.includes(p.bodyFont as never)) p.bodyFont = 'Inter';
  p.textLayers = (p.textLayers || []).filter((t) => t.text?.trim()).map((t) => {
    const slide = clamp(Math.round(t.slide), 1, n);
    const spanToSlide = clamp(Math.round(t.spanToSlide), slide, Math.min(n, slide + 1));
    return {
      ...t,
      slide,
      spanToSlide,
      xPct: clamp(t.xPct, 0, 95),
      yPct: clamp(t.yPct, 0, 95),
      wPct: clamp(t.wPct, 10, spanToSlide > slide ? 190 : 94),
      fontSize: clamp(t.fontSize, 20, 260),
      fontWeight: clamp(Math.round(t.fontWeight / 100) * 100, 300, 900),
      color: color(t.color, '#ffffff'),
    };
  });
  p.connectors = (p.connectors || []).slice(0, 3).map((c) => ({
    ...c,
    fromSlide: clamp(Math.round(c.fromSlide), 1, n),
    toSlide: clamp(Math.round(c.toSlide), 1, n),
    yPct: clamp(c.yPct, 0, 100),
    heightPct: clamp(c.heightPct, 0.5, 60),
    color: color(c.color, '#ffffff'),
    strokeWidth: clamp(c.strokeWidth, 2, 40),
  }));
  const bg = (p.background?.colors || []).filter((c) => HEX.test(c));
  p.background = { angle: clamp(p.background?.angle ?? 90, 0, 360), colors: bg.length >= 2 ? bg.slice(0, 4) : ['#0f172a', '#312e81'] };
  p.logoSlide = clamp(Math.round(p.logoSlide || 0), 0, n);
  return p;
}

// ---------------- Composition analysis ----------------

interface RawSuggestion {
  title: string;
  detail: string;
  category: Suggestion['category'];
  severity: Suggestion['severity'];
  slides: number[];
  action: SuggestionAction;
}
interface RawAnalysis {
  score: number;
  summary: string;
  subjects: { label: string; kind: Subject['kind']; importance: Subject['importance']; slide: number; x: number; y: number; w: number; h: number }[];
  suggestions: RawSuggestion[];
}

const ANALYSIS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['score', 'summary', 'subjects', 'suggestions'],
  properties: {
    score: { type: 'integer' },
    summary: { type: 'string' },
    subjects: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'kind', 'importance', 'slide', 'x', 'y', 'w', 'h'],
        properties: {
          label: { type: 'string' },
          kind: { type: 'string', enum: ['face', 'person', 'vehicle', 'product', 'text', 'logo', 'object'] },
          importance: { type: 'string', enum: ['high', 'medium', 'low'] },
          slide: { type: 'integer' },
          x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' },
        },
      },
    },
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'detail', 'category', 'severity', 'slides', 'action'],
        properties: {
          title: { type: 'string' },
          detail: { type: 'string' },
          category: { type: 'string', enum: ['cropping', 'balance', 'transition', 'hierarchy', 'text', 'spacing', 'color', 'other'] },
          severity: { type: 'string', enum: ['high', 'medium', 'low'] },
          slides: { type: 'array', items: { type: 'integer' } },
          action: {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'layerId', 'dx', 'dy', 'scale', 'fontSize', 'color', 'connector'],
            properties: {
              type: { type: 'string', enum: ['none', 'move_layer', 'resize_layer', 'set_text_style', 'add_connector', 'shift_composition'] },
              layerId: { type: 'string' },
              dx: { type: 'number' }, dy: { type: 'number' }, scale: { type: 'number' }, fontSize: { type: 'number' },
              color: { type: 'string' },
              connector: {
                type: 'object',
                additionalProperties: false,
                required: ['shape', 'x', 'y', 'w', 'h', 'color', 'strokeWidth'],
                properties: {
                  shape: { type: 'string', enum: ['wave', 'line', 'rect', 'ellipse'] },
                  x: { type: 'number' }, y: { type: 'number' }, w: { type: 'number' }, h: { type: 'number' },
                  color: { type: 'string' }, strokeWidth: { type: 'number' },
                },
              },
            },
          },
        },
      },
    },
  },
};

const ANALYSIS_SYSTEM = `You are a meticulous art director reviewing a seamless social-media carousel BEFORE it is sliced. The full canvas is N slides of ${SLIDE_W}×${SLIDE_H} canvas units side by side; slide k spans x = (k-1)·${SLIDE_W} … k·${SLIDE_W}. You receive:
- one preview image per slide (540×960 px = half scale),
- one "seam" preview per boundary (540×960 px): the right half of slide k next to the left half of slide k+1; the cut is the vertical centre line,
- the layer list with ids and bounds in canvas units (layers are bottom → top).

Find: important subjects (faces, people, vehicles, products, headlines/text, logos, key details) - give each one's box in the SLIDE preview's pixel coordinates (0-540, 0-960) and its slide number; anything a boundary cuts awkwardly (a face, a product or a word split between two slides is bad unless it is clearly deliberate continuous typography or a deliberately bridging object); weak transitions; empty or unbalanced slides; poor hierarchy or contrast; text too close to edges.

Suggestions must be specific and actionable ("Move the headline 120 px left so it sits fully inside slide 2"). Prefer actions the app can apply automatically:
- move_layer: layerId + dx/dy in canvas units.
- resize_layer: layerId + scale (e.g. 0.85), keeps the centre.
- set_text_style: layerId of a text layer + fontSize (0 = unchanged) and/or color (#RRGGBB or "" = unchanged).
- add_connector: a new decorative element in canvas units (wave/line across a boundary, or a rect/ellipse accent).
- shift_composition: moves EVERY layer by dx (same as moving all slide boundaries the other way) - use when the main image subject sits on a boundary and the background image is a layer.
- none: advice the user must do by hand (e.g. regenerate a region).
Fill unused action fields with: layerId "", dx 0, dy 0, scale 1, fontSize 0, color "", connector {shape "line", x 0, y 0, w 0, h 0, color "", strokeWidth 0}. Only reference layer ids that exist. Give 3-10 suggestions, most important first. score = overall design quality 0-100. Be honest; do not invent problems.`;

export async function analyzeComposition(slideJpegs: Buffer[], seamJpegs: Buffer[], layers: Layer[], slideCount: number) {
  const content: Anthropic.ContentBlockParam[] = [];
  slideJpegs.forEach((b, i) => content.push({ type: 'text', text: `Slide ${i + 1} preview:` }, imageBlock(b)));
  seamJpegs.forEach((b, i) => content.push({ type: 'text', text: `Seam between slide ${i + 1} and slide ${i + 2} (cut at the centre line):` }, imageBlock(b)));
  const layerList = layers.filter((l) => !l.hidden).map((l) => ({
    id: l.id,
    type: l.type,
    name: l.name,
    ...(l.type === 'text' ? { text: l.text.slice(0, 200), fontSize: l.fontSize, color: l.color, intentionalSpan: l.allowSpan } : {}),
    ...(l.type === 'image' ? { role: l.role ?? 'photo' } : {}),
    bounds: { x: Math.round(l.x), y: Math.round(l.y), w: Math.round(l.w), h: Math.round(l.h) },
    slides: slidesTouched(l.x, l.w, slideCount),
  }));
  content.push({ type: 'text', text: `Slides: ${slideCount}. Canvas ${slideCount * SLIDE_W}×${SLIDE_H} units.\nLayers (bottom → top):\n${JSON.stringify(layerList)}` });

  const { data, model } = await askClaudeJson<RawAnalysis>({ purpose: 'composition_analysis', system: ANALYSIS_SYSTEM, content, schema: ANALYSIS_SCHEMA, effort: 'medium' });
  const ids = new Set(layers.map((l) => l.id));
  const subjects: Subject[] = (data.subjects || []).map((s) => {
    const slide = clamp(Math.round(s.slide), 1, slideCount);
    return {
      label: s.label,
      kind: s.kind,
      importance: s.importance,
      box: { x: (slide - 1) * SLIDE_W + clamp(s.x, 0, 540) * 2, y: clamp(s.y, 0, 960) * 2, w: clamp(s.w, 1, 540) * 2, h: clamp(s.h, 1, 960) * 2 },
    };
  });
  const suggestions: Suggestion[] = (data.suggestions || []).map((s) => {
    const a = s.action;
    if (a.type !== 'none' && a.type !== 'add_connector' && a.type !== 'shift_composition' && !ids.has(a.layerId)) a.type = 'none';
    return { ...s, id: newId('s'), slides: (s.slides || []).filter((k) => k >= 1 && k <= slideCount), action: a, source: 'ai' as const, status: 'open' as const };
  });
  return { score: clamp(Math.round(data.score), 0, 100), summary: data.summary, subjects, suggestions, model };
}

function slidesTouched(x: number, w: number, n: number): number[] {
  const out: number[] = [];
  for (let k = 1; k <= n; k++) if (x < k * SLIDE_W && x + w > (k - 1) * SLIDE_W) out.push(k);
  return out;
}

/** Build the per-slide and per-seam preview JPEGs from a half-scale render of the canvas. */
export async function buildAnalysisImages(halfScalePng: Buffer, slideCount: number) {
  const sw = 540;
  const sh = 960;
  const base = sharp(halfScalePng, { limitInputPixels: 400_000_000 }).resize(slideCount * sw, sh, { fit: 'cover' }).flatten({ background: '#ffffff' });
  const png = await base.png().toBuffer();
  const slides: Buffer[] = [];
  const seams: Buffer[] = [];
  for (let i = 0; i < slideCount; i++) slides.push(await sharp(png).extract({ left: i * sw, top: 0, width: sw, height: sh }).jpeg({ quality: 80 }).toBuffer());
  for (let i = 0; i + 1 < slideCount; i++) seams.push(await sharp(png).extract({ left: i * sw + sw / 2, top: 0, width: sw, height: sh }).jpeg({ quality: 80 }).toBuffer());
  return { slides, seams };
}
