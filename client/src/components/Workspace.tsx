// Creation workspace: brief + tools (left), panoramic canvas + slide strip (centre),
// properties + composition review (right). Also hosts the export screen.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SLIDE_H, SLIDE_W, MAX_SLIDES, MIN_SLIDES, newId, type Analysis, type AssetMeta, type Background, type Brief, type CarouselDoc, type ImageLayer, type Layer, type Project, type Suggestion, type TextLayer } from '../../../shared/types';
import { api, waitForJob, type Status } from '../lib/api';
import { useHistory } from '../lib/history';
import { layerBounds, loadImage, renderToCanvas, onImageLoaded } from '../lib/render';
import { applyAction, containCanvas, coverCanvas, runLocalChecks } from '../lib/checks';
import { TEMPLATES } from '../lib/templates';
import { analysisPreview } from '../lib/exporter';
import { CanvasEditor, isTyping, type EditorHandle } from './CanvasEditor';
import { CreatePanel } from './CreatePanel';
import { AddPanel } from './AddPanel';
import { Inspector } from './Inspector';
import { AnalysisPanel } from './AnalysisPanel';
import { SlideInspector, SlideStrip, SwipePreview } from './Previews';
import { ExportView } from './ExportView';
import { Button, ErrorBox, Field, Modal, Spinner, Toggle, inputCls, pickFiles } from './ui';

interface Props { project: Project; status: Status | null; onExit: () => void; onSettings: () => void; initialTab?: 'create' | 'add' }

