// Export workspace: final preview, settings, pre-export checks, slicing + QC, downloads.
import { useEffect, useMemo, useState } from 'react';
import { slideFileName, type CarouselDoc, type Suggestion } from '../../../shared/types';
import type { ExportResult } from '../lib/api';
import { RESOLUTIONS, exportCarousel, fmtBytes } from '../lib/exporter';
import { ensureImages, renderToCanvas } from '../lib/render';
import { ensureFonts } from '../lib/fonts';
import { Badge, Button, ErrorBox, Field, Spinner, Toggle, inputCls } from './ui';
import { SwipePreview } from './Previews';

interface Props {
  name: string;
  doc: CarouselDoc;
  issues: Suggestion[];
  maxExportPixels: number;
  onBack: () => void;
  onFix: (s: Suggestion) => void;
  onReview: (s: Suggestion) => void;
  exportScale: number;
  setExportScale: (s: number) => void;
}

export function ExportView({ name, doc, issues, maxExportPixels, onBack, onFix, onReview, setExportScale }: Props) {
  const [format, setFormat] = useState<'png' | 'jpg'>('png');
  const [quality, setQuality] = useState(95);
  const [resId, setResId] = useState<string>('1080');
  const [pano, setPano] = useState(true);
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<ExportResult | null>(null);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [preview, setPreview] = useState(false);
  const res = RESOLUTIONS.find((r) => r.id === resId)!;
  const open = issues.filter((s) => s.status === 'open' && s.severity !== 'low');
  const high = open.filter((s) => s.severity === 'high');
  const ext = format === 'jpg' ? 'jpg' : 'png';

  useEffect(() => { setExportScale(res.w / 1080); }, [res.w, setExportScale]);
  useEffect(() => {
    let alive = true;
    (async () => {
      await Promise.all([ensureFonts(doc), ensureImages(doc)]);
      const c = renderToCanvas(doc, 180 / 1080);
      const out: string[] = [];
      for (let i = 0; i < doc.slideCount; i++) {
        const s = document.createElement('canvas');
        s.width = 180; s.height = 320;
        s.getContext('2d')!.drawImage(c, i * 180, 0, 180, 320, 0, 0, 180, 320);
        out.push(s.toDataURL('image/jpeg', 0.85));
      }
      if (alive) setThumbs(out);
    })();
    return () => { alive = false; };
  }, [doc]);
  useEffect(() => { setResult(null); }, [doc, format, quality, resId, pano]);

  const names = useMemo(() => Array.from({ length: doc.slideCount }, (_, i) => slideFileName(name, i, ext)), [doc.slideCount, name, ext]);

  async function run() {
    if (high.length && !confirm(`${high.length} high-priority problem${high.length > 1 ? 's' : ''} (e.g. "${high[0].title}"). Export anyway?`)) return;
    setError(''); setResult(null);
    try {
      const r = await exportCarousel(doc, { projectName: name, slideW: res.w, slideH: res.h, format, jpgQuality: quality, includePanorama: pano }, setStep);
      setResult(r);
      if (!r.ok) setError('Quality control failed — nothing was exported. See the checks below.');
    } catch (e) {
      setError((e as Error).message);
    } finally { setStep(''); }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b border-ink-700 px-5 py-3">
        <Button variant="ghost" onClick={onBack}>← Back to editor</Button>
        <h2 className="text-lg font-semibold">Export “{name}”</h2>
        <span className="text-sm text-slate-400">{doc.slideCount} slides · {doc.slideCount * res.w} × {res.h} canvas</span>
        <div className="ml-auto"><Button onClick={() => setPreview(true)}>▶ Final swipe preview</Button></div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-0 overflow-hidden lg:grid-cols-[1fr_380px]">
        <div className="min-h-0 overflow-y-auto p-6">
          <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Slides in upload order</h3>
          <div className="flex flex-wrap gap-4">
            {Array.from({ length: doc.slideCount }, (_, i) => (
              <div key={i} className="w-[150px]">
                {thumbs[i] ? <img src={thumbs[i]} alt={`Slide ${i + 1}`} className="h-[267px] w-[150px] rounded-lg object-cover shadow-lg" /> : <div className="h-[267px] w-[150px] animate-pulse rounded-lg bg-ink-800" />}
                <p className="mt-1.5 truncate text-[11px] text-slate-400" title={names[i]}>{names[i]}</p>
                {result?.ok && result.slides?.[i] && (
                  <a href={`${result.slides[i].url}?dl=1`} download={result.slides[i].name} className="mt-1 inline-block rounded-md bg-ink-700 px-2 py-1 text-[11px] text-slate-200 hover:bg-violet-500/40">⬇ Download · {fmtBytes(result.slides[i].bytes)}</a>
                )}
              </div>
            ))}
          </div>

          {result && (
            <div className="mt-8 max-w-3xl">
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Quality control</h3>
              <ul className="space-y-1.5">
                {result.qc.checks.map((c) => (
                  <li key={c.id} className="flex gap-2 text-sm">
                    <span className={c.ok ? 'text-emerald-400' : 'text-rose-400'}>{c.ok ? '✓' : '✕'}</span>
                    <span><b className="font-medium text-slate-200">{c.label}.</b> <span className="text-slate-400">{c.detail}</span></span>
                  </li>
                ))}
                <li className="flex gap-2 text-sm">
                  <span className={open.length ? 'text-amber-400' : 'text-emerald-400'}>{open.length ? '!' : '✓'}</span>
                  <span><b className="font-medium text-slate-200">Text and important subjects not unintentionally cropped.</b> <span className="text-slate-400">{open.length ? `${open.length} open warning${open.length > 1 ? 's' : ''} (see the right panel).` : 'No open composition warnings.'}</span></span>
                </li>
              </ul>
            </div>
          )}
        </div>

        <aside className="min-h-0 space-y-5 overflow-y-auto border-l border-ink-700 bg-ink-900 p-5">
          <section className="space-y-3">
            <Field label="Format">
              <div className="flex gap-2">
                <Button variant={format === 'png' ? 'primary' : 'secondary'} onClick={() => setFormat('png')}>PNG (lossless)</Button>
                <Button variant={format === 'jpg' ? 'primary' : 'secondary'} onClick={() => setFormat('jpg')}>JPG (smaller)</Button>
              </div>
            </Field>
            {format === 'jpg' && (
              <Field label={`JPG quality: ${quality}`}><input type="range" min={70} max={100} value={quality} onChange={(e) => setQuality(Number(e.target.value))} className="w-full" /></Field>
            )}
            <Field label="Resolution per slide">
              <select className={inputCls} value={resId} onChange={(e) => setResId(e.target.value)}>
                {RESOLUTIONS.map((r) => {
                  const tooBig = doc.slideCount * r.w * r.h > maxExportPixels;
                  return <option key={r.id} value={r.id} disabled={tooBig}>{r.label}{tooBig ? ' — too many slides' : ''}</option>;
                })}
              </select>
            </Field>
            <Toggle checked={pano} onChange={setPano} label="Include the full panorama in the ZIP" />
          </section>

          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Before you export</h3>
            {open.length === 0 ? <p className="text-sm text-emerald-300">✓ No composition problems found.</p> : open.map((s) => (
              <div key={s.id} className="rounded-lg border border-ink-600 bg-ink-800 p-2.5">
                <div className="flex items-start gap-2"><Badge tone={s.severity === 'high' ? 'rose' : 'amber'}>{s.severity}</Badge><span className="text-xs font-medium">{s.title}</span></div>
                <div className="mt-1.5 flex gap-1.5">
                  {s.action.type !== 'none' && <Button size="sm" variant="primary" onClick={() => onFix(s)}>Fix</Button>}
                  <Button size="sm" variant="ghost" onClick={() => onReview(s)}>Show me</Button>
                </div>
              </div>
            ))}
          </section>

          {error && <ErrorBox message={error} onClose={() => setError('')} />}
          <Button variant="primary" size="lg" className="w-full" disabled={!!step} onClick={run}>{step ? <><Spinner /> {step}</> : `⬇ Export ${doc.slideCount} slides`}</Button>

          {result?.ok && (
            <section className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
              <p className="text-sm font-semibold text-emerald-300">✓ Export ready — all checks passed</p>
              <a href={`${result.zip!.url}?dl=1`} download={result.zip!.name} className="block rounded-lg bg-gradient-to-r from-violet-500 to-indigo-500 px-4 py-2.5 text-center text-sm font-semibold text-white hover:from-violet-400 hover:to-indigo-400">⬇ Download all (ZIP)</a>
              <a href={`${result.panorama!.url}?dl=1`} download={result.panorama!.name} className="block rounded-lg bg-ink-700 px-4 py-2 text-center text-sm text-slate-200 hover:bg-ink-600">⬇ Full panorama · {fmtBytes(result.panorama!.bytes)}</a>
              <p className="text-[11px] text-slate-400">Individual slides: use the download button under each slide. Upload them in this order: 01 → {String(doc.slideCount).padStart(2, '0')}.</p>
            </section>
          )}
        </aside>
      </div>
      {preview && <SwipePreview doc={doc} title="Final preview" onClose={() => setPreview(false)} />}
    </div>
  );
}
