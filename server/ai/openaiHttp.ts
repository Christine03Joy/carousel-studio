// The single place that talks to OpenAI's HTTP API, using the visitor's own key.
import { config } from '../config.ts';
import { userAi } from './context.ts';
import { ProviderError } from './providers/types.ts';

export async function openaiRequest(method: 'GET' | 'POST', path: string, body?: unknown, timeoutMs = 300_000): Promise<any> {
  const key = userAi().openaiKey;
  if (!key) throw new ProviderError('no_key', 'Add your OpenAI API key in AI settings first.', 400);
  let res: Response;
  try {
    res = await fetch(`${config.openaiBaseUrl}${path}`, {
      method,
      headers: { Authorization: `Bearer ${key}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const timeout = (err as Error)?.name === 'TimeoutError';
    throw new ProviderError(timeout ? 'timeout' : 'connection', timeout ? 'OpenAI took too long to answer. Try again, or lower the image quality in AI settings.' : 'Could not reach OpenAI. Check the internet connection.');
  }
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  if (!res.ok) {
    const msg: string = json?.error?.message || text.slice(0, 300) || res.statusText;
    const errCode: string = json?.error?.code || '';
    let code = 'provider';
    let friendly = `OpenAI error: ${msg}`;
    if (res.status === 401) { code = 'auth'; friendly = 'OpenAI rejected your API key. Check it in AI settings (it should start with “sk-”).'; }
    else if (errCode === 'insufficient_quota' || /exceeded your current quota|billing/i.test(msg)) { code = 'credits'; friendly = 'Your OpenAI account has no API credit left. Add credit at platform.openai.com → Billing. (A ChatGPT Plus/Pro subscription does not include API credit.)'; }
    else if (res.status === 429) { code = 'rate_limit'; friendly = 'OpenAI rate limit reached. Wait a moment and try again.'; }
    else if (res.status === 403 || /must be verified/i.test(msg)) { code = 'permission'; friendly = `OpenAI says this key cannot use that model: ${msg}`; }
    else if (res.status === 404) { code = 'model'; friendly = `OpenAI does not know that model for your account. Pick another in AI settings. (${msg})`; }
    else if (/safety|moderation|content[_ ]policy/i.test(msg)) { code = 'refusal'; friendly = 'OpenAI declined this prompt (safety system). Rephrase the brief.'; }
    throw new ProviderError(code, friendly, res.status === 401 || res.status === 404 || code === 'credits' ? 400 : 502);
  }
  return json;
}

/** Models the visitor's key can use, split into text and image models. */
export async function listOpenAiModels() {
  const j = await openaiRequest('GET', '/models', undefined, 30_000);
  const ids: string[] = (j?.data ?? []).map((m: { id: string }) => m.id).filter((x: unknown): x is string => typeof x === 'string');
  const image = ids.filter((i) => /^gpt-image/.test(i)).sort().reverse();
  const text = ids
    .filter((i) => /^gpt-/.test(i) && !/image|audio|realtime|transcribe|tts|search|embedding|moderation|instruct|codex|whisper|dall|chat-latest/.test(i))
    .sort().reverse();
  return { text, image };
}
