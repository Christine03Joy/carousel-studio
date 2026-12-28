// Bundled fonts (work offline). Canvas text needs fonts loaded before drawing.
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import '@fontsource/inter/900.css';
import '@fontsource/montserrat/400.css';
import '@fontsource/montserrat/600.css';
import '@fontsource/montserrat/700.css';
import '@fontsource/montserrat/800.css';
import '@fontsource/montserrat/900.css';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/700.css';
import '@fontsource/poppins/800.css';
import '@fontsource/poppins/900.css';
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/playfair-display/400.css';
import '@fontsource/playfair-display/600.css';
import '@fontsource/playfair-display/700.css';
import '@fontsource/playfair-display/800.css';
import '@fontsource/playfair-display/900.css';
import '@fontsource/dm-serif-display/400.css';
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/cormorant-garamond/700.css';
import '@fontsource/bebas-neue/400.css';
import '@fontsource/oswald/400.css';
import '@fontsource/oswald/500.css';
import '@fontsource/oswald/600.css';
import '@fontsource/oswald/700.css';
import '@fontsource/archivo-black/400.css';
import type { CarouselDoc } from '../../../shared/types';

export const FONT_WEIGHTS: Record<string, number[]> = {
  Inter: [400, 500, 600, 700, 800, 900],
  Montserrat: [400, 600, 700, 800, 900],
  Poppins: [400, 600, 700, 800, 900],
  'Space Grotesk': [400, 500, 700],
  'Playfair Display': [400, 600, 700, 800, 900],
  'DM Serif Display': [400],
  'Cormorant Garamond': [400, 500, 600, 700],
  'Bebas Neue': [400],
  Oswald: [400, 500, 600, 700],
  'Archivo Black': [400],
};

/** Closest weight the family actually has (avoids faux-bold). */
export function nearestWeight(family: string, weight: number): number {
  const ws = FONT_WEIGHTS[family] ?? [400, 700];
  return ws.reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a), ws[0]);
}

/** Waits until every font used by the document is ready for canvas drawing. */
export async function ensureFonts(doc: CarouselDoc): Promise<void> {
  const wanted = new Set<string>();
  for (const l of doc.layers) if (l.type === 'text') wanted.add(`${l.italic ? 'italic ' : ''}${nearestWeight(l.fontFamily, l.fontWeight)} 64px "${l.fontFamily}"`);
  await Promise.all([...wanted].map((f) => document.fonts.load(f).catch(() => [])));
}
