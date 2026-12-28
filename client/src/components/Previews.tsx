// Slide strip, slide inspector and the swipe (Instagram/TikTok-style) preview.
import { useEffect, useRef, useState } from 'react';
import { SLIDE_H, SLIDE_W, type CarouselDoc, type Suggestion } from '../../../shared/types';
import { renderDoc, renderToCanvas, ensureImages } from '../lib/render';
import { ensureFonts } from '../lib/fonts';
import { Badge, Button, Modal } from './ui';

/** Draws slide k (1-based) of a pre-rendered low-res panorama into a small canvas. */
function SlideThumb({ source, version, k, n, width }: { source: HTMLCanvasElement | null; version: number; k: number; n: number; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const height = Math.round((width * SLIDE_H) / SLIDE_W);
  useEffect(() => {
    const c = ref.current;
    if (!c || !source) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr); c.height = Math.round(height * dpr);
    const ctx = c.getContext('2d')!;
    const sw = source.width / n;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, (k - 1) * sw, 0, sw, source.height, 0, 0, c.width, c.height);
  }, [source, version, k, n, width, height]);
  return <canvas ref={ref} style={{ width, height }} className="block rounded-md bg-ink-800" />;
}

export function SlideStrip({ doc, source, version, issues, onInspect, active }: { doc: CarouselDoc; source: HTMLCanvasElement | null; version: number; issues: Suggestion[]; onInspect: (k: number) => void; active: number | null }) {
  const n = doc.slideCount;
  return (
    <div className="flex h-full items-center gap-3 overflow-x-auto px-4">
      {Array.from({ length: n }, (_, i) => {
        const k = i + 1;
        const mine = issues.filter((s) => s.status === 'open' && s.slides.includes(k) && s.severity !== 'low');
        const high = mine.some((s) => s.severity === 'high');
        return (
          <button key={k} onClick={() => onInspect(k)} title={`Inspect slide ${k}`}
            className={`group relative shrink-0 rounded-lg p-1 transition ${active === k ? 'bg-violet-500/30 ring-1 ring-violet-400' : 'hover:bg-ink-700'}`}>
            <SlideThumb source={source} version={version} k={k} n={n} width={56} />
            <span className="mt-1 block text-center text-[10px] font-semibold text-slate-400">{String(k).padStart(2, '0')}</span>
            {mine.length > 0 && <span className={`absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold text-white ${high ? 'bg-rose-500' : 'bg-amber-500'}`}>{mine.length}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Large view of one slide with a peek at its neighbours, and its issues. */
export function SlideInspector({ doc, k, issues, onClose, onFocus, onRegenerate, canRegenerate, onApply, onIgnore }: {
  doc: CarouselDoc; k: number; issues: Suggestion[]; onClose: () => void; onFocus: () => void; onRegenerate: () => void; canRegenerate: boolean;
  onApply: (s: Suggestion) => void; onIgnore: (s: Suggestion) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const peek = 180;
  const scale = 0.4;
  useEffect(() => {
    let alive = true;
    (async () => {
      await Promise.all([ensureFonts(doc), ensureImages(doc)]);
      const c = ref.current;
      if (!c || !alive) return;
      const x0 = (k - 1) * SLIDE_W - peek;
      c.width = Math.round((SLIDE_W + 2 * peek) * scale);
      c.height = Math.round(SLIDE_H * scale);
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#0c0e14'; ctx.fillRect(0, 0, c.width, c.height);
      renderDoc(ctx, doc, { scale, offsetX: x0 });
      // Dim the neighbours so the exported area stands out.
      ctx.fillStyle = 'rgba(7,8,12,0.62)';
      ctx.fillRect(0, 0, peek * scale, c.height);
      ctx.fillRect(c.width - peek * scale, 0, peek * scale, c.height);
      ctx.strokeStyle = '#a78bfa'; ctx.lineWidth = 2;
      ctx.strokeRect(peek * scale, 1, SLIDE_W * scale, c.height - 2);
    })();
    return () => { alive = false; };
  }, [doc, k]);
  const mine = issues.filter((s) => s.status === 'open' && s.slides.includes(k));
  return (
    <Modal title={`Slide ${k} of ${doc.slideCount}`} onClose={onClose} wide>
      <div className="flex flex-col gap-5 md:flex-row">
        <div className="shrink-0">
          <canvas ref={ref} className="block rounded-lg" style={{ width: (SLIDE_W + 2 * peek) * scale, height: SLIDE_H * scale }} />
          <p className="mt-2 text-center text-xs text-slate-500">Bright area = exported 1080 × 1920 slide · dimmed = neighbouring slides</p>
        </div>
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={onFocus}>Edit this slide on the canvas</Button>
            <Button onClick={onRegenerate} disabled={!canRegenerate} title={canRegenerate ? '' : 'Needs an image layer and an image provider'}>✨ Regenerate this slide's image</Button>
          </div>
          <h3 className="pt-2 text-sm font-semibold text-slate-300">Checks for this slide</h3>
          {mine.length === 0 && <p className="text-sm text-emerald-300">✓ No cropping or layout problems found.</p>}
          {mine.map((s) => (
            <div key={s.id} className="rounded-lg border border-ink-600 bg-ink-800 p-3">
              <div className="flex items-center gap-2">
                <Badge tone={s.severity === 'high' ? 'rose' : s.severity === 'medium' ? 'amber' : 'slate'}>{s.severity}</Badge>
                <span className="text-sm font-medium">{s.title}</span>
              </div>
              <p className="mt-1 text-xs text-slate-400">{s.detail}</p>
              <div className="mt-2 flex gap-2">
                {s.action.type !== 'none' && <Button size="sm" variant="primary" onClick={() => onApply(s)}>Fix it</Button>}
                <Button size="sm" variant="ghost" onClick={() => onIgnore(s)}>Ignore</Button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

/** Phone-sized swipe preview: drag, arrow keys, or autoplay through the carousel. */
export function SwipePreview({ doc, onClose, title = 'Swipe preview' }: { doc: CarouselDoc; onClose: () => void; title?: string }) {
  const PW = 330, PH = Math.round((PW * SLIDE_H) / SLIDE_W);
  const [url, setUrl] = useState('');
  const [idx, setIdx] = useState(0);
  const [dragX, setDragX] = useState<number | null>(null);
  const [chrome, setChrome] = useState(true);
  const [glide, setGlide] = useState(false);
  const start = useRef(0);
  const n = doc.slideCount;

  useEffect(() => {
    let alive = true;
    (async () => {
      await Promise.all([ensureFonts(doc), ensureImages(doc)]);
      const c = renderToCanvas(doc, (PW * 2) / SLIDE_W);
      if (alive) setUrl(c.toDataURL('image/jpeg', 0.9));
    })();
    return () => { alive = false; };
  }, [doc, PW]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setIdx((i) => Math.min(n - 1, i + 1));
      if (e.key === 'ArrowLeft') setIdx((i) => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [n]);

  const offset = glide ? 0 : -idx * PW + (dragX ?? 0);
  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="flex flex-col items-center gap-4">
        <div className="relative overflow-hidden rounded-[34px] border-[10px] border-black bg-black shadow-2xl" style={{ width: PW + 20, height: PH + 20 }}>
          <div className="relative overflow-hidden rounded-[24px]" style={{ width: PW, height: PH }}
            onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); start.current = e.clientX; setDragX(0); setGlide(false); }}
            onPointerMove={(e) => { if (dragX !== null) setDragX(e.clientX - start.current); }}
            onPointerUp={() => {
              if (dragX !== null) {
                if (dragX < -PW * 0.18) setIdx((i) => Math.min(n - 1, i + 1));
                else if (dragX > PW * 0.18) setIdx((i) => Math.max(0, i - 1));
              }
              setDragX(null);
            }}>
            {url ? (
              <img src={url} draggable={false} alt="carousel" className="absolute left-0 top-0 max-w-none select-none"
                style={{
                  width: PW * n, height: PH,
                  transform: glide ? undefined : `translateX(${offset}px)`,
                  transition: dragX === null && !glide ? 'transform 380ms cubic-bezier(.2,.8,.2,1)' : 'none',
                  animation: glide ? `glide ${n * 2.2}s linear infinite alternate` : undefined,
                }} />
            ) : <div className="flex h-full items-center justify-center text-sm text-slate-400">Rendering…</div>}
            {chrome && (
              <>
                <div className="pointer-events-none absolute left-0 right-0 top-0 flex items-center gap-2 bg-gradient-to-b from-black/50 to-transparent px-3 pb-6 pt-3 text-xs font-semibold text-white">
                  <span className="h-6 w-6 rounded-full bg-gradient-to-tr from-amber-400 to-fuchsia-500" /> yourbrand
                  <span className="ml-auto rounded-full bg-black/50 px-2 py-0.5 text-[10px]">{idx + 1}/{n}</span>
                </div>
                <div className="pointer-events-none absolute bottom-3 left-0 right-0 flex justify-center gap-1">
                  {Array.from({ length: n }, (_, i) => <span key={i} className={`h-1.5 w-1.5 rounded-full ${i === idx ? 'bg-sky-400' : 'bg-white/50'}`} />)}
                </div>
              </>
            )}
          </div>
        </div>
        <style>{`@keyframes glide { from { transform: translateX(0) } to { transform: translateX(-${PW * (n - 1)}px) } }`}</style>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button onClick={() => { setGlide(false); setIdx((i) => Math.max(0, i - 1)); }} disabled={idx === 0 && !glide}>← Previous</Button>
          <Button onClick={() => { setGlide(false); setIdx((i) => Math.min(n - 1, i + 1)); }} disabled={idx === n - 1 && !glide}>Next →</Button>
          <Button variant={glide ? 'primary' : 'secondary'} onClick={() => setGlide((g) => !g)}>{glide ? 'Stop' : '▶ Continuous glide'}</Button>
          <Button variant="ghost" onClick={() => setChrome((c) => !c)}>{chrome ? 'Hide app UI' : 'Show app UI'}</Button>
        </div>
        <p className="text-xs text-slate-500">Drag the phone screen sideways to swipe. Mid-swipe you see both slides at once — exactly where seams show.</p>
      </div>
    </Modal>
  );
}