export function Workspace({ project, status, onExit, onSettings, initialTab }: Props) {
  const h = useHistory<CarouselDoc>(project.doc);
  const doc = h.doc;
  const [name, setName] = useState(project.name);
  const [brief, setBrief] = useState<Brief>(project.brief);
  const [saved, setSaved] = useState(project.saved);
  const [analysis, setAnalysis] = useState<Analysis | null>(project.lastAnalysis ?? null);
  const [ignored, setIgnored] = useState<string[]>(project.ignoredChecks ?? []);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [leftTab, setLeftTab] = useState<'create' | 'add'>(initialTab ?? (project.doc.layers.length ? 'add' : 'create'));
  const [rightTab, setRightTab] = useState<'props' | 'review'>('props');
  const [mode, setMode] = useState<'edit' | 'export'>('edit');
  const [showGuides, setShowGuides] = useState(true);
  const [showSafe, setShowSafe] = useState(false);
  const [showSubjects, setShowSubjects] = useState(true);
  const [tool, setTool] = useState<'select' | 'region'>('select');
  const [region, setRegion] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [regen, setRegen] = useState<{ open: boolean; prompt: string; busy: boolean; progress: string[]; error: string }>({ open: false, prompt: '', busy: false, progress: [], error: '' });
  const [zoom, setZoom] = useState(0.2);
  const [preview, setPreview] = useState<{ canvas: HTMLCanvasElement | null; v: number }>({ canvas: null, v: 0 });
  const [gen, setGen] = useState({ busy: false, progress: [] as string[], error: '' });
  const [ana, setAna] = useState({ busy: false, progress: [] as string[], error: '' });
  const [inspect, setInspect] = useState<number | null>(null);
  const [swipe, setSwipe] = useState(false);
  const [assets, setAssets] = useState<Record<string, AssetMeta>>({});
  const [exportScale, setExportScale] = useState(1);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [activeSlide, setActiveSlide] = useState(1);
  const [toast, setToast] = useState('');
  const editor = useRef<EditorHandle>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const first = useRef(true);

  const selected = doc.layers.find((l) => l.id === selectedId) ?? null;
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2600); };

  // ---------- asset metadata (for resolution checks / regeneration) ----------
  useEffect(() => {
    const ids = doc.layers.filter((l) => l.type === 'image').map((l) => (l as ImageLayer).assetId).filter((id) => !assets[id]);
    if (!ids.length) return;
    api.assets().then((all) => setAssets((m) => { const n = { ...m }; for (const a of all) n[a.id] = a; return n; })).catch(() => {});
  }, [doc.layers, assets]);

  // ---------- low-res preview for the slide strip ----------
  const [imgTick, setImgTick] = useState(0);
  useEffect(() => onImageLoaded(() => setImgTick((t) => t + 1)), []);
  useEffect(() => {
    const t = setTimeout(() => setPreview((p) => ({ canvas: renderToCanvas(doc, 0.18), v: p.v + 1 })), 120);
    return () => clearTimeout(t);
  }, [doc, imgTick]);
  useEffect(() => {
    const f = () => setImgTick((t) => t + 1);
    document.fonts?.addEventListener?.('loadingdone', f);
    return () => document.fonts?.removeEventListener?.('loadingdone', f);
  }, []);

  // ---------- autosave ----------
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setSaveState('saving');
    const t = setTimeout(async () => {
      try {
        let thumbnail: string | undefined;
        if (preview.canvas) {
          const c = document.createElement('canvas');
          const s = Math.min(1, 900 / preview.canvas.width);
          c.width = Math.round(preview.canvas.width * s); c.height = Math.round(preview.canvas.height * s);
          c.getContext('2d')!.drawImage(preview.canvas, 0, 0, c.width, c.height);
          thumbnail = c.toDataURL('image/jpeg', 0.78);
        }
        await api.updateProject(project.id, { name, doc, brief, saved, lastAnalysis: analysis, ignoredChecks: ignored, ...(thumbnail ? { thumbnail } : {}) });
        setSaveState('saved');
      } catch { setSaveState('error'); }
    }, 900);
    return () => clearTimeout(t);
  }, [doc, name, brief, saved, analysis, ignored, project.id, preview.canvas]);

  // ---------- checks ----------
  const assetSizes = useMemo(() => Object.fromEntries(Object.values(assets).map((a) => [a.id, { width: a.width, height: a.height }])), [assets]);
  const local = useMemo(() => runLocalChecks(doc, analysis?.subjects ?? [], exportScale, assetSizes).filter((s) => !ignored.includes(s.id)), [doc, analysis, exportScale, assetSizes, ignored, imgTick]); // eslint-disable-line react-hooks/exhaustive-deps
  const allIssues = useMemo(() => [...local, ...(analysis?.suggestions.filter((s) => s.status === 'open') ?? [])], [local, analysis]);

  // ---------- layer helpers ----------
  const updateLayer = useCallback((id: string, patch: Partial<Layer>, mergeKey?: string) => {
    h.change({ ...doc, layers: doc.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l)) }, mergeKey);
  }, [doc, h]);
  const addLayer = (l: Layer, atBottom = false) => {
    h.change({ ...doc, layers: atBottom ? [l, ...doc.layers] : [...doc.layers, l] });
    setSelectedId(l.id);
    setRightTab('props');
  };
  const slideX = (k = activeSlide) => (Math.min(doc.slideCount, Math.max(1, k)) - 1) * SLIDE_W;

  function addText(kind: 'headline' | 'body') {
    const l: TextLayer = {
      id: newId('l'), name: kind === 'headline' ? 'Headline' : 'Text', type: 'text',
      text: kind === 'headline' ? 'Your headline' : 'Add your message here.',
      x: slideX() + 100, y: kind === 'headline' ? 300 : 1300, w: SLIDE_W - 200, h: 100, rotation: 0, opacity: 1,
      fontFamily: kind === 'headline' ? 'Playfair Display' : 'Inter', fontSize: kind === 'headline' ? 120 : 52, fontWeight: kind === 'headline' ? 700 : 500,
      italic: false, color: '#ffffff', align: 'left', lineHeight: kind === 'headline' ? 1.05 : 1.3, letterSpacing: 0, uppercase: false, shadow: true, allowSpan: false,
    };
    addLayer(l);
    setTimeout(() => textRef.current?.select(), 50);
  }
  function addShape(shape: 'rect' | 'ellipse' | 'line' | 'wave') {
    const W = doc.slideCount * SLIDE_W;
    const across = shape === 'line' || shape === 'wave';
    addLayer({
      id: newId('l'), name: { rect: 'Rectangle', ellipse: 'Circle', line: 'Line', wave: 'Wave' }[shape], type: 'shape', shape,
      x: across ? 0 : slideX() + 290, y: across ? 1100 : 760, w: across ? W : 500, h: across ? (shape === 'wave' ? 240 : 8) : 500,
      rotation: 0, opacity: 1, fill: across ? '' : '#8b5cf6', stroke: across ? '#ffffff' : '', strokeWidth: across ? 8 : 0, radius: shape === 'rect' ? 24 : 0, waves: doc.slideCount * 0.75,
    });
  }
  async function uploadImage(kind: 'upload' | 'logo'): Promise<AssetMeta | null> {
    const [f] = await pickFiles('image/*', false);
    if (!f) return null;
    try {
      const m = await api.uploadAsset(f, kind, f.name);
      setAssets((a) => ({ ...a, [m.id]: m }));
      await loadImage(m.id);
      return m;
    } catch (e) { flash((e as Error).message); return null; }
  }
  async function addImage(role: 'photo' | 'logo' | 'background') {
    const m = await uploadImage(role === 'logo' ? 'logo' : 'upload');
    if (!m) return;
    const base: ImageLayer = { id: newId('l'), name: role === 'background' ? 'Panorama' : role === 'logo' ? 'Logo' : (m.name || 'Image'), type: 'image', role, assetId: m.id, x: 0, y: 0, w: m.width, h: m.height, rotation: 0, opacity: 1 };
    if (role === 'background') { addLayer(coverCanvas(base, doc.slideCount), true); return; }
    const w = role === 'logo' ? 260 : SLIDE_W * 0.7;
    const hh = (m.height / m.width) * w;
    addLayer({ ...base, w, h: hh, x: slideX() + (SLIDE_W - w) / 2, y: role === 'logo' ? SLIDE_H - hh - 150 : (SLIDE_H - hh) / 2 });
  }
  async function replaceImage(id: string) {
    const l = doc.layers.find((x) => x.id === id);
    if (!l || l.type !== 'image') return;
    const m = await uploadImage(l.role === 'logo' ? 'logo' : 'upload');
    if (!m) return;
    const cx = l.x + l.w / 2, cy = l.y + l.h / 2;
    const hh = (m.height / m.width) * l.w;
    updateLayer(id, { assetId: m.id, h: hh, y: cy - hh / 2, x: cx - l.w / 2 } as Partial<Layer>);
  }
  function fitLayer(id: string, how: 'cover' | 'contain') {
    const l = doc.layers.find((x) => x.id === id);
    if (l) updateLayer(id, (how === 'cover' ? coverCanvas(l, doc.slideCount) : containCanvas(l, doc.slideCount)) as Partial<Layer>);
  }
  function reorder(id: string, dir: 'up' | 'down' | 'top' | 'bottom') {
    const i = doc.layers.findIndex((l) => l.id === id);
    if (i < 0) return;
    const layers = [...doc.layers];
    const [l] = layers.splice(i, 1);
    const j = dir === 'up' ? Math.min(layers.length, i + 1) : dir === 'down' ? Math.max(0, i - 1) : dir === 'top' ? layers.length : 0;
    layers.splice(j, 0, l);
    h.change({ ...doc, layers });
  }
  const remove = (id: string) => { h.change({ ...doc, layers: doc.layers.filter((l) => l.id !== id) }); setSelectedId(null); };
  function duplicate(id: string) {
    const l = doc.layers.find((x) => x.id === id);
    if (!l) return;
    const copy = { ...l, id: newId('l'), name: `${l.name} copy`, x: l.x + 40, y: l.y + 40 } as Layer;
    const i = doc.layers.indexOf(l);
    const layers = [...doc.layers];
    layers.splice(i + 1, 0, copy);
    h.change({ ...doc, layers });
    setSelectedId(copy.id);
  }
  const setSlideCount = (n: number) => h.change({ ...doc, slideCount: Math.min(MAX_SLIDES, Math.max(MIN_SLIDES, n)) });
  const shiftAll = (dx: number) => {
    h.change({ ...doc, layers: doc.layers.map((l) => ({ ...l, x: l.x + dx })) }, 'shift');
    if (analysis) setAnalysis({ ...analysis, subjects: analysis.subjects.map((s) => ({ ...s, box: { ...s.box, x: s.box.x + dx } })) });
  };
  function applyTemplate(id: string) {
    const t = TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    if (doc.layers.length && !confirm('Replace the current design with this template? (You can undo.)')) return;
    h.change(t.build(doc.slideCount, brief.brandColors));
    setAnalysis(null);
    setSelectedId(null);
    setTimeout(() => editor.current?.fit(), 0);
  }

  // ---------- AI generation ----------
  async function generate() {
    if (doc.layers.length && !confirm('Generate a new design? It replaces the current one (you can undo).')) return;
    setGen({ busy: true, progress: ['Starting…'], error: '' });
    try {
      const cleanBrief = { ...brief, headlines: brief.headlines.map((s) => s.trim()).filter(Boolean) };
      const { jobId } = await api.generate(cleanBrief, doc.slideCount);
      const r = await waitForJob<{ doc: CarouselDoc; plan: { title: string; concept: string }; assets: AssetMeta[] }>(jobId, (p) => setGen((g) => ({ ...g, progress: p })));
      setGen((g) => ({ ...g, progress: [...g.progress, 'Downloading the finished image…'] }));
      await api.collectJobAssets(jobId, r.assets);
      await Promise.all(r.doc.layers.filter((l) => l.type === 'image').map((l) => loadImage((l as ImageLayer).assetId).catch(() => {})));
      h.change(r.doc);
      setAnalysis(null);
      setSelectedId(null);
      if (/^Untitled/.test(name) && r.plan.title) setName(r.plan.title.slice(0, 80));
      setGen({ busy: false, progress: [], error: '' });
      setLeftTab('add');
      setTimeout(() => editor.current?.fit(), 0);
      flash(`Design ready: ${r.plan.concept.slice(0, 90)}`);
    } catch (e) {
      setGen({ busy: false, progress: [], error: (e as Error).message });
    }
  }

  // ---------- AI composition review ----------
  async function runAnalysis() {
    setAna({ busy: true, progress: ['Rendering previews…'], error: '' });
    try {
      const blob = await analysisPreview(doc);
      const { jobId } = await api.analyze(blob, doc.layers, doc.slideCount);
      const r = await waitForJob<Analysis>(jobId, (p) => setAna((a) => ({ ...a, progress: p })));
      setAnalysis(r);
      setShowSubjects(true);
      setAna({ busy: false, progress: [], error: '' });
    } catch (e) {
      setAna({ busy: false, progress: [], error: (e as Error).message });
    }
  }
  function applySuggestion(s: Suggestion) {
    const r = applyAction(doc, s.action, analysis);
    h.change(r.doc);
    let a = r.analysis !== undefined ? r.analysis : analysis;
    if (s.source === 'ai' && a) a = { ...a, suggestions: a.suggestions.map((x) => (x.id === s.id ? { ...x, status: 'accepted' as const } : x)) };
    setAnalysis(a ?? null);
    if (s.action.layerId) setSelectedId(s.action.layerId);
    flash('Applied. Ctrl+Z to undo.');
  }
  function rejectSuggestion(s: Suggestion) {
    if (s.source === 'local') setIgnored((ig) => [...ig, s.id]);
    else if (analysis) setAnalysis({ ...analysis, suggestions: analysis.suggestions.map((x) => (x.id === s.id ? { ...x, status: 'rejected' as const } : x)) });
  }
  function reviewIssue(s: Suggestion) {
    setMode('edit');
    if (s.action.layerId) setSelectedId(s.action.layerId);
    setTimeout(() => s.slides[0] && editor.current?.focusSlide(s.slides[0]), 0);
  }

  // ---------- AI region regeneration ----------
  const regenLayer = useMemo(() => {
    const r = region;
    const imgs = doc.layers.filter((l): l is ImageLayer => l.type === 'image' && !l.hidden && !l.rotation);
    if (selected?.type === 'image' && !selected.rotation) return selected;
    if (r) return [...imgs].reverse().find((l) => r.x < l.x + l.w && r.x + r.w > l.x && r.y < l.y + l.h && r.y + r.h > l.y) ?? null;
    return imgs.find((l) => l.role === 'background') ?? imgs[0] ?? null;
  }, [doc.layers, region, selected]);
  const canRegenerate = !!status?.image.configured && !!regenLayer;

  function startRegionTool() {
    setTool('region');
    setRegion(null);
    flash('Drag a rectangle over the area to repaint.');
  }
  function regenerateSlide(k: number) {
    setInspect(null);
    setRegion({ x: (k - 1) * SLIDE_W, y: 0, w: SLIDE_W, h: SLIDE_H });
    setRegen((r) => ({ ...r, open: true, error: '' }));
  }
  async function runRegen() {
    const l = regenLayer;
    const r = region;
    const meta = l ? assets[l.assetId] : null;
    if (!l || !r || !meta) return;
    // Canvas units -> image pixels (clipped to the image).
    const x0 = Math.max(r.x, l.x), y0 = Math.max(r.y, l.y), x1 = Math.min(r.x + r.w, l.x + l.w), y1 = Math.min(r.y + r.h, l.y + l.h);
    if (x1 - x0 < 10 || y1 - y0 < 10) { setRegen((s) => ({ ...s, error: 'The selected area does not cover the image.' })); return; }
    const sx = meta.width / l.w, sy = meta.height / l.h;
    let ax = (x0 - l.x) * sx;
    const aw = (x1 - x0) * sx;
    if (l.flipX) ax = meta.width - ax - aw;
    setRegen((s) => ({ ...s, busy: true, progress: ['Starting…'], error: '' }));
    try {
      const { jobId } = await api.regenerateRegion({ assetId: l.assetId, region: { x: ax, y: (y0 - l.y) * sy, w: aw, h: (y1 - y0) * sy }, prompt: regen.prompt, style: brief.style });
      const res = await waitForJob<{ asset: AssetMeta }>(jobId, (p) => setRegen((s) => ({ ...s, progress: p })));
      await api.collectJobAssets(jobId, [res.asset]);
      setAssets((a) => ({ ...a, [res.asset.id]: res.asset }));
      await loadImage(res.asset.id);
      updateLayer(l.id, { assetId: res.asset.id } as Partial<Layer>);
      setRegen({ open: false, prompt: regen.prompt, busy: false, progress: [], error: '' });
      setRegion(null);
      setTool('select');
      flash('Area regenerated. Ctrl+Z restores the previous image.');
    } catch (e) {
      setRegen((s) => ({ ...s, busy: false, error: (e as Error).message }));
    }
  }

  // ---------- keyboard ----------
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (mode !== 'edit' || isTyping()) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) h.redo(); else h.undo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); h.redo(); return; }
      if (mod && e.key === '0') { e.preventDefault(); editor.current?.fit(); return; }
      if (e.key === 'Escape') { setTool('select'); setRegion(null); setSelectedId(null); return; }
      if (!selected) return;
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(selected.id); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(selected.id); return; }
      const step = e.shiftKey ? 10 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (d && !selected.locked) { e.preventDefault(); updateLayer(selected.id, { x: selected.x + d[0], y: selected.y + d[1] }, `nudge:${selected.id}`); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  // Track which slide the user is working on (for adding new elements).
  useEffect(() => {
    if (!selected) return;
    const b = layerBounds(selected);
    const k = Math.floor((b.x + b.w / 2) / SLIDE_W) + 1;
    if (k >= 1 && k <= doc.slideCount) setActiveSlide(k);
  }, [selected, doc.slideCount]);

  if (mode === 'export') {
    return (
      <div className="h-full">
        <ExportView name={name} doc={doc} issues={allIssues} maxExportPixels={status?.limits.maxExportPixels ?? 100_000_000}
          onBack={() => setMode('edit')} onFix={applySuggestion} onReview={reviewIssue} exportScale={exportScale} setExportScale={setExportScale} />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      {/* Top bar */}
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-ink-700 bg-ink-900 px-3">
        <Button variant="ghost" onClick={onExit} title="Dashboard">← <span className="hidden md:inline">Dashboard</span></Button>
        <input value={name} onChange={(e) => setName(e.target.value)} className="w-56 rounded-md bg-transparent px-2 py-1 text-sm font-semibold hover:bg-ink-800 focus:bg-ink-800 focus:outline-none" />
        <span className={`text-[11px] ${saveState === 'error' ? 'text-rose-400' : 'text-slate-500'}`}>{saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Not saved — is the server running?' : 'Saved'}</span>
        <button onClick={() => setSaved(!saved)} title={saved ? 'In Saved Designs' : 'Add to Saved Designs'} className={`text-lg ${saved ? 'text-amber-300' : 'text-slate-600 hover:text-slate-300'}`}>★</button>
        <div className="mx-2 h-6 w-px bg-ink-700" />
        <Button size="sm" variant="ghost" onClick={h.undo} disabled={!h.canUndo} title="Undo (Ctrl+Z)">↶</Button>
        <Button size="sm" variant="ghost" onClick={h.redo} disabled={!h.canRedo} title="Redo (Ctrl+Y)">↷</Button>
        <div className="mx-2 h-6 w-px bg-ink-700" />
        <Button size="sm" variant={tool === 'select' ? 'secondary' : 'ghost'} onClick={() => { setTool('select'); setRegion(null); }} title="Select & move">↖ Select</Button>
        <Button size="sm" variant={tool === 'region' ? 'primary' : 'ghost'} onClick={startRegionTool} disabled={!status?.image.configured} title={status?.image.configured ? 'Select an area to regenerate with AI' : 'Add your OpenAI key in AI settings first'}>⬚ AI area</Button>
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" onClick={() => setSwipe(true)}>▶ Swipe preview</Button>
          <Button variant="primary" onClick={() => { setSelectedId(null); setMode('export'); }}>Export ⬇</Button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[330px_1fr_310px]">
        {/* Left */}
        <aside className="flex min-h-0 flex-col border-r border-ink-700 bg-ink-900">
          <Tabs value={leftTab} onChange={setLeftTab} tabs={[['create', '✨ AI Create'], ['add', '✚ Design']]} />
          <div className="min-h-0 flex-1 overflow-y-auto pb-12">
            {leftTab === 'create'
              ? <CreatePanel brief={brief} setBrief={setBrief} slideCount={doc.slideCount} setSlideCount={setSlideCount} status={status} busy={gen.busy} progress={gen.progress} error={gen.error} clearError={() => setGen((g) => ({ ...g, error: '' }))} onGenerate={generate} onSettings={onSettings} />
              : <AddPanel doc={doc} onAddText={addText} onAddShape={addShape} onAddImage={addImage} onBackground={(b: Background, k?: string) => h.change({ ...doc, background: b }, k)} onSlideCount={setSlideCount} onShift={shiftAll} onTemplate={applyTemplate} />}
          </div>
        </aside>

        {/* Centre */}
        <main className="relative flex min-h-0 min-w-0 flex-col">
          <div className="relative min-h-0 flex-1">
            <CanvasEditor ref={editor} doc={doc} selectedId={selectedId} onSelect={(id) => { setSelectedId(id); if (id) setRightTab('props'); }}
              onPreview={h.preview} onCommit={h.commitPreview} issues={allIssues} subjects={analysis?.subjects ?? []}
              showGuides={showGuides} showSafe={showSafe} showSubjects={showSubjects && !!analysis} tool={tool} region={region}
              onRegion={(r) => { setRegion(r); if (r) setRegen((s) => ({ ...s, open: true, error: '' })); }}
              onEditText={(id) => { setSelectedId(id); setRightTab('props'); setTimeout(() => textRef.current?.focus(), 30); }} onZoom={setZoom} />
            <div className="pointer-events-none absolute left-3 top-3 flex flex-col gap-2">
              <div className="pointer-events-auto flex items-center gap-1 rounded-lg border border-ink-600 bg-ink-850/90 p-1 backdrop-blur">
                <Button size="sm" variant="ghost" onClick={() => editor.current?.zoomBy(1 / 1.25)}>−</Button>
                <span className="w-12 text-center text-xs tabular-nums text-slate-300">{Math.round(zoom * 100)}%</span>
                <Button size="sm" variant="ghost" onClick={() => editor.current?.zoomBy(1.25)}>+</Button>
                <Button size="sm" variant="ghost" onClick={() => editor.current?.fit()} title="Fit (Ctrl+0)">Fit</Button>
              </div>
              <div className="pointer-events-auto space-y-1.5 rounded-lg border border-ink-600 bg-ink-850/90 p-2 backdrop-blur">
                <Toggle checked={showGuides} onChange={setShowGuides} label={<span className="text-xs">Slide boundaries</span>} />
                <Toggle checked={showSafe} onChange={setShowSafe} label={<span className="text-xs">Platform safe zones</span>} />
              </div>
            </div>
            <div className="pointer-events-none absolute bottom-2 right-3 text-[10px] text-slate-500">Scroll = pan · Ctrl+scroll = zoom · Space+drag = pan · Shift+drag = straight · Alt = no snapping</div>
            {toast && <div className="absolute left-1/2 top-4 -translate-x-1/2 rounded-lg bg-violet-600 px-4 py-2 text-sm text-white shadow-lg">{toast}</div>}
            {gen.busy && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-ink-950/70 backdrop-blur-sm">
                <Spinner className="h-8 w-8" />
                <p className="max-w-md text-center text-sm text-slate-200">{gen.progress[gen.progress.length - 1]}</p>
                <p className="text-xs text-slate-500">AI image generation can take 1–3 minutes.</p>
              </div>
            )}
          </div>
          <div className="h-[136px] shrink-0 border-t border-ink-700 bg-ink-900">
            <SlideStrip doc={doc} source={preview.canvas} version={preview.v} issues={allIssues} active={inspect} onInspect={(k) => { setInspect(k); setActiveSlide(k); }} />
          </div>
        </main>

        {/* Right */}
        <aside className="flex min-h-0 flex-col border-l border-ink-700 bg-ink-900">
          <Tabs value={rightTab} onChange={setRightTab} tabs={[['props', 'Properties'], ['review', `Review${allIssues.length ? ` (${allIssues.length})` : ''}`]]} />
          <div className="min-h-0 flex-1 overflow-y-auto">
            {rightTab === 'props'
              ? <Inspector layers={doc.layers} selected={selected} onSelect={setSelectedId} update={updateLayer} onDelete={remove} onDuplicate={duplicate} onReorder={reorder}
                  onReplaceImage={replaceImage} onFit={fitLayer} onRegenerateArea={startRegionTool} canRegenerate={!!status?.image.configured} textRef={textRef} assets={assets} />
              : <AnalysisPanel local={local} analysis={analysis} textConfigured={!!status?.text.configured} busy={ana.busy} progress={ana.progress} error={ana.error}
                  clearError={() => setAna((a) => ({ ...a, error: '' }))} onRun={runAnalysis} onSettings={onSettings} onApply={applySuggestion} onReject={rejectSuggestion}
                  onFocusSlide={(k) => editor.current?.focusSlide(k)} showSubjects={showSubjects} setShowSubjects={setShowSubjects}
                  ignoredCount={ignored.length} onResetIgnored={() => setIgnored([])} />}
          </div>
        </aside>
      </div>

      {inspect !== null && inspect <= doc.slideCount && (
        <SlideInspector doc={doc} k={inspect} issues={allIssues} onClose={() => setInspect(null)}
          onFocus={() => { editor.current?.focusSlide(inspect); setInspect(null); }}
          onRegenerate={() => regenerateSlide(inspect)} canRegenerate={canRegenerate} onApply={applySuggestion} onIgnore={rejectSuggestion} />
      )}
      {swipe && <SwipePreview doc={doc} onClose={() => setSwipe(false)} />}
      {regen.open && (
        <Modal title="Regenerate an area with AI" onClose={() => { if (!regen.busy) { setRegen((s) => ({ ...s, open: false })); setRegion(null); setTool('select'); } }}
          footer={<>
            <Button variant="ghost" disabled={regen.busy} onClick={() => { setRegen((s) => ({ ...s, open: false })); setRegion(null); setTool('select'); }}>Cancel</Button>
            <Button variant="primary" disabled={regen.busy || !regen.prompt.trim() || !regenLayer || !status?.image.configured} onClick={runRegen}>{regen.busy ? <><Spinner /> Repainting…</> : '✨ Regenerate'}</Button>
          </>}>
          <div className="space-y-3">
            <p className="text-sm text-slate-400">{region ? `Area: ${Math.round(region.w)} × ${Math.round(region.h)} px on slide ${Math.floor(region.x / SLIDE_W) + 1}${region.x + region.w > Math.ceil((region.x + 1) / SLIDE_W) * SLIDE_W ? '+' : ''}.` : 'No area selected.'} Only this area of <b className="text-slate-200">{regenLayer?.name ?? 'the image'}</b> is repainted; its edges blend into the surrounding image.</p>
            <Field label="What should appear there?">
              <textarea className={`${inputCls} min-h-24`} autoFocus value={regen.prompt} onChange={(e) => setRegen((s) => ({ ...s, prompt: e.target.value }))} placeholder="e.g. the same road continuing, with a lighthouse on the cliff" />
            </Field>
            {regen.busy && <p className="text-xs text-violet-300">▸ {regen.progress[regen.progress.length - 1]}</p>}
            {regen.error && <ErrorBox message={regen.error} />}
          </div>
        </Modal>
      )}
    </div>
  );
}

function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: [T, string][] }) {
  return (
    <div className="flex shrink-0 gap-1 border-b border-ink-700 p-1.5">
      {tabs.map(([id, label]) => (
        <button key={id} onClick={() => onChange(id)} className={`flex-1 rounded-md px-2 py-1.5 text-sm font-medium transition ${value === id ? 'bg-ink-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}>{label}</button>
      ))}
    </div>
  );
}
