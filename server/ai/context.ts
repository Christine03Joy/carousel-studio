// Per-request AI settings supplied by the visitor (headers). Held in memory for the
// duration of the request only - never written to disk, never logged.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';

export interface UserAi {
  openaiKey: string;
  anthropicKey: string;
  textProvider: 'openai' | 'claude';
  openaiTextModel: string;
  claudeModel: string;
  imageModel: string;
  imageQuality: string;
}

const EMPTY: UserAi = { openaiKey: '', anthropicKey: '', textProvider: 'openai', openaiTextModel: '', claudeModel: '', imageModel: '', imageQuality: '' };
const als = new AsyncLocalStorage<UserAi>();
export const userAi = (): UserAi => als.getStore() ?? EMPTY;

const MODEL = /^[A-Za-z0-9._:-]{1,100}$/;
const QUALITIES = ['low', 'medium', 'high', 'xhigh', 'max'];

export function userAiMiddleware(req: Request, _res: Response, next: NextFunction) {
  const h = (n: string) => {
    const v = req.headers[n];
    return (typeof v === 'string' ? v : '').trim();
  };
  const model = (n: string) => (MODEL.test(h(n)) ? h(n) : '');
  const ai: UserAi = {
    openaiKey: h('x-openai-key').slice(0, 300),
    anthropicKey: h('x-anthropic-key').slice(0, 300),
    textProvider: h('x-text-provider') === 'claude' ? 'claude' : 'openai',
    openaiTextModel: model('x-openai-text-model'),
    claudeModel: model('x-claude-model'),
    imageModel: model('x-image-model'),
    imageQuality: QUALITIES.includes(h('x-image-quality')) ? h('x-image-quality') : '',
  };
  als.run(ai, next);
}

/** Which provider will answer text/vision requests for this visitor (their preference, else whichever key they have). */
export function textProviderId(): 'openai' | 'claude' | null {
  const u = userAi();
  const has = { openai: Boolean(u.openaiKey && u.openaiTextModel), claude: Boolean(u.anthropicKey) };
  if (has[u.textProvider]) return u.textProvider;
  const other = u.textProvider === 'openai' ? 'claude' : 'openai';
  return has[other] ? other : null;
}
