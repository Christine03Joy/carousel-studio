// Full panoramic canvas editor: zoom, pan, select, move, resize, snapping,
// slide boundary guides, crop-problem highlights, subject overlays, region selection.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { SLIDE_H, SLIDE_W, type CarouselDoc, type Layer, type Subject, type Suggestion } from '../../../shared/types';
import { layerBounds, onImageLoaded, renderDoc } from '../lib/render';
import { SAFE_MARGIN } from '../lib/checks';

export interface EditorHandle {
  fit: () => void;
  focusSlide: (k: number) => void;
  zoomBy: (f: number) => void;
}

interface Props {
  doc: CarouselDoc;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onPreview: (doc: CarouselDoc) => void;
  onCommit: () => void;
  issues: Suggestion[];
  subjects: Subject[];
  showGuides: boolean;
  showSafe: boolean;
  showSubjects: boolean;
  tool: 'select' | 'region';
  region: { x: number; y: number; w: number; h: number } | null;
  onRegion: (r: { x: number; y: number; w: number; h: number } | null) => void;
  onEditText: (id: string) => void;
  onZoom: (z: number) => void;
}

type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'e' | 'w';
type Drag =
  | { mode: 'pan'; sx: number; sy: number; px: number; py: number }
  | { mode: 'move'; id: string; sx: number; sy: number; base: Layer; moved: boolean }
  | { mode: 'resize'; id: string; handle: Handle; sx: number; sy: number; base: Layer; bb: { x: number; y: number; w: number; h: number }; moved: boolean }
  | { mode: 'region'; x0: number; y0: number; x1: number; y1: number };

const SUBJECT_COLORS: Record<string, string> = { face: '#f472b6', person: '#fb923c', vehicle: '#38bdf8', product: '#a3e635', text: '#facc15', logo: '#c084fc', object: '#94a3b8' };

