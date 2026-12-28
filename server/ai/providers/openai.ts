// OpenAI GPT Image provider (Images API: /images/generations and /images/edits, JSON bodies).
import { config } from '../../config.ts';
import { ProviderError, type EditRequest, type GenerateRequest, type ImageProvider } from './types.ts';

const toDataUrl = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;

async function call(endpoint: string, body: Record<string, unknown>): Promise<Buffer> {
  if (!config.openaiApiKey) throw new ProviderError('no_key', 'No OpenAI API key. Add OPENAI_API_KEY to the .env file and restart the app.', 400);
  let res: Response;
  try {
    res = await fetch(`${config.openaiBaseUrl}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.openaiApiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(300_000),
    });
  } catch (err) {
    const timeout = (err as Error)?.name === 'TimeoutError';
    throw new ProviderError(timeout ? 'timeout' : 'connection', timeout ? 'Image generation took too long. Try again or lower OPENAI_IMAGE_QUALITY.' : 'Could not reach the image service. Check your internet connection.');
  }
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok) {
    const msg: string = json?.error?.message || text.slice(0, 300) || res.statusText;
    const code = res.status === 401 ? 'auth' : res.status === 429 ? 'rate_limit' : res.status === 400 && /safety|moderation/i.test(msg) ? 'refusal' : 'provider';
    const friendly: Record<string, string> = {
      auth: 'The OpenAI API key was rejected. Check OPENAI_API_KEY in the .env file.',
      rate_limit: 'Image service rate limit or billing limit reached. Wait a moment or check your OpenAI billing.',
      refusal: 'The image service declined this prompt (safety system). Rephrase the brief.',
      provider: `Image service error: ${msg}`,
    };
    throw new ProviderError(code, friendly[code], res.status === 401 ? 400 : 502);
  }
  const b64 = json?.data?.[0]?.b64_json;
  if (!b64) throw new ProviderError('provider', 'The image service returned no image.');
  return Buffer.from(b64, 'base64');
}

export const openaiProvider: ImageProvider = {
  id: 'openai',
  label: 'OpenAI GPT Image',
  get model() { return config.openaiImageModel; },
  configured: () => Boolean(config.openaiApiKey),
  limits: {
    custom: config.openaiCustomSizes,
    multiple: 16,
    maxEdge: 3840,
    minPixels: 655_360,
    maxPixels: 8_294_400,
    maxRatio: 3,
    fixedSizes: [[1536, 1024], [1024, 1536], [1024, 1024]],
  },
  async generate(req: GenerateRequest) {
    const base = { model: config.openaiImageModel, prompt: req.prompt, size: `${req.width}x${req.height}`, quality: config.openaiImageQuality, output_format: 'png', n: 1 };
    if (req.references?.length) {
      return call('/images/edits', { ...base, images: req.references.slice(0, 16).map((b) => ({ image_url: toDataUrl(b) })) });
    }
    return call('/images/generations', base);
  },
  async edit(req: EditRequest) {
    const images = [req.image, ...(req.references ?? [])].slice(0, 16).map((b) => ({ image_url: toDataUrl(b) }));
    return call('/images/edits', {
      model: config.openaiImageModel,
      prompt: req.prompt,
      size: `${req.width}x${req.height}`,
      quality: config.openaiImageQuality,
      output_format: 'png',
      n: 1,
      images,
      mask: { image_url: toDataUrl(req.mask) },
    });
  },
};
