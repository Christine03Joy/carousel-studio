// The only place the app talks to Claude (server side; the key never reaches the browser).
// Used for: (1) the design direction of a whole carousel, (2) composition analysis (vision).
import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.ts';

let client: Anthropic | null = null;
function getClient(): Anthropic | null {
  if (!config.anthropicApiKey) return null;
  client ??= new Anthropic({ apiKey: config.anthropicApiKey, maxRetries: 2, timeout: 300_000 });
  return client;
}
export const claudeConfigured = () => Boolean(config.anthropicApiKey);

export class AiError extends Error {
  code: string;
  detail: string;
  status: number;
  constructor(code: string, message: string, detail = '', status = 502) {
    super(message);
    this.code = code;
    this.detail = detail;
    this.status = status;
  }
}

const FRIENDLY: Record<string, string> = {
  no_key: 'No Anthropic API key configured. Add ANTHROPIC_API_KEY to the .env file and restart the app.',
  auth: 'Your Anthropic API key was rejected. Check ANTHROPIC_API_KEY in the .env file.',
  credits: 'Your Anthropic API credit balance is too low. Add credits at console.anthropic.com (Plans & Billing).',
  permission: 'This Anthropic API key is not allowed to use that model.',
  model: 'The Claude model in CLAUDE_MODEL was not found for your account.',
  rate_limit: 'Claude API rate limit reached. Wait a moment and try again.',
  overloaded: 'Claude is temporarily overloaded. Try again in a few seconds.',
  server: 'The Claude API had a temporary problem. Try again shortly.',
  connection: 'Could not reach the Claude API. Check your internet connection.',
  timeout: 'Claude took too long to answer. Try again.',
  too_large: 'The request was too large for Claude (too many or too big images).',
  bad_request: 'The Claude API rejected the request.',
  refusal: 'Claude declined this request.',
  truncated: 'Claude’s answer was cut off. Try again.',
  parse: 'Claude returned an answer the app could not read. Try again.',
  unknown: 'Unexpected error while contacting Claude.',
};

function classifyError(err: unknown): AiError {
  if (err instanceof AiError) return err;
  const msg = (err as Error)?.message || String(err);
  let code = 'unknown';
  if (err instanceof Anthropic.APIConnectionTimeoutError) code = 'timeout';
  else if (err instanceof Anthropic.APIConnectionError) code = 'connection';
  else if (err instanceof Anthropic.AuthenticationError) code = 'auth';
  else if (err instanceof Anthropic.BadRequestError && /credit balance/i.test(msg)) code = 'credits';
  else if (err instanceof Anthropic.PermissionDeniedError) code = 'permission';
  else if (err instanceof Anthropic.NotFoundError) code = 'model';
  else if (err instanceof Anthropic.RateLimitError) code = 'rate_limit';
  else if (err instanceof Anthropic.InternalServerError) code = (err as { status?: number }).status === 529 ? 'overloaded' : 'server';
  else if (err instanceof Anthropic.BadRequestError) code = /too large|exceed/i.test(msg) ? 'too_large' : 'bad_request';
  return new AiError(code, FRIENDLY[code], msg);
}

// Models that accept server-side refusal fallbacks (fallbacks: "default").
const FALLBACK_MODELS = ['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5'];

export async function askClaudeJson<T>(opts: {
  purpose: string;
  system: string;
  content: Anthropic.ContentBlockParam[];
  schema: Record<string, unknown>;
  effort?: 'low' | 'medium' | 'high';
  maxTokens?: number;
}): Promise<{ data: T; model: string }> {
  const c = getClient();
  if (!c) throw new AiError('no_key', FRIENDLY.no_key, '', 400);
  const model = config.claudeModel;
  const params = {
    model,
    max_tokens: opts.maxTokens ?? 16000,
    system: opts.system,
    messages: [{ role: 'user' as const, content: opts.content }],
    output_config: { format: { type: 'json_schema' as const, schema: opts.schema }, effort: opts.effort ?? 'medium' },
  };
  const started = Date.now();
  let response: Anthropic.Message | Anthropic.Beta.BetaMessage;
  try {
    response = FALLBACK_MODELS.includes(model)
      // If a safety classifier declines, the API retries on Anthropic's recommended fallback model.
      ? await c.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } as Anthropic.Beta.MessageCreateParamsNonStreaming)
      : await c.messages.create(params as Anthropic.MessageCreateParamsNonStreaming);
  } catch (err) {
    const e = classifyError(err);
    console.error(`[claude] ${opts.purpose} failed (${e.code}): ${e.detail}`);
    throw e;
  }
  if (response.stop_reason === 'refusal') throw new AiError('refusal', FRIENDLY.refusal, (response as { stop_details?: { explanation?: string } }).stop_details?.explanation ?? '');
  if (response.stop_reason === 'max_tokens') throw new AiError('truncated', FRIENDLY.truncated);
  const text = response.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('');
  try {
    const data = JSON.parse(text) as T;
    console.log(`[claude] ${opts.purpose} ok in ${Date.now() - started} ms (${response.model}, in ${response.usage.input_tokens} / out ${response.usage.output_tokens} tokens)`);
    return { data, model: response.model || model };
  } catch {
    throw new AiError('parse', FRIENDLY.parse, text.slice(0, 300));
  }
}

export function imageBlock(buf: Buffer, mediaType: 'image/jpeg' | 'image/png' = 'image/jpeg'): Anthropic.ImageBlockParam {
  return { type: 'image', source: { type: 'base64', media_type: mediaType, data: buf.toString('base64') } };
}

export async function testClaude(): Promise<{ reply: string; model: string; ms: number }> {
  const t = Date.now();
  const { data, model } = await askClaudeJson<{ reply: string }>({
    purpose: 'connection_test',
    system: 'You are the AI art director inside a carousel design app. Answer in JSON.',
    content: [{ type: 'text', text: 'Connection test: reply with one short, upbeat sentence about seamless carousels.' }],
    schema: { type: 'object', properties: { reply: { type: 'string' } }, required: ['reply'], additionalProperties: false },
    effort: 'low',
    maxTokens: 2000,
  });
  return { reply: data.reply, model, ms: Date.now() - t };
}
