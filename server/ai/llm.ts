// Text / vision AI (design planning, composition review) through whichever provider the visitor chose.
import { askClaudeJson, AiError } from './claude.ts';
import { textProviderId, userAi } from './context.ts';
import { openaiRequest } from './openaiHttp.ts';

export type Part = { type: 'text'; text: string } | { type: 'image'; jpeg: Buffer };

export interface AskOptions {
  purpose: string;
  system: string;
  parts: Part[];
  schema: Record<string, unknown>;
  effort?: 'low' | 'medium' | 'high';
}

export const textConfigured = () => textProviderId() !== null;

export async function askJson<T>(o: AskOptions): Promise<{ data: T; model: string }> {
  const p = textProviderId();
  if (p === 'claude') return askClaudeJson<T>(o);
  if (p === 'openai') return askOpenAiJson<T>(o);
  throw new AiError('no_key', 'Add your OpenAI or Anthropic key in AI settings to use this feature.', '', 400);
}

async function askOpenAiJson<T>(o: AskOptions): Promise<{ data: T; model: string }> {
  const model = userAi().openaiTextModel;
  const content = o.parts.map((p) => (p.type === 'text' ? { type: 'text', text: p.text } : { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${p.jpeg.toString('base64')}` } }));
  const started = Date.now();
  const j = await openaiRequest('POST', '/chat/completions', {
    model,
    messages: [{ role: 'system', content: o.system }, { role: 'user', content }],
    response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema: o.schema } },
  });
  const choice = j?.choices?.[0];
  if (choice?.message?.refusal) throw new AiError('refusal', 'The AI declined this request.', String(choice.message.refusal));
  if (choice?.finish_reason === 'length') throw new AiError('truncated', 'The AI’s answer was cut off. Try again.');
  try {
    const data = JSON.parse(choice?.message?.content ?? '') as T;
    console.log(`[openai] ${o.purpose} ok in ${Date.now() - started} ms`);
    return { data, model: j.model || model };
  } catch {
    throw new AiError('parse', 'The AI returned an answer the app could not read. Try again.', String(choice?.message?.content ?? '').slice(0, 300));
  }
}