export const CanvasEditor = forwardRef<EditorHandle, Props>(function CanvasEditor(props, ref) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef({ zoom: 0.2, px: 40, py: 40, fitted: false });
  const drag = useRef<Drag | null>(null);
  const hover = useRef<string | null>(null);
  const snapLines = useRef<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const space = useRef(false);
  const raf = useRef(0);
  const p = useRef(props);
  p.current = props;

  const draw = useCallback(() => {
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => paint());
  }, []);

  function paint() {
    const c = canvasRef.current, wrap = wrapRef.current;
    if (!c || !wrap) return;
    const dpr = window.devicePixelRatio || 1;
    const cw = wrap.clientWidth, ch = wrap.clientHeight;
    if (c.width !== Math.round(cw * dpr) || c.height !== Math.round(ch * dpr)) {
      c.width = Math.round(cw * dpr); c.height = Math.round(ch * dpr);
      c.style.width = `${cw}px`; c.style.height = `${ch}px`;
    }
    const ctx = c.getContext('2d')!;
    const { doc, selectedId, issues, subjects, showGuides, showSafe, showSubjects, region } = p.current;
    const { zoom, px, py } = view.current;
    const W = doc.slideCount * SLIDE_W;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#07080c';
    ctx.fillRect(0, 0, cw, ch);
    // drop shadow
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.shadowColor = 'rgba(0,0,0,0.6)'; ctx.shadowBlur = 30;
    ctx.fillRect(px, py, W * zoom, SLIDE_H * zoom);
    ctx.shadowBlur = 0;

    renderDoc(ctx, doc, { scale: zoom * dpr, tx: px * dpr, ty: py * dpr });

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const X = (x: number) => px + x * zoom;
    const Y = (y: number) => py + y * zoom;

    // Problem boundaries
    const badBoundaries = new Set<number>();
    for (const s of issues) if (s.status === 'open' && s.category === 'cropping' && s.severity !== 'low' && s.slides.length === 2) badBoundaries.add(Math.min(...s.slides));

    // Safe zones
    if (showSafe) {
      for (let k = 0; k < doc.slideCount; k++) {
        const x0 = X(k * SLIDE_W), w = SLIDE_W * zoom;
        ctx.fillStyle = 'rgba(56,189,248,0.13)';
        ctx.fillRect(x0, Y(SLIDE_H * 0.8), w, SLIDE_H * 0.2 * zoom); // caption / username area
        ctx.fillRect(X(k * SLIDE_W + SLIDE_W * 0.86), Y(SLIDE_H * 0.42), SLIDE_W * 0.14 * zoom, SLIDE_H * 0.38 * zoom); // action buttons
        ctx.setLineDash([3, 4]);
        ctx.strokeStyle = 'rgba(253,224,71,0.75)';
        ctx.lineWidth = 1;
        const crop = (SLIDE_H - SLIDE_W * 1.25) / 2; // Instagram feed 4:5 centre crop
        ctx.strokeRect(x0 + 0.5, Y(crop), w - 1, SLIDE_W * 1.25 * zoom);
        ctx.setLineDash([]);
        if (zoom > 0.12) {
          ctx.fillStyle = 'rgba(253,224,71,0.9)'; ctx.font = '10px Inter';
          ctx.fillText('IG feed 4:5', x0 + 6, Y(crop) + 13);
          ctx.fillStyle = 'rgba(125,211,252,0.9)';
          ctx.fillText('App UI overlay zone', x0 + 6, Y(SLIDE_H * 0.8) + 13);
        }
      }
    }

    // Boundaries + labels
    if (showGuides) {
      for (let k = 1; k < doc.slideCount; k++) {
        const x = Math.round(X(k * SLIDE_W)) + 0.5;
        const bad = badBoundaries.has(k);
        ctx.strokeStyle = bad ? 'rgba(244,63,94,0.95)' : 'rgba(167,139,250,0.85)';
        ctx.lineWidth = bad ? 2 : 1;
        ctx.setLineDash(bad ? [] : [6, 5]);
        ctx.beginPath(); ctx.moveTo(x, Y(0) - 10); ctx.lineTo(x, Y(SLIDE_H) + 10); ctx.stroke();
        ctx.setLineDash([]);
        if (bad) { ctx.fillStyle = 'rgba(244,63,94,0.12)'; ctx.fillRect(x - 8, Y(0), 16, SLIDE_H * zoom); }
      }
      ctx.font = '600 11px Inter';
      for (let k = 0; k < doc.slideCount; k++) {
        ctx.fillStyle = 'rgba(203,213,225,0.85)';
        ctx.fillText(`Slide ${k + 1}`, X(k * SLIDE_W) + 4, Y(0) - 8);
      }
    }
    ctx.strokeStyle = 'rgba(148,163,184,0.5)'; ctx.lineWidth = 1;
    ctx.strokeRect(X(0) - 0.5, Y(0) - 0.5, W * zoom + 1, SLIDE_H * zoom + 1);

    // Subjects
    if (showSubjects) {
      ctx.font = '600 10px Inter';
      for (const s of subjects) {
        const col = SUBJECT_COLORS[s.kind] ?? '#fff';
        ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
        ctx.strokeRect(X(s.box.x), Y(s.box.y), s.box.w * zoom, s.box.h * zoom);
        ctx.setLineDash([]);
        const label = `${s.kind}: ${s.label}`;
        const tw = ctx.measureText(label).width + 8;
        ctx.fillStyle = col; ctx.fillRect(X(s.box.x), Y(s.box.y) - 15, tw, 15);
        ctx.fillStyle = '#0b0b0b'; ctx.fillText(label, X(s.box.x) + 4, Y(s.box.y) - 4);
      }
    }

    // Layers with open issues
    const issueIds = new Set(issues.filter((s) => s.status === 'open' && s.severity !== 'low').map((s) => s.action.layerId).filter(Boolean));
    for (const l of doc.layers) {
      if (l.hidden || !issueIds.has(l.id) || l.id === selectedId) continue;
      const b = layerBounds(l);
      ctx.strokeStyle = 'rgba(244,63,94,0.9)'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 3]);
      ctx.strokeRect(X(b.x), Y(b.y), b.w * zoom, b.h * zoom);
      ctx.setLineDash([]);
    }

    // Hover
    const hv = hover.current && hover.current !== selectedId ? doc.layers.find((l) => l.id === hover.current) : null;
    if (hv && !drag.current) outline(ctx, hv, 'rgba(167,139,250,0.6)', X, Y, zoom);

    // Selection
    const sel = doc.layers.find((l) => l.id === selectedId);
    if (sel && !sel.hidden) {
      outline(ctx, sel, '#a78bfa', X, Y, zoom);
      if (!sel.rotation && !sel.locked) {
        for (const [, hx, hy] of handlePoints(sel)) {
          ctx.fillStyle = '#fff'; ctx.strokeStyle = '#7c3aed'; ctx.lineWidth = 1.5;
          ctx.fillRect(X(hx) - 4.5, Y(hy) - 4.5, 9, 9); ctx.strokeRect(X(hx) - 4.5, Y(hy) - 4.5, 9, 9);
        }
      }
    }

    // Snap guides
    ctx.strokeStyle = '#f472b6'; ctx.lineWidth = 1;
    for (const sx of snapLines.current.x) { ctx.beginPath(); ctx.moveTo(X(sx) + 0.5, Y(0)); ctx.lineTo(X(sx) + 0.5, Y(SLIDE_H)); ctx.stroke(); }
    for (const sy of snapLines.current.y) { ctx.beginPath(); ctx.moveTo(X(0), Y(sy) + 0.5); ctx.lineTo(X(W), Y(sy) + 0.5); ctx.stroke(); }

    // Region selection
    const d = drag.current;
    const r = d?.mode === 'region' ? normRect(d) : region;
    if (r) {
      ctx.fillStyle = 'rgba(139,92,246,0.18)';
      ctx.fillRect(X(r.x), Y(r.y), r.w * zoom, r.h * zoom);
      ctx.strokeStyle = '#c4b5fd'; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5;
      ctx.strokeRect(X(r.x), Y(r.y), r.w * zoom, r.h * zoom);
      ctx.setLineDash([]);
    }
  }

  // ---------- geometry helpers ----------
  const toCanvas = (e: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const { zoom, px, py } = view.current;
    return { x: (e.clientX - rect.left - px) / zoom, y: (e.clientY - rect.top - py) / zoom, sx: e.clientX - rect.left, sy: e.clientY - rect.top };
  };

  function hitLayer(x: number, y: number): Layer | null {
    const layers = p.current.doc.layers;
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      if (l.hidden || l.locked) continue;
      const b = layerBounds(l);
      let lx = x, ly = y;
      if (l.rotation) {
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2, a = (-l.rotation * Math.PI) / 180;
        lx = cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a);
        ly = cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a);
      }
      const pad = l.type === 'shape' && (l.shape === 'line' || l.shape === 'wave') ? 12 / view.current.zoom : 0;
      if (lx >= b.x - pad && lx <= b.x + b.w + pad && ly >= b.y - pad && ly <= b.y + b.h + pad) return l;
    }
    return null;
  }

  function hitHandle(sx: number, sy: number): Handle | null {
    const { doc, selectedId } = p.current;
    const sel = doc.layers.find((l) => l.id === selectedId);
    if (!sel || sel.rotation || sel.locked || sel.hidden) return null;
    const { zoom, px, py } = view.current;
    for (const [h, hx, hy] of handlePoints(sel)) if (Math.abs(px + hx * zoom - sx) <= 7 && Math.abs(py + hy * zoom - sy) <= 7) return h;
    return null;
  }

  const setZoom = (z: number, sx: number, sy: number) => {
    const v = view.current;
    const nz = Math.min(4, Math.max(0.02, z));
    v.px = sx - ((sx - v.px) * nz) / v.zoom;
    v.py = sy - ((sy - v.py) * nz) / v.zoom;
    v.zoom = nz;
    p.current.onZoom(nz);
    draw();
  };

  function fitView() {
    const wrap = wrapRef.current; if (!wrap || !wrap.clientWidth) return;
    const W = p.current.doc.slideCount * SLIDE_W;
    const z = Math.min((wrap.clientWidth - 60) / W, (wrap.clientHeight - 70) / SLIDE_H);
    view.current = { zoom: z, px: (wrap.clientWidth - W * z) / 2, py: (wrap.clientHeight - SLIDE_H * z) / 2 + 8, fitted: true };
    p.current.onZoom(z); draw();
  }

  useImperativeHandle(ref, () => ({
    fit: fitView,
    focusSlide(k: number) {
      const wrap = wrapRef.current; if (!wrap) return;
      const z = Math.min((wrap.clientWidth - 60) / SLIDE_W, (wrap.clientHeight - 70) / SLIDE_H);
      view.current = { zoom: z, px: wrap.clientWidth / 2 - ((k - 0.5) * SLIDE_W) * z, py: (wrap.clientHeight - SLIDE_H * z) / 2 + 8, fitted: true };
      p.current.onZoom(z); draw();
    },
    zoomBy(f: number) {
      const wrap = wrapRef.current; if (!wrap) return;
      setZoom(view.current.zoom * f, wrap.clientWidth / 2, wrap.clientHeight / 2);
    },
  }));

  // ---------- pointer handling ----------
  function onPointerDown(e: React.PointerEvent) {
    const c = canvasRef.current!;
    c.setPointerCapture(e.pointerId);
    const pt = toCanvas(e);
    const v = view.current;
    if (e.button === 1 || e.button === 2 || space.current) {
      drag.current = { mode: 'pan', sx: pt.sx, sy: pt.sy, px: v.px, py: v.py };
      return;
    }
    if (p.current.tool === 'region') {
      const x = clamp(pt.x, 0, p.current.doc.slideCount * SLIDE_W), y = clamp(pt.y, 0, SLIDE_H);
      drag.current = { mode: 'region', x0: x, y0: y, x1: x, y1: y };
      return;
    }
    const h = hitHandle(pt.sx, pt.sy);
    const sel = p.current.doc.layers.find((l) => l.id === p.current.selectedId);
    if (h && sel) {
      drag.current = { mode: 'resize', id: sel.id, handle: h, sx: pt.x, sy: pt.y, base: sel, bb: layerBounds(sel), moved: false };
      return;
    }
    const hit = hitLayer(pt.x, pt.y);
    if (hit) {
      p.current.onSelect(hit.id);
      drag.current = { mode: 'move', id: hit.id, sx: pt.x, sy: pt.y, base: hit, moved: false };
    } else {
      p.current.onSelect(null);
      drag.current = { mode: 'pan', sx: pt.sx, sy: pt.sy, px: v.px, py: v.py };
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    const pt = toCanvas(e);
    const d = drag.current;
    const c = canvasRef.current!;
    if (!d) {
      const hh = p.current.tool === 'select' ? hitHandle(pt.sx, pt.sy) : null;
      const hit = p.current.tool === 'select' ? hitLayer(pt.x, pt.y) : null;
      c.style.cursor = p.current.tool === 'region' ? 'crosshair' : space.current ? 'grab' : hh ? (hh === 'e' || hh === 'w' ? 'ew-resize' : hh === 'nw' || hh === 'se' ? 'nwse-resize' : 'nesw-resize') : hit ? 'move' : 'default';
      if ((hit?.id ?? null) !== hover.current) { hover.current = hit?.id ?? null; draw(); }
      return;
    }
    if (d.mode === 'pan') {
      view.current.px = d.px + (pt.sx - d.sx);
      view.current.py = d.py + (pt.sy - d.sy);
      c.style.cursor = 'grabbing';
      draw();
      return;
    }
    if (d.mode === 'region') {
      d.x1 = clamp(pt.x, 0, p.current.doc.slideCount * SLIDE_W); d.y1 = clamp(pt.y, 0, SLIDE_H);
      draw();
      return;
    }
    const doc = p.current.doc;
    let next: Layer;
    if (d.mode === 'move') {
      let dx = pt.x - d.sx, dy = pt.y - d.sy;
      if (!d.moved && Math.hypot(dx, dy) * view.current.zoom < 3) return;
      d.moved = true;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      const bb = layerBounds(d.base);
      const snapped = e.altKey ? { dx, dy, lx: [], ly: [] } : snap(bb, dx, dy, doc.slideCount, 7 / view.current.zoom);
      snapLines.current = { x: snapped.lx, y: snapped.ly };
      next = { ...d.base, x: d.base.x + snapped.dx, y: d.base.y + snapped.dy };
    } else {
      const dx = pt.x - d.sx, dy = pt.y - d.sy;
      d.moved = true;
      next = resizeLayer(d.base, d.bb, d.handle, dx, dy, e.shiftKey);
    }
    p.current.onPreview({ ...doc, layers: doc.layers.map((l) => (l.id === next.id ? next : l)) });
  }

  function onPointerUp() {
    const d = drag.current;
    drag.current = null;
    snapLines.current = { x: [], y: [] };
    if (!d) return;
    if ((d.mode === 'move' || d.mode === 'resize') && d.moved) p.current.onCommit();
    if (d.mode === 'region') {
      const r = normRect(d);
      p.current.onRegion(r.w > 20 && r.h > 20 ? r : null);
    }
    draw();
  }

  function onDoubleClick(e: React.MouseEvent) {
    const pt = toCanvas(e);
    const hit = hitLayer(pt.x, pt.y);
    if (hit?.type === 'text') p.current.onEditText(hit.id);
  }

  // Wheel (non-passive so we can prevent page zoom/scroll), resize, keyboard space-pan.
  useEffect(() => {
    const c = canvasRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) setZoom(view.current.zoom * Math.exp(-e.deltaY * 0.0022), e.clientX - rect.left, e.clientY - rect.top);
      else {
        const horiz = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
        view.current.px -= horiz;
        if (!(e.shiftKey && !e.deltaX)) view.current.py -= e.deltaY;
        draw();
      }
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    const ro = new ResizeObserver(() => { if (!view.current.fitted) fitView(); draw(); });
    ro.observe(wrapRef.current!);
    const kd = (e: KeyboardEvent) => { if (e.code === 'Space' && !isTyping()) { space.current = true; e.preventDefault(); } };
    const ku = (e: KeyboardEvent) => { if (e.code === 'Space') space.current = false; };
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    const off = onImageLoaded(draw);
    const fontsDone = () => draw();
    document.fonts?.addEventListener?.('loadingdone', fontsDone);
    return () => {
      c.removeEventListener('wheel', onWheel); ro.disconnect();
      window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku);
      off(); document.fonts?.removeEventListener?.('loadingdone', fontsDone);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { draw(); });

  return (
    <div ref={wrapRef} className="relative h-full w-full overflow-hidden">
      <canvas ref={canvasRef} className="absolute inset-0 touch-none select-none" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp} onDoubleClick={onDoubleClick} onContextMenu={(e) => e.preventDefault()} />
    </div>
  );
});

