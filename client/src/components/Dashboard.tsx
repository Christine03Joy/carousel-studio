// Dashboard: create, recent projects, saved designs, templates, brand assets.
import { useEffect, useState } from 'react';
import { MAX_SLIDES, MIN_SLIDES, emptyDoc, newId, suggestSlideCount, type AssetMeta, type BrandKit, type CarouselDoc, type ImageLayer, type ProjectSummary } from '../../../shared/types';
import { api, type Status } from '../lib/api';
import { TEMPLATES } from '../lib/templates';
import { assetUrl, ensureImages, renderToCanvas } from '../lib/render';
import { ensureFonts } from '../lib/fonts';
import { containCanvas, coverCanvas } from '../lib/checks';
import { BrandKits } from './BrandKits';
import { Badge, Button, ErrorBox, Field, Modal, Spinner, inputCls, pickFiles } from './ui';

interface Props {
  status: Status | null;
  onOpen: (id: string, tab?: 'create' | 'add') => void;
  onSettings: () => void;
}

export function Dashboard({ status, onOpen, onSettings }: Props) {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [dialog, setDialog] = useState<null | 'ai' | 'upload' | 'blank'>(null);
  const [error, setError] = useState('');
  const [tplThumbs, setTplThumbs] = useState<Record<string, string>>({});
  const load = () => api.projects().then(setProjects).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    (async () => {
      const out: Record<string, string> = {};
      for (const t of TEMPLATES) {
        const d = t.build(5);
        await ensureFonts(d);
        out[t.id] = renderToCanvas(d, 0.06).toDataURL('image/jpeg', 0.85);
      }
      setTplThumbs(out);
    })();
  }, []);

  async function fromTemplate(id: string) {
    const t = TEMPLATES.find((x) => x.id === id)!;
    const p = await api.createProject({ name: t.name, slideCount: 5, doc: t.build(5) });
    onOpen(p.id, 'add');
  }

  const saved = projects?.filter((p) => p.saved) ?? [];
  return (
    <div className="h-full overflow-y-auto">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-ink-700 bg-ink-950/85 px-8 py-4 backdrop-blur">
        <Logo />
        <div>
          <h1 className="font-display text-xl font-semibold tracking-tight">Carousel Studio</h1>
          <p className="text-[11px] text-slate-500">Seamless carousel designer & 9:16 auto-slicer</p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Pill ok={!!status?.claude.configured} label={status?.claude.configured ? 'Claude ready' : 'Claude off'} />
          <Pill ok={!!status?.image.configured} label={status?.image.configured ? (status.image.test ? 'Images: test mode' : 'AI images ready') : 'AI images off'} />
          <Button size="sm" variant="ghost" onClick={onSettings}>⚙ AI settings</Button>
        </div>
      </header>

      <div className="mx-auto max-w-7xl space-y-12 px-8 py-10">
        {error && <ErrorBox message={error} onClose={() => setError('')} />}
        <section className="relative overflow-hidden rounded-3xl border border-ink-600 bg-gradient-to-br from-ink-800 via-ink-850 to-indigo-950 p-10">
          <div className="pointer-events-none absolute -right-20 -top-24 h-80 w-80 rounded-full bg-violet-600/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 left-1/3 h-72 w-72 rounded-full bg-sky-500/10 blur-3xl" />
          <h2 className="font-display text-4xl font-semibold leading-tight">One continuous design.<br /><span className="grad-text">Perfect 9:16 slides.</span></h2>
          <p className="mt-3 max-w-xl text-slate-300">Describe your idea or upload a panorama. The AI composes the whole carousel as one piece, checks every boundary, then slices it into pixel-perfect 1080 × 1920 images — no Photoshop.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button variant="primary" size="lg" onClick={() => setDialog('ai')}>✨ Create new carousel</Button>
            <Button size="lg" onClick={() => setDialog('upload')}>⬆ Upload & slice a panorama</Button>
            <Button size="lg" variant="ghost" onClick={() => setDialog('blank')}>Blank canvas</Button>
          </div>
        </section>

        <Section title="Recent projects">
          {projects === null ? <Spinner /> : projects.length === 0 ? <p className="text-sm text-slate-500">No projects yet — create your first carousel above.</p> : (
            <ProjectGrid items={projects} onOpen={onOpen} onChange={load} />
          )}
        </Section>

        <Section title="Saved designs" hint="Star ★ a project in the editor to keep it here.">
          {saved.length === 0 ? <p className="text-sm text-slate-500">Nothing saved yet.</p> : <ProjectGrid items={saved} onOpen={onOpen} onChange={load} />}
        </Section>

        <Section title="Seamless templates" hint="Vector designs that flow across slides — no AI needed. Brand colours can be applied in the editor.">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {TEMPLATES.map((t) => (
              <button key={t.id} onClick={() => fromTemplate(t.id)} className="group overflow-hidden rounded-xl border border-ink-600 bg-ink-850 text-left transition hover:border-violet-400">
                {tplThumbs[t.id] ? <img src={tplThumbs[t.id]} alt="" className="aspect-[45/16] w-full object-cover" /> : <div className="aspect-[45/16] w-full animate-pulse bg-ink-800" />}
                <div className="p-3"><p className="text-sm font-semibold">{t.name}</p><p className="text-xs text-slate-400">{t.description}</p></div>
              </button>
            ))}
          </div>
        </Section>

        <Section title="Brand assets" hint="Brand kits hold your colours, fonts and logos for quick reuse in briefs.">
          <BrandKits />
        </Section>
      </div>

      {dialog && <NewProjectDialog start={dialog} onClose={() => setDialog(null)} onCreated={(id, tab) => { setDialog(null); onOpen(id, tab); }} />}
    </div>
  );
}

