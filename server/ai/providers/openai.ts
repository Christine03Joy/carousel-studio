// OpenAI GPT Image provider: /images/generations and /images/edits, using the visitor's own key.
import { userAi } from '../context.ts';
import { openaiRequest } from '../openaiHttp.ts';
import { ProviderError, type EditRequest, type GenerateRequest, type ImageProvider, type SizeLimits } from './types.ts';

const DEFAULT_IMAGE_MODEL = 'gpt-image-2.6-sunburst';
const toDataUrl = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;
const model = () => userAi().imageModel || DEFAULT_IMAGE_MODEL;
const quality = () => userAi().imageQuality || 'high';
/** GPT Image 2 and later accept custom WIDTHxHEIGHT sizes; older models only the three classic ones. */
const customSizes = () => Number(/^gpt-image-(\d+)/.exec(model())?.[1] ?? 0) >= 2;

async function call(endpoint: string, body: Record<string, unknown>): Promise<Buffer> {
  const json = await openaiRequest('POST', endpoint, body);
  const b64 = json?.data?.[0]?.b64_json;
  if (!b64) throw new ProviderError('provider', 'OpenAI returned no image.');
  return Buffer.from(b64, 'base64');
}

export const openaiProvider: ImageProvider = {
  id: 'openai',
  label: 'OpenAI GPT Image',
  get model() { return model(); },
  configured: () => Boolean(userAi().openaiKey),
  get limits(): SizeLimits {
    return { custom: customSizes(), multiple: 16, maxEdge: 3840, minPixels: 655_360, maxPixels: 8_294_400, maxRatio: 3, fixedSizes: [[1536, 1024], [1024, 1536], [1024, 1024]] };
  },
  async generate(req: GenerateRequest) {
    const base = { model: model(), prompt: req.prompt, size: `${req.width}x${req.height}`, quality: quality(), output_format: 'png', n: 1 };
    if (req.references?.length) return call('/images/edits', { ...base, images: req.references.slice(0, 16).map((b) => ({ image_url: toDataUrl(b) })) });
    return call('/images/generations', base);
  },
  async edit(req: EditRequest) {
    const images = [req.image, ...(req.references ?? [])].slice(0, 16).map((b) => ({ image_url: toDataUrl(b) }));
    return call('/images/edits', { model: model(), prompt: req.prompt, size: `${req.width}x${req.height}`, quality: quality(), output_format: 'png', n: 1, images, mask: { image_url: toDataUrl(req.mask) } });
  },
};
