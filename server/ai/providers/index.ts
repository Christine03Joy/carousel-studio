// Provider registry. IMAGE_PROVIDER in .env selects one.
import { config } from '../../config.ts';
import { openaiProvider } from './openai.ts';
import { mockProvider } from './mock.ts';
import type { ImageProvider } from './types.ts';

const providers: Record<string, ImageProvider> = {
  openai: openaiProvider,
  mock: mockProvider,
};

/** The active image provider, or null if image generation is switched off / not configured. */
export function imageProvider(): ImageProvider | null {
  const p = providers[config.imageProvider];
  return p && p.configured() ? p : null;
}

export function imageProviderStatus() {
  const p = providers[config.imageProvider];
  return {
    id: config.imageProvider,
    label: p?.label ?? 'None',
    model: p?.model ?? '',
    configured: Boolean(p?.configured()),
    test: config.imageProvider === 'mock',
  };
}
