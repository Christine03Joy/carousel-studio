// Seamless carousel templates built from vector elements that deliberately run
// across slide boundaries. They work without any AI and accept brand colours.
import { SLIDE_H, SLIDE_W, newId, type CarouselDoc, type Layer, type ShapeLayer, type TextLayer } from '../../../shared/types';

export interface Template {
  id: string;
  name: string;
  description: string;
  build: (n: number, colors?: string[], fonts?: { heading?: string; body?: string }) => CarouselDoc;
}

const text = (p: Partial<TextLayer> & { text: string; x: number; y: number; w: number }): TextLayer => ({
  id: newId('l'), name: p.name ?? p.text.slice(0, 24), type: 'text', h: 100, rotation: 0, opacity: 1,
  fontFamily: 'Inter', fontSize: 64, fontWeight: 700, italic: false, color: '#ffffff', align: 'left',
  lineHeight: 1.1, letterSpacing: 0, uppercase: false, shadow: false, allowSpan: false, ...p,
});
const shape = (p: Partial<ShapeLayer> & { shape: ShapeLayer['shape']; x: number; y: number; w: number; h: number }): ShapeLayer => ({
  id: newId('l'), name: p.name ?? p.shape, type: 'shape', rotation: 0, opacity: 1, fill: '', stroke: '', strokeWidth: 0, radius: 0, ...p,
});
const sx = (k: number, pct: number) => (k - 1) * SLIDE_W + (pct / 100) * SLIDE_W; // x inside slide k
const pick = (c: string[] | undefined, i: number, d: string) => (c && c[i]) || d;

function storyTexts(n: number, heading: string, body: string, color: string, accent: string): Layer[] {
  const out: Layer[] = [
    text({ text: 'Your big idea starts here', x: sx(1, 9), y: 260, w: SLIDE_W * 0.82, fontFamily: heading, fontSize: 132, fontWeight: 800, color, lineHeight: 1.02, name: 'Headline' }),
    text({ text: 'Swipe to see how →', x: sx(1, 9), y: 1640, w: SLIDE_W * 0.8, fontFamily: body, fontSize: 44, fontWeight: 500, color: accent, name: 'Swipe hint' }),
  ];
  for (let k = 2; k < n; k++) {
    out.push(text({ text: String(k - 1).padStart(2, '0'), x: sx(k, 9), y: 220, w: 400, fontFamily: heading, fontSize: 180, fontWeight: 800, color: accent, name: `Number ${k - 1}` }));
    out.push(text({ text: `Key point ${k - 1}: say one clear thing on this slide.`, x: sx(k, 9), y: 1380, w: SLIDE_W * 0.8, fontFamily: body, fontSize: 60, fontWeight: 600, color, lineHeight: 1.2, name: `Point ${k - 1}` }));
  }
  if (n > 1) out.push(text({ text: 'Ready to start? Follow for more', x: sx(n, 9), y: 1360, w: SLIDE_W * 0.8, fontFamily: heading, fontSize: 92, fontWeight: 800, color, lineHeight: 1.05, name: 'Call to action' }));
  return out;
}

