// A simple, deterministic design plan used when Claude is not configured.
// It still produces one continuous panorama prompt and well-placed text, just less tailored.
import type { DesignPlan } from './design.ts';
import type { Brief } from '../../shared/types.ts';

const STYLE_FONTS: Record<string, [string, string]> = {
  'Luxury editorial': ['Cormorant Garamond', 'Montserrat'],
  'Modern corporate': ['Montserrat', 'Inter'],
  Cinematic: ['Bebas Neue', 'Inter'],
  Minimalist: ['Inter', 'Inter'],
  Futuristic: ['Space Grotesk', 'Space Grotesk'],
  Automotive: ['Oswald', 'Inter'],
  'Magazine-style': ['DM Serif Display', 'Inter'],
  'Bold advertising': ['Archivo Black', 'Poppins'],
  Photorealistic: ['Playfair Display', 'Inter'],
  'Creative typography': ['Archivo Black', 'Space Grotesk'],
};

export function localPlan(brief: Brief, slideCount: number): DesignPlan {
  const [headingFont, bodyFont] = STYLE_FONTS[brief.style] ?? ['Playfair Display', 'Inter'];
  const colors = brief.brandColors.length >= 2 ? brief.brandColors.slice(0, 3) : brief.brandColors.length === 1 ? [brief.brandColors[0], '#0f172a'] : ['#0f172a', '#1e3a8a', '#312e81'];
  const headlines = brief.headlines.filter((h) => h.trim());
  const textLayers: DesignPlan['textLayers'] = headlines.slice(0, slideCount).map((text, i) => ({
    slide: i + 1,
    spanToSlide: i + 1,
    role: i === 0 ? 'headline' : i === slideCount - 1 && headlines.length >= slideCount ? 'cta' : 'subhead',
    text,
    xPct: 9,
    yPct: i === 0 ? 14 : 70,
    wPct: 82,
    fontSize: i === 0 ? 128 : 64,
    fontWeight: i === 0 ? 800 : 600,
    color: '#ffffff',
    align: 'left',
    uppercase: brief.style === 'Cinematic' || brief.style === 'Automotive',
    shadow: true,
  }));
  return {
    title: headlines[0] || 'Carousel',
    concept: brief.prompt || 'Continuous panoramic carousel',
    panoramaPrompt: brief.prompt || 'A breathtaking continuous landscape at golden hour that flows from left to right.',
    slides: Array.from({ length: slideCount }, (_, i) => ({
      slide: i + 1,
      scene: i === 0 ? 'opening view with open space at the top' : i === slideCount - 1 ? 'closing view with calm space for a call to action' : 'the scene continues naturally',
      purpose: i === 0 ? 'hook' : i === slideCount - 1 ? 'call to action' : 'story',
    })),
    palette: colors,
    headingFont,
    bodyFont,
    textLayers,
    connectors: brief.imagesEnabled ? [] : [{ shape: 'wave', fromSlide: 1, toSlide: slideCount, yPct: 55, heightPct: 12, color: '#ffffff', strokeWidth: 10 }],
    background: { angle: 90, colors },
    logoSlide: brief.logoAssetId ? slideCount : 0,
  };
}
