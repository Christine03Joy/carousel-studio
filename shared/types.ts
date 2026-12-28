// Shared document model for a carousel project.
// All layer coordinates are in "canvas units": one slide is SLIDE_W x SLIDE_H units
// (1080 x 1920). Export can render at a higher scale (e.g. 2x = 2160 x 3840 per slide).

export const SLIDE_W = 1080;
export const SLIDE_H = 1920;
export const MIN_SLIDES = 1;
export const MAX_SLIDES = 20;

export interface GradientStop { offset: number; color: string }

export type Background =
  | { kind: 'solid'; color: string }
  | { kind: 'linear'; angle: number; stops: GradientStop[] };

interface LayerBase {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number; // degrees
  opacity: number; // 0..1
  hidden?: boolean;
  locked?: boolean;
}

export interface ImageLayer extends LayerBase {
  type: 'image';
  assetId: string;
  role?: 'background' | 'logo' | 'photo';
  flipX?: boolean;
}

export interface TextLayer extends LayerBase {
  type: 'text';
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  color: string;
  align: 'left' | 'center' | 'right';
  lineHeight: number; // multiplier
  letterSpacing: number; // px (canvas units)
  uppercase: boolean;
  shadow: boolean;
  /** Intentional continuous typography: allowed to cross slide boundaries. */
  allowSpan: boolean;
  /** Optional background pill behind the text. */
  boxColor?: string;
}

export interface ShapeLayer extends LayerBase {
  type: 'shape';
  shape: 'rect' | 'ellipse' | 'line' | 'wave';
  fill: string; // '' = none
  stroke: string; // '' = none
  strokeWidth: number;
  radius: number; // rect corner radius
  waves?: number; // number of wave periods (wave shape)
}

export type Layer = ImageLayer | TextLayer | ShapeLayer;

export interface CarouselDoc {
  slideCount: number;
  background: Background;
  layers: Layer[]; // bottom -> top
}

export interface Brief {
  prompt: string;
  style: string;
  headlines: string[];
  brandColors: string[];
  referenceAssetIds: string[];
  logoAssetId: string;
  brandKitId: string;
  imagesEnabled: boolean;
}

export interface Project {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  saved: boolean; // "Saved Designs"
  doc: CarouselDoc;
  brief: Brief;
  thumbnail: string; // small JPEG data URL
  lastAnalysis?: Analysis | null;
  /** Built-in check ids the user chose to ignore. */
  ignoredChecks?: string[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  saved: boolean;
  slideCount: number;
  thumbnail: string;
}

export interface AssetMeta {
  id: string;
  mime: string;
  width: number;
  height: number;
  kind: 'upload' | 'generated' | 'logo' | 'reference';
  createdAt: string;
  name: string;
}

export interface BrandKit {
  id: string;
  name: string;
  colors: string[];
  headingFont: string;
  bodyFont: string;
  logoAssetIds: string[];
  updatedAt: string;
}

// ---------- Composition analysis ----------

export type SubjectKind = 'face' | 'person' | 'vehicle' | 'product' | 'text' | 'logo' | 'object';

export interface Subject {
  label: string;
  kind: SubjectKind;
  importance: 'high' | 'medium' | 'low';
  /** canvas units */
  box: { x: number; y: number; w: number; h: number };
}

export type SuggestionActionType =
  | 'none'
  | 'move_layer'
  | 'resize_layer'
  | 'set_text_style'
  | 'add_connector'
  | 'shift_composition'
  | 'cover_canvas';

export interface SuggestionAction {
  type: SuggestionActionType;
  layerId: string;
  dx: number;
  dy: number;
  scale: number;
  fontSize: number;
  color: string;
  connector: { shape: 'wave' | 'line' | 'rect' | 'ellipse'; x: number; y: number; w: number; h: number; color: string; strokeWidth: number };
}

export interface Suggestion {
  id: string;
  title: string;
  detail: string;
  category: 'cropping' | 'balance' | 'transition' | 'hierarchy' | 'text' | 'spacing' | 'color' | 'other';
  severity: 'high' | 'medium' | 'low';
  slides: number[]; // 1-based
  action: SuggestionAction;
  source: 'ai' | 'local';
  status: 'open' | 'accepted' | 'rejected';
}

export interface Analysis {
  createdAt: string;
  score: number | null;
  summary: string;
  subjects: Subject[];
  suggestions: Suggestion[];
  model: string;
}

// ---------- Slicing geometry ----------

export interface SliceRect { index: number; x: number; y: number; w: number; h: number }

/** Exact, gap-free, non-overlapping slice rectangles for a canvas of slideCount * slideW x slideH. */
export function sliceRects(slideCount: number, slideW = SLIDE_W, slideH = SLIDE_H): SliceRect[] {
  const out: SliceRect[] = [];
  for (let i = 0; i < slideCount; i++) out.push({ index: i, x: i * slideW, y: 0, w: slideW, h: slideH });
  return out;
}

export function canvasSize(slideCount: number, slideW = SLIDE_W, slideH = SLIDE_H) {
  return { width: slideCount * slideW, height: slideH };
}

/** Number of slides that best fits an image of the given size without distortion. */
export function suggestSlideCount(width: number, height: number): number {
  const n = Math.round((width / height) / (SLIDE_W / SLIDE_H));
  return Math.min(MAX_SLIDES, Math.max(MIN_SLIDES, n));
}

export function slideFileName(project: string, index: number, ext: string): string {
  const safe = (project || 'Carousel').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Carousel';
  return `${safe}_Slide_${String(index + 1).padStart(2, '0')}.${ext}`;
}

export function newId(prefix = ''): string {
  const r = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  return prefix ? `${prefix}_${r}` : r;
}

export const FONT_FAMILIES = [
  'Inter',
  'Montserrat',
  'Poppins',
  'Space Grotesk',
  'Playfair Display',
  'DM Serif Display',
  'Cormorant Garamond',
  'Bebas Neue',
  'Oswald',
  'Archivo Black',
] as const;

export const DESIGN_STYLES = [
  'Luxury editorial',
  'Modern corporate',
  'Cinematic',
  'Minimalist',
  'Futuristic',
  'Automotive',
  'Magazine-style',
  'Bold advertising',
  'Photorealistic',
  'Creative typography',
] as const;

export function emptyBrief(): Brief {
  return {
    prompt: '',
    style: 'Cinematic',
    headlines: [],
    brandColors: [],
    referenceAssetIds: [],
    logoAssetId: '',
    brandKitId: '',
    imagesEnabled: true,
  };
}

export function emptyDoc(slideCount = 5): CarouselDoc {
  return {
    slideCount,
    background: { kind: 'linear', angle: 90, stops: [{ offset: 0, color: '#0f172a' }, { offset: 1, color: '#312e81' }] },
    layers: [],
  };
}
