// Provider registry. The visitor's own OpenAI key enables the OpenAI provider.
// IMAGE_PROVIDER=mock (tests only) swaps in a fake painter that needs no key.
import { config } from '../../config.ts';
import { openaiProvider } from './openai.ts';
import { mockProvider } from './mock.ts';
import type { ImageProvider } from './types.ts';

export const isMock = () => config.imageProvider === 'mock';

/** The image provider usable for the current request, or null if the visitor has not added a key. */
export function imageProvider(): ImageProvider | null {
  if (isMock()) return mockProvider;
  return openaiProvider.configured() ? openaiProvider : null;
}
