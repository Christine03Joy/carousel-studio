// Left panel tab: AI creative brief -> whole-carousel generation.
import { useEffect, useState } from 'react';
import { DESIGN_STYLES, MAX_SLIDES, MIN_SLIDES, type AssetMeta, type BrandKit, type Brief } from '../../../shared/types';
import { api, type Status } from '../lib/api';
import { AssetImg } from './AssetImg';
import { Button, ColorInput, ErrorBox, Field, Spinner, Toggle, inputCls, pickFiles } from './ui';

interface Props {
  brief: Brief;
  setBrief: (b: Brief) => void;
  slideCount: number;
  setSlideCount: (n: number) => void;
  status: Status | null;
  busy: boolean;
  progress: string[];
  error: string;
  clearError: () => void;
  onGenerate: () => void;
  onSettings: () => void;
}

export function CreatePanel({ brief, setBrief, slideCount, setSlideCount, status, busy, progress, error, clearError, onGenerate, onSettings }: Props) {
  const [brands, setBrands] = useState<BrandKit[]>([]);
  const [refs, setRefs] = useState<AssetMeta[]>([]);
  const [uploading, setUploading] = useState(false);
  const [color, setColor] = useState('#8b5cf6');
  const set = (p: Partial<Brief>) => setBrief({ ...brief, ...p });

  useEffect(() => { api.brands().then(setBrands).catch(() => {}); }, []);
  useEffect(() => {
    if (!brief.referenceAssetIds.length) { setRefs([]); return; }
    api.assets().then((all) => setRefs(brief.referenceAssetIds.map((id) => all.find((a) => a.id === id)).filter((a): a is AssetMeta => !!a))).catch(() => {});
  }, [brief.referenceAssetIds]);

  async function addRefs() {
    const files = await pickFiles('image/*', true);
    if (!files.length) return;
    setUploading(true);
    try {
      const metas = await Promise.all(files.map((f) => api.uploadAsset(f, 'reference', f.name)));
      set({ referenceAssetIds: [...brief.referenceAssetIds, ...metas.map((m) => m.id)].slice(0, 8) });
    } finally { setUploading(false); }
  }
  async function addLogo() {
    const [f] = await pickFiles('image/*', false);
    if (!f) return;
    const m = await api.uploadAsset(f, 'logo', f.name);
    set({ logoAssetId: m.id });
  }
  function applyBrand(id: string) {
    const b = brands.find((x) => x.id === id);
    if (!b) { set({ brandKitId: '' }); return; }
    set({ brandKitId: b.id, brandColors: b.colors.slice(0, 6), logoAssetId: b.logoAssetIds[0] ?? brief.logoAssetId });
  }

  const textOk = status?.text.configured;
  const imgOk = status?.image.configured;
  return (
    <div className="space-y-4 p-4">
      <div className="rounded-lg border border-ink-600 bg-ink-800/60 p-3 text-xs leading-relaxed text-slate-400">
        <div className="flex items-center gap-2"><Dot ok={!!textOk} /> Art direction & review: {textOk ? <b className="text-slate-200">{status?.text.label} ({status?.text.model})</b> : <span>built-in planner (add your key for ChatGPT / Claude)</span>}</div>
        <div className="mt-1 flex items-center gap-2"><Dot ok={!!imgOk} /> Images: {imgOk ? <b className="text-slate-200">{status?.image.label}{status?.image.test ? ' — test mode' : ''}</b> : <span>off (add your OpenAI key for AI imagery)</span>}</div>
        {!(textOk && imgOk) && <button onClick={onSettings} className="mt-2 text-violet-300 underline hover:text-violet-200">🔑 Add my API key</button>}
      </div>

      <Field label="Creative brief" hint="Describe the whole story left to right. The AI paints one continuous panorama.">
        <textarea className={`${inputCls} min-h-28`} placeholder="e.g. A luxury electric SUV driving along a coastal road at sunset; the road flows through every slide and ends at a modern glass showroom." value={brief.prompt} onChange={(e) => set({ prompt: e.target.value })} />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Style">
          <select className={inputCls} value={brief.style} onChange={(e) => set({ style: e.target.value })}>
            {DESIGN_STYLES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Slides">
          <select className={inputCls} value={slideCount} onChange={(e) => setSlideCount(Number(e.target.value))}>
            {Array.from({ length: MAX_SLIDES - MIN_SLIDES + 1 }, (_, i) => i + MIN_SLIDES).map((n) => <option key={n} value={n}>{n} slides</option>)}
          </select>
        </Field>
      </div>

      <Field label="Headlines & copy" hint="One line per text, in order. Leave empty to let the AI write it.">
        <textarea className={`${inputCls} min-h-20`} placeholder={'Drive the future\nZero emissions, all thrill\nBook a test drive'} value={brief.headlines.join('\n')} onChange={(e) => set({ headlines: e.target.value.split('\n') })} />
      </Field>

      {brands.length > 0 && (
        <Field label="Brand kit">
          <select className={inputCls} value={brief.brandKitId} onChange={(e) => applyBrand(e.target.value)}>
            <option value="">— none —</option>
            {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Field>
      )}

      <Field label="Brand colours">
        <div className="flex flex-wrap items-center gap-1.5">
          {brief.brandColors.map((c, i) => (
            <button key={i} title="Remove" onClick={() => set({ brandColors: brief.brandColors.filter((_, j) => j !== i) })} className="h-7 w-7 rounded-md border border-white/20" style={{ background: c }} />
          ))}
          <div className="w-36"><ColorInput value={color} onChange={setColor} /></div>
          <Button size="sm" onClick={() => /^#[0-9a-f]{6}$/i.test(color) && set({ brandColors: [...brief.brandColors, color].slice(0, 6) })}>Add</Button>
        </div>
      </Field>

      <Field label="Reference images" hint="Product, person, place or mood. Used for both art direction and image generation.">
        <div className="flex flex-wrap gap-2">
          {refs.map((a) => (
            <div key={a.id} className="group relative">
              <AssetImg id={a.id} className="h-16 w-16 rounded-md object-cover" />
              <button onClick={() => set({ referenceAssetIds: brief.referenceAssetIds.filter((x) => x !== a.id) })} className="absolute -right-1.5 -top-1.5 hidden h-5 w-5 rounded-full bg-rose-500 text-[10px] text-white group-hover:block">✕</button>
            </div>
          ))}
          <button onClick={addRefs} className="flex h-16 w-16 items-center justify-center rounded-md border border-dashed border-ink-500 text-xs text-slate-400 hover:border-violet-400 hover:text-violet-300">{uploading ? <Spinner /> : '+ Add'}</button>
        </div>
      </Field>

      <Field label="Logo">
        <div className="flex items-center gap-2">
          {brief.logoAssetId ? <AssetImg id={brief.logoAssetId} alt="logo" className="checker h-12 max-w-28 rounded-md object-contain p-1" /> : <span className="text-xs text-slate-500">No logo</span>}
          <Button size="sm" onClick={addLogo}>{brief.logoAssetId ? 'Change' : 'Upload logo'}</Button>
          {brief.logoAssetId && <Button size="sm" variant="ghost" onClick={() => set({ logoAssetId: '' })}>Remove</Button>}
        </div>
      </Field>

      <Toggle checked={brief.imagesEnabled} onChange={(v) => set({ imagesEnabled: v })} label="Generate AI imagery (otherwise a graphic design)" />

      {error && <ErrorBox message={error} onClose={clearError} />}

      <Button variant="primary" size="lg" className="w-full" disabled={busy} onClick={onGenerate}>
        {busy ? <><Spinner /> Designing…</> : '✨ Generate seamless carousel'}
      </Button>
      {busy && (
        <ol className="space-y-1 text-xs text-slate-400">
          {progress.map((m, i) => <li key={i} className={i === progress.length - 1 ? 'text-violet-300' : ''}>{i === progress.length - 1 ? '▸' : '✓'} {m}</li>)}
        </ol>
      )}
      {!busy && <p className="text-[11px] text-slate-500">Generating replaces the current design (you can undo with Ctrl+Z). Text stays editable and is placed on top of the image, so it is never baked in or cut off.</p>}
    </div>
  );
}

const Dot = ({ ok }: { ok: boolean }) => <span className={`h-2 w-2 shrink-0 rounded-full ${ok ? 'bg-emerald-400' : 'bg-slate-500'}`} />;