export const TEMPLATES: Template[] = [
  {
    id: 'flow-wave',
    name: 'Flowing Wave',
    description: 'Deep gradient with two waves gliding through every slide.',
    build: (n, c, f) => {
      const W = n * SLIDE_W;
      const a = pick(c, 0, '#8b5cf6'), b = pick(c, 1, '#38bdf8');
      return {
        slideCount: n,
        background: { kind: 'linear', angle: 90, stops: [{ offset: 0, color: '#0b1020' }, { offset: 0.5, color: '#1e1b4b' }, { offset: 1, color: '#0b1020' }] },
        layers: [
          shape({ shape: 'ellipse', x: -300, y: 500, w: 1100, h: 1100, fill: a, opacity: 0.18, name: 'Glow' }),
          shape({ shape: 'ellipse', x: W - 800, y: 200, w: 1100, h: 1100, fill: b, opacity: 0.15, name: 'Glow 2' }),
          shape({ shape: 'wave', x: -40, y: 820, w: W + 80, h: 360, stroke: a, strokeWidth: 14, waves: n * 0.75, name: 'Wave' }),
          shape({ shape: 'wave', x: -40, y: 900, w: W + 80, h: 260, stroke: b, strokeWidth: 6, waves: n * 0.75 + 0.5, opacity: 0.8, name: 'Wave 2' }),
          ...storyTexts(n, f?.heading ?? 'Space Grotesk', f?.body ?? 'Inter', '#ffffff', b),
        ],
      };
    },
  },
  {
    id: 'editorial-line',
    name: 'Editorial Line',
    description: 'Cream magazine layout, one fine rule and bridging circles.',
    build: (n, c, f) => {
      const W = n * SLIDE_W;
      const ink = pick(c, 0, '#1c1917'), acc = pick(c, 1, '#b45309');
      const layers: Layer[] = [shape({ shape: 'line', x: 0, y: 1250, w: W, h: 4, stroke: ink, strokeWidth: 3, name: 'Rule' })];
      for (let k = 1; k < n; k++) layers.push(shape({ shape: 'ellipse', x: k * SLIDE_W - 170, y: 1080, w: 340, h: 340, fill: '', stroke: acc, strokeWidth: 4, name: `Bridge circle ${k}` }));
      layers.push(...storyTexts(n, f?.heading ?? 'DM Serif Display', f?.body ?? 'Inter', ink, acc));
      return { slideCount: n, background: { kind: 'solid', color: '#f5efe6' }, layers };
    },
  },
  {
    id: 'diagonal-bands',
    name: 'Diagonal Bands',
    description: 'Bold angled bands that slice across boundaries.',
    build: (n, c, f) => {
      const W = n * SLIDE_W;
      const a = pick(c, 0, '#f43f5e'), b = pick(c, 1, '#f59e0b');
      return {
        slideCount: n,
        background: { kind: 'solid', color: '#111111' },
        layers: [
          shape({ shape: 'rect', x: -200, y: 1150, w: W + 400, h: 220, fill: a, rotation: -6, name: 'Band' }),
          shape({ shape: 'rect', x: -200, y: 1420, w: W + 400, h: 70, fill: b, rotation: -6, name: 'Band 2' }),
          ...storyTexts(n, f?.heading ?? 'Archivo Black', f?.body ?? 'Poppins', '#ffffff', b),
        ],
      };
    },
  },
  {
    id: 'sunset-orbit',
    name: 'Sunset Orbit',
    description: 'Warm sky gradient, a sun rising between slides 1 and 2, a long horizon.',
    build: (n, c, f) => {
      const W = n * SLIDE_W;
      const sun = pick(c, 0, '#fb923c');
      return {
        slideCount: n,
        background: { kind: 'linear', angle: 180, stops: [{ offset: 0, color: '#1e1b4b' }, { offset: 0.55, color: '#9d174d' }, { offset: 1, color: '#fdba74' }] },
        layers: [
          shape({ shape: 'ellipse', x: SLIDE_W - 380, y: 900, w: 760, h: 760, fill: sun, opacity: 0.95, name: 'Sun' }),
          shape({ shape: 'rect', x: 0, y: 1440, w: W, h: 480, fill: '#1e1b4b', opacity: 0.9, name: 'Horizon' }),
          shape({ shape: 'wave', x: 0, y: 1400, w: W, h: 90, stroke: '#fde68a', strokeWidth: 5, waves: n * 1.5, opacity: 0.8, name: 'Shoreline' }),
          ...storyTexts(n, f?.heading ?? 'Playfair Display', f?.body ?? 'Montserrat', '#ffffff', '#fde68a'),
        ],
      };
    },
  },
  {
    id: 'big-type',
    name: 'Continuous Type',
    description: 'A giant headline that deliberately spans slides 1–2.',
    build: (n, c, f) => {
      const W = n * SLIDE_W;
      const a = pick(c, 0, '#2563eb'), b = pick(c, 1, '#facc15');
      const layers: Layer[] = [
        shape({ shape: 'rect', x: 0, y: 0, w: W, h: 700, fill: a, name: 'Top block' }),
        text({ text: n > 1 ? 'SWIPE  →  RIGHT' : 'SWIPE', x: 80, y: 180, w: Math.min(2, n) * SLIDE_W - 160, fontFamily: f?.heading ?? 'Bebas Neue', fontSize: 340, fontWeight: 400, color: b, allowSpan: n > 1, name: 'Spanning headline' }),
        shape({ shape: 'line', x: 80, y: 760, w: W - 160, h: 10, stroke: '#111827', strokeWidth: 10, name: 'Rule' }),
      ];
      for (let k = 1; k <= n; k++) layers.push(text({ text: k === 1 ? 'Hook your audience in the first slide.' : k === n ? 'End with one clear action.' : `Point ${k - 1} — keep it short.`, x: sx(k, 9), y: 1300, w: SLIDE_W * 0.8, fontFamily: f?.body ?? 'Inter', fontSize: 64, fontWeight: 700, color: '#111827', lineHeight: 1.15, name: `Text ${k}` }));
      return { slideCount: n, background: { kind: 'solid', color: '#f8fafc' }, layers };
    },
  },
];

export const SLIDE_SIZE = { w: SLIDE_W, h: SLIDE_H };
