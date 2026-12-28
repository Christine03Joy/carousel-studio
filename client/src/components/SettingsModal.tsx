// Where each visitor enters THEIR OWN AI keys. Credits used are theirs, never the app owner's.
import { useState } from 'react';
import { api } from '../lib/api';
import { clearKeys, saveSettings, useSettings, type AiSettings } from '../lib/settings';
import { Badge, Button, Field, Modal, Spinner, Toggle, inputCls } from './ui';

const QUALITY_HELP: Record<AiSettings['imageQuality'], string> = {
  low: 'cheapest, drafts', medium: 'balanced', high: 'recommended', xhigh: 'very detailed, costs more', max: 'best, costs the most',
};

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const saved = useSettings();
  const [s, setS] = useState<AiSettings>(saved);
  const [models, setModels] = useState<{ text: string[]; image: string[] } | null>(null);
  const [oa, setOa] = useState<{ busy: boolean; ok?: boolean; msg: string }>({ busy: false, msg: '' });
  const [cl, setCl] = useState<{ busy: boolean; ok?: boolean; msg: string }>({ busy: false, msg: '' });
  const set = (p: Partial<AiSettings>) => setS((x) => ({ ...x, ...p }));

  async function testOpenAi() {
    setOa({ busy: true, msg: '' });
    saveSettings(s); // the request carries the key from saved settings
    try {
      const m = await api.testOpenAi();
      setModels(m);
      const next: Partial<AiSettings> = {};
      if (!m.text.includes(s.openaiTextModel)) next.openaiTextModel = m.text[0] ?? '';
      if (m.image.length && !m.image.includes(s.imageModel)) next.imageModel = m.image.find((x) => x.includes('2.6')) ?? m.image[0];
      setS((x) => { const n = { ...x, ...next }; saveSettings(n); return n; });
      setOa({ busy: false, ok: true, msg: `Key works. ${m.text.length} chat models and ${m.image.length} image models available.${m.image.length === 0 ? ' This key has no image model — image generation needs access to GPT Image.' : ''}` });
    } catch (e) { setOa({ busy: false, ok: false, msg: (e as Error).message }); }
  }
  async function testClaude() {
    setCl({ busy: true, msg: '' });
    saveSettings(s);
    try { const r = await api.testClaude(); setCl({ busy: false, ok: true, msg: `Works: “${r.reply}” (${(r.ms / 1000).toFixed(1)}s)` }); }
    catch (e) { setCl({ busy: false, ok: false, msg: (e as Error).message }); }
  }
  const save = () => { saveSettings(s); onClose(); };
  const textReady = (s.openaiKey && s.openaiTextModel) || s.anthropicKey;

  return (
    <Modal title="AI settings — use your own account" onClose={onClose} wide footer={<>
      <Button variant="danger" className="mr-auto" onClick={() => { if (confirm('Remove your keys from this browser?')) { clearKeys(); setS((x) => ({ ...x, openaiKey: '', anthropicKey: '' })); setModels(null); } }}>Remove my keys</Button>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" onClick={save}>Save</Button>
    </>}>
      <div className="space-y-5 text-sm">
        <div className="rounded-lg border border-violet-400/30 bg-violet-500/10 p-3 text-xs leading-relaxed text-slate-300">
          <b className="text-slate-100">You pay your own AI provider — this app never uses anyone else's credit.</b> Paste your own API key below. It stays in <b>this browser</b> and is sent with each request only so the server can pass it on to OpenAI/Anthropic. The server does not save or log it.
          Without a key you can still upload panoramas, use templates, edit, check and export.
        </div>

        <section className="space-y-3 rounded-xl border border-ink-600 bg-ink-800 p-4">
          <div className="flex items-center gap-2"><b className="text-base">OpenAI</b> <Badge tone={s.openaiKey ? 'emerald' : 'slate'}>{s.openaiKey ? 'key added' : 'no key'}</Badge></div>
          <p className="text-xs text-slate-400">Paints the carousel images (GPT Image) and — if you don't add Anthropic — also plans the design and reviews it (ChatGPT). Get a key at <a className="text-violet-300 underline" href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer">platform.openai.com/api-keys</a>.
            <b className="text-amber-300"> A ChatGPT Plus/Pro subscription is not the same thing</b> — the API is billed separately: add credit under Billing on that site.</p>
          <Field label="OpenAI API key">
            <input type="password" autoComplete="off" spellCheck={false} className={`${inputCls} font-mono`} placeholder="sk-…" value={s.openaiKey} onChange={(e) => { set({ openaiKey: e.target.value.trim() }); setOa({ busy: false, msg: '' }); }} />
          </Field>
          <div className="flex items-center gap-3">
            <Button size="sm" variant="primary" disabled={!s.openaiKey || oa.busy} onClick={testOpenAi}>{oa.busy ? <Spinner /> : 'Test key & load models'}</Button>
            {oa.msg && <span className={`text-xs ${oa.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{oa.msg}</span>}
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Field label="Chat model (planning & review)">
              {models ? <select className={inputCls} value={s.openaiTextModel} onChange={(e) => set({ openaiTextModel: e.target.value })}>{models.text.map((m) => <option key={m}>{m}</option>)}</select>
                : <input className={inputCls} value={s.openaiTextModel} placeholder="click “Test key” to choose" onChange={(e) => set({ openaiTextModel: e.target.value.trim() })} />}
            </Field>
            <Field label="Image model">
              {models?.image.length ? <select className={inputCls} value={s.imageModel} onChange={(e) => set({ imageModel: e.target.value })}>{models.image.map((m) => <option key={m}>{m}</option>)}</select>
                : <input className={inputCls} value={s.imageModel} onChange={(e) => set({ imageModel: e.target.value.trim() })} />}
            </Field>
            <Field label="Image quality" hint={QUALITY_HELP[s.imageQuality]}>
              <select className={inputCls} value={s.imageQuality} onChange={(e) => set({ imageQuality: e.target.value as AiSettings['imageQuality'] })}>
                {(['low', 'medium', 'high', 'xhigh', 'max'] as const).map((q) => <option key={q}>{q}</option>)}
              </select>
            </Field>
          </div>
        </section>

        <section className="space-y-3 rounded-xl border border-ink-600 bg-ink-800 p-4">
          <div className="flex items-center gap-2"><b className="text-base">Anthropic Claude</b> <Badge tone={s.anthropicKey ? 'emerald' : 'slate'}>{s.anthropicKey ? 'key added' : 'optional'}</Badge></div>
          <p className="text-xs text-slate-400">Optional. If you have a Claude key, Claude can do the art direction and composition review instead of ChatGPT. Key from <a className="text-violet-300 underline" href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com</a>. Claude cannot paint images, so you still need OpenAI for those.</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[2fr_1fr]">
            <Field label="Anthropic API key"><input type="password" autoComplete="off" spellCheck={false} className={`${inputCls} font-mono`} placeholder="sk-ant-…" value={s.anthropicKey} onChange={(e) => { set({ anthropicKey: e.target.value.trim() }); setCl({ busy: false, msg: '' }); }} /></Field>
            <Field label="Claude model"><input className={inputCls} value={s.claudeModel} onChange={(e) => set({ claudeModel: e.target.value.trim() })} /></Field>
          </div>
          <div className="flex items-center gap-3">
            <Button size="sm" disabled={!s.anthropicKey || cl.busy} onClick={testClaude}>{cl.busy ? <Spinner /> : 'Test Claude key'}</Button>
            {cl.msg && <span className={`text-xs ${cl.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{cl.msg}</span>}
          </div>
        </section>

        {s.openaiKey && s.anthropicKey && (
          <Field label="Use for planning & review">
            <div className="flex gap-2">
              <Button variant={s.textProvider === 'openai' ? 'primary' : 'secondary'} onClick={() => set({ textProvider: 'openai' })}>ChatGPT</Button>
              <Button variant={s.textProvider === 'claude' ? 'primary' : 'secondary'} onClick={() => set({ textProvider: 'claude' })}>Claude</Button>
            </div>
          </Field>
        )}

        <Toggle checked={s.remember} onChange={(v) => set({ remember: v })} label={<span>Remember my keys on this device <span className="text-slate-500">— turn off on a shared computer: keys are then forgotten when the tab closes</span></span>} />
        {!textReady && s.openaiKey && <p className="text-xs text-amber-300">Click “Test key & load models” so a chat model gets selected, otherwise the app uses its built-in layout planner.</p>}
      </div>
    </Modal>
  );
}