function outline(ctx: CanvasRenderingContext2D, l: Layer, color: string, X: (x: number) => number, Y: (y: number) => number, zoom: number) {
  const b = layerBounds(l);
  ctx.save();
  ctx.translate(X(b.x + b.w / 2), Y(b.y + b.h / 2));
  if (l.rotation) ctx.rotate((l.rotation * Math.PI) / 180);
  ctx.strokeStyle = color; ctx.lineWidth = 1.5;
  ctx.strokeRect((-b.w / 2) * zoom, (-b.h / 2) * zoom, b.w * zoom, b.h * zoom);
  ctx.restore();
}

function handlePoints(l: Layer): [Handle, number, number][] {
  const b = layerBounds(l);
  const pts: [Handle, number, number][] = [['nw', b.x, b.y], ['ne', b.x + b.w, b.y], ['sw', b.x, b.y + b.h], ['se', b.x + b.w, b.y + b.h]];
  if (l.type !== 'image') pts.push(['e', b.x + b.w, b.y + b.h / 2], ['w', b.x, b.y + b.h / 2]);
  return pts;
}

function resizeLayer(base: Layer, bb: { x: number; y: number; w: number; h: number }, h: Handle, dx: number, dy: number, keepAspect: boolean): Layer {
  const left = h === 'nw' || h === 'sw' || h === 'w';
  const top = h === 'nw' || h === 'ne';
  let w = Math.max(20, bb.w + (left ? -dx : dx));
  if (h === 'e' || h === 'w') {
    const x = left ? bb.x + bb.w - w : bb.x;
    return { ...base, x, w };
  }
  let hh = Math.max(20, bb.h + (top ? -dy : dy));
  // Images always keep their proportions (never stretched); text scales its font.
  if (base.type === 'image' || base.type === 'text' || keepAspect) {
    const s = Math.max(w / bb.w, hh / bb.h);
    w = bb.w * s; hh = bb.h * s;
  }
  const x = left ? bb.x + bb.w - w : bb.x;
  const y = top ? bb.y + bb.h - hh : bb.y;
  if (base.type === 'text') {
    const s = w / bb.w;
    return { ...base, x, y, w, fontSize: Math.max(8, base.fontSize * s), letterSpacing: base.letterSpacing * s };
  }
  return { ...base, x, y, w, h: hh };
}

