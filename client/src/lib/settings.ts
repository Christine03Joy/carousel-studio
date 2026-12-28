// The visitor's own AI keys and preferences. Stored only in this browser:
// localStorage when "remember" is on, otherwise sessionStorage (gone when the tab closes).
import { useSyncExternalStore } from 'react';

export interface AiSettings {
  openaiKey: string;
  anthropicKey: string;
  textProvider: 'openai' | 'claude';
  openaiTextModel: string;
  claudeModel: string;
  imageModel: string;
  imageQuality: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  remember: boolean;
}

export const DEFAULT_SETTINGS: AiSettings = {
  openaiKey: '', anthropicKey: '', textProvider: 'openai', openaiTextModel: '', claudeModel: 'claude-opus-5-5',
  imageModel: 'gpt-image-2.6-sunburst', imageQuality: 'high', remember: true,
};
const KEY = 'carousel-studio.ai';

function read(): AiSettings {
  for (const st of [localStorage, sessionStorage]) {
    try {
      const raw = st.getItem(KEY);
      if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch { /* unreadable: ignore */ }
  }
  return DEFAULT_SETTINGS;
}

let current = read();
const listeners = new Set<() => void>();
export const getSettings = () => current;

export function saveSettings(s: AiSettings) {
  current = s;
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
    (s.remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(s));
  } catch { /* storage blocked: keep in memory for this tab */ }
  listeners.forEach((f) => f());
}
export function clearKeys() {
  saveSettings({ ...current, openaiKey: '', anthropicKey: '' });
}
export function useSettings(): AiSettings {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, getSettings);
}

/** Which provider answers text/vision requests: the preferred one if it is usable, otherwise the other. */
export function effectiveTextProvider(s: AiSettings): 'openai' | 'claude' | null {
  const has = { openai: !!s.openaiKey && !!s.openaiTextModel, claude: !!s.anthropicKey };
  if (has[s.textProvider]) return s.textProvider;
  const other = s.textProvider === 'openai' ? 'claude' : 'openai';
  return has[other] ? other : null;
}

/** Headers that carry the visitor's keys to the server for ONE request. The server never stores them. */
export function aiHeaders(s: AiSettings = current): Record<string, string> {
  const h: Record<string, string> = {};
  const set = (k: string, v: string) => { if (v && /^[\x21-\x7e ]+$/.test(v)) h[k] = v.trim(); };
  set('x-openai-key', s.openaiKey);
  set('x-anthropic-key', s.anthropicKey);
  set('x-text-provider', s.textProvider);
  set('x-openai-text-model', s.openaiTextModel);
  set('x-claude-model', s.claudeModel);
  set('x-image-model', s.imageModel);
  set('x-image-quality', s.imageQuality);
  return h;
}

export interface Status {
  serverOk: boolean;
  text: { configured: boolean; provider: 'openai' | 'claude' | null; model: string; label: string };
  image: { configured: boolean; label: string; model: string; test: boolean };
  limits: { minSlides: number; maxSlides: number; maxExportPixels: number };
}
export interface ServerInfo { ok: boolean; mock: boolean; limits: Status['limits'] }

export function computeStatus(server: ServerInfo | null, s: AiSettings): Status {
  const provider = effectiveTextProvider(s);
  return {
    serverOk: !!server?.ok,
    text: {
      configured: provider !== null,
      provider,
      model: provider === 'claude' ? s.claudeModel : provider === 'openai' ? s.openaiTextModel : '',
      label: provider === 'claude' ? 'Claude' : provider === 'openai' ? 'ChatGPT' : 'built-in planner',
    },
    image: {
      configured: !!s.openaiKey || !!server?.mock,
      label: server?.mock && !s.openaiKey ? 'Test pattern (not AI)' : 'OpenAI GPT Image',
      model: s.imageModel,
      test: !!server?.mock && !s.openaiKey,
    },
    limits: server?.limits ?? { minSlides: 1, maxSlides: 20, maxExportPixels: 100_000_000 },
  };
}