function ProjectGrid({ items, onOpen, onChange }: { items: ProjectSummary[]; onOpen: (id: string) => void; onChange: () => void }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {items.map((p) => (
        <div key={p.id} className="group overflow-hidden rounded-xl border border-ink-600 bg-ink-850 transition hover:border-violet-400">
          <button onClick={() => onOpen(p.id)} className="block w-full">
            {p.thumbnail ? <img src={p.thumbnail} alt="" className="aspect-[2/1] w-full bg-ink-800 object-cover object-left" /> : <div className="flex aspect-[2/1] w-full items-center justify-center bg-ink-800 text-xs text-slate-500">No preview yet</div>}
          </button>
          <div className="flex items-center gap-2 p-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{p.saved && <span className="text-amber-300">★ </span>}{p.name}</p>
              <p className="text-[11px] text-slate-500">{p.slideCount} slides · {new Date(p.updatedAt).toLocaleString()}</p>
            </div>
            <div className="flex opacity-0 transition group-hover:opacity-100">
              <button title="Duplicate" className="rounded px-1.5 py-1 text-slate-400 hover:bg-ink-700 hover:text-white" onClick={async () => { await api.duplicateProject(p.id); onChange(); }}>⧉</button>
              <button title="Delete" className="rounded px-1.5 py-1 text-slate-400 hover:bg-rose-600/30 hover:text-rose-200" onClick={async () => { if (confirm(`Delete “${p.name}”? This cannot be undone.`)) { await api.deleteProject(p.id); onChange(); } }}>🗑</button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** New project: AI brief, upload a panorama (auto slide count + fit), or blank. */
function NewProjectDialog({ start, onClose, onCreated }: { start: 'ai' | 'upload' | 'blank'; onClose: () => void; onCreated: (id: string, tab: 'create' | 'add') => void }) {
  const [mode, setMode] = useState(start);
  const [name, setName] = useState('');
  const [slides, setSlides] = useState(5);
  const [asset, setAsset] = useState<AssetMeta | null>(null);
  const [fit, setFit] = useState<'cover' | 'contain'>('cover');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function upload() {
    const [f] = await pickFiles('image/*', false);
    if (!f) return;
    setBusy(true); setError('');
    try {
      const m = await api.uploadAsset(f, 'upload', f.name);
      setAsset(m);
      setSlides(suggestSlideCount(m.width, m.height));
      if (!name) setName(f.name.replace(/\.[^.]+$/, '').slice(0, 60));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  useEffect(() => { if (start === 'upload') upload(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function create() {
    setBusy(true); setError('');
    try {
      let doc: CarouselDoc = emptyDoc(slides);
      if (mode === 'upload' && asset) {
        const base: ImageLayer = { id: newId('l'), name: 'Panorama', type: 'image', role: 'background', assetId: asset.id, x: 0, y: 0, w: asset.width, h: asset.height, rotation: 0, opacity: 1 };
        doc = { ...doc, background: { kind: 'solid', color: '#000000' }, layers: [fit === 'cover' ? coverCanvas(base, slides) : containCanvas(base, slides)] };
        await ensureImages(doc);
      }
      const p = await api.createProject({ name: name.trim() || (mode === 'upload' ? 'Panorama carousel' : 'Untitled carousel'), slideCount: slides, doc });
      onCreated(p.id, mode === 'ai' ? 'create' : 'add');
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  const exact = asset ? asset.width / asset.height : 0;
  const ideal = slides * (1080 / 1920);
  const scaleNeeded = asset ? (fit === 'cover' ? Math.max((slides * 1080) / asset.width, 1920 / asset.height) : Math.min((slides * 1080) / asset.width, 1920 / asset.height)) : 1;
  return (
    <Modal title="Create new carousel" onClose={onClose} footer={<>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={busy || (mode === 'upload' && !asset)} onClick={create}>{busy ? <Spinner /> : mode === 'ai' ? 'Continue to AI brief →' : 'Create'}</Button>
    </>}>
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {([['ai', '✨ AI design'], ['upload', '⬆ Upload panorama'], ['blank', '▭ Blank']] as const).map(([m, l]) => (
            <Button key={m} variant={mode === m ? 'primary' : 'secondary'} onClick={() => setMode(m)}>{l}</Button>
          ))}
        </div>
        <Field label="Project name"><input className={inputCls} value={name} placeholder="e.g. Spring Launch" onChange={(e) => setName(e.target.value)} /></Field>
        {mode === 'upload' && (
          <div className="space-y-3 rounded-lg border border-ink-600 bg-ink-800 p-3">
            {asset ? (
              <>
                <img src={assetUrl(asset.id)} alt="" className="max-h-40 w-full rounded-md object-contain" />
                <p className="text-xs text-slate-300">{asset.width} × {asset.height}px · ratio {exact.toFixed(3)} → fits <b>{suggestSlideCount(asset.width, asset.height)} slides</b> best{Math.abs(exact - ideal) / ideal < 0.005 ? ' (exact fit, nothing cropped)' : ''}.</p>
                <div className="flex gap-2">
                  <Button size="sm" variant={fit === 'cover' ? 'primary' : 'secondary'} onClick={() => setFit('cover')}>Fill all slides</Button>
                  <Button size="sm" variant={fit === 'contain' ? 'primary' : 'secondary'} onClick={() => setFit('contain')}>Show whole image</Button>
                  <Button size="sm" variant="ghost" onClick={upload}>Choose another…</Button>
                </div>
                <p className="text-[11px] text-slate-500">{fit === 'cover' ? 'Fills every slide; edges that do not fit are cropped (you can reposition it).' : 'The whole image stays visible; empty edges show the background colour.'} Never stretched.{scaleNeeded > 1.05 ? ` Image will be enlarged ${scaleNeeded.toFixed(2)}× — it may look slightly soft.` : ''}</p>
              </>
            ) : <Button onClick={upload} disabled={busy}>{busy ? <Spinner /> : 'Choose a panoramic image…'}</Button>}
          </div>
        )}
        <Field label="Number of slides" hint={`Canvas: ${slides * 1080} × 1920 px (each slide 1080 × 1920)`}>
          <div className="flex items-center gap-3">
            <input type="range" min={MIN_SLIDES} max={MAX_SLIDES} value={slides} onChange={(e) => setSlides(Number(e.target.value))} className="flex-1" />
            <span className="w-8 text-right text-sm font-semibold">{slides}</span>
          </div>
        </Field>
        {error && <ErrorBox message={error} />}
      </div>
    </Modal>
  );
}

export function SettingsModal({ status, onClose }: { status: Status | null; onClose: () => void }) {
  const [test, setTest] = useState<{ busy: boolean; msg: string; ok?: boolean }>({ busy: false, msg: '' });
  async function run() {
    setTest({ busy: true, msg: '' });
    try { const r = await api.testClaude(); setTest({ busy: false, ok: true, msg: `“${r.reply}” — ${r.model}, ${(r.ms / 1000).toFixed(1)}s` }); }
    catch (e) { setTest({ busy: false, ok: false, msg: (e as Error).message }); }
  }
  return (
    <Modal title="AI settings" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div className="rounded-lg border border-ink-600 bg-ink-800 p-3">
          <div className="flex items-center gap-2"><b>Claude</b> <Badge tone={status?.claude.configured ? 'emerald' : 'slate'}>{status?.claude.configured ? 'configured' : 'not configured'}</Badge></div>
          <p className="mt-1 text-xs text-slate-400">Art direction (whole-carousel concept, layout, copy) and the composition review. Model: {status?.claude.model}. Key: <code>ANTHROPIC_API_KEY</code>.</p>
          <Button size="sm" className="mt-2" disabled={!status?.claude.configured || test.busy} onClick={run}>{test.busy ? <Spinner /> : 'Test Claude connection'}</Button>
          {test.msg && <p className={`mt-2 text-xs ${test.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{test.msg}</p>}
        </div>
        <div className="rounded-lg border border-ink-600 bg-ink-800 p-3">
          <div className="flex items-center gap-2"><b>Image generation</b> <Badge tone={status?.image.configured ? 'emerald' : 'slate'}>{status?.image.configured ? 'configured' : 'not configured'}</Badge></div>
          <p className="mt-1 text-xs text-slate-400">Provider: {status?.image.label} {status?.image.model && `(${status.image.model})`}. Key: <code>OPENAI_API_KEY</code>. Paints the continuous panorama and regenerates selected areas.</p>
        </div>
        <p className="text-xs text-slate-400">Keys live only in the <code>.env</code> file in the app folder and are used by the local server — never sent to the browser. After editing <code>.env</code>, restart the app (<code>stop.ps1</code> then <code>start.ps1</code>). Without keys you can still upload panoramas, use templates, edit, check and export.</p>
      </div>
    </Modal>
  );
}

const Section = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <section>
    <div className="mb-4 flex items-baseline gap-3"><h2 className="text-lg font-semibold">{title}</h2>{hint && <span className="text-xs text-slate-500">{hint}</span>}</div>
    {children}
  </section>
);
const Pill = ({ ok, label }: { ok: boolean; label: string }) => (
  <span className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${ok ? 'border-emerald-500/30 text-emerald-300' : 'border-ink-600 text-slate-400'}`}><span className={`h-1.5 w-1.5 rounded-full ${ok ? 'bg-emerald-400' : 'bg-slate-500'}`} />{label}</span>
);
export const Logo = () => (
  <svg width="34" height="34" viewBox="0 0 32 32"><rect x="1" y="6" width="9" height="20" rx="2" fill="#a78bfa" /><rect x="11.5" y="6" width="9" height="20" rx="2" fill="#818cf8" /><rect x="22" y="6" width="9" height="20" rx="2" fill="#60a5fa" /><path d="M2 20 C 10 12, 20 26, 30 14" stroke="white" strokeWidth="1.6" fill="none" /></svg>
);

export type { BrandKit };