function snap(bb: { x: number; y: number; w: number; h: number }, dx: number, dy: number, n: number, tol: number) {
  const xs: number[] = [];
  for (let k = 0; k <= n; k++) { xs.push(k * SLIDE_W); if (k < n) xs.push((k + 0.5) * SLIDE_W, k * SLIDE_W + SAFE_MARGIN, (k + 1) * SLIDE_W - SAFE_MARGIN); }
  const ys = [0, SLIDE_H / 2, SLIDE_H, SAFE_MARGIN, SLIDE_H - SAFE_MARGIN];
  const lx: number[] = [], ly: number[] = [];
  let bestX: { d: number; v: number } | null = null;
  for (const edge of [bb.x + dx, bb.x + dx + bb.w / 2, bb.x + dx + bb.w]) for (const t of xs) { const d = t - edge; if (Math.abs(d) < tol && (!bestX || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, v: t }; }
  let bestY: { d: number; v: number } | null = null;
  for (const edge of [bb.y + dy, bb.y + dy + bb.h / 2, bb.y + dy + bb.h]) for (const t of ys) { const d = t - edge; if (Math.abs(d) < tol && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, v: t }; }
  if (bestX) { dx += bestX.d; lx.push(bestX.v); }
  if (bestY) { dy += bestY.d; ly.push(bestY.v); }
  return { dx, dy, lx, ly };
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const normRect = (d: { x0: number; y0: number; x1: number; y1: number }) => ({ x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w: Math.abs(d.x1 - d.x0), h: Math.abs(d.y1 - d.y0) });
export const isTyping = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a as HTMLElement).isContentEditable); };
