// Right panel: properties of the selected layer + the layer list.
import type { RefObject } from 'react';
import { FONT_FAMILIES, type AssetMeta, type Layer, type TextLayer } from '../../../shared/types';
import { FONT_WEIGHTS } from '../lib/fonts';
import { Button, ColorInput, Field, NumberInput, Toggle, inputCls } from './ui';

interface Props {
  layers: Layer[];
  selected: Layer | null;
  onSelect: (id: string | null) => void;
  update: (id: string, patch: Partial<Layer>, mergeKey?: string) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  onReorder: (id: string, dir: 'up' | 'down' | 'top' | 'bottom') => void;
  onReplaceImage: (id: string) => void;
  onFit: (id: string, mode: 'cover' | 'contain') => void;
  onRegenerateArea: () => void;
  canRegenerate: boolean;
  textRef: RefObject<HTMLTextAreaElement | null>;
  assets: Record<string, AssetMeta>;
}

const ICON: Record<string, string> = { image: '🖼', text: 'T', shape: '◆' };

export function Inspector(p: Props) {
  const s = p.selected;
  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {!s && <p className="text-sm text-slate-500">Select a layer on the canvas or in the list below to edit it. Double-click text to edit the words.</p>}
        {s && <LayerProps {...p} s={s} />}
      </div>
      <div className="max-h-[45%] shrink-0 overflow-y-auto border-t border-ink-700 p-3">
        <h3 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Layers (top first)</h3>
        <ul className="space-y-0.5">
          {[...p.layers].reverse().map((l) => (
            <li key={l.id}>
              <div onClick={() => p.onSelect(l.id)} className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm ${l.id === s?.id ? 'bg-violet-500/25 text-white' : 'text-slate-300 hover:bg-ink-700'}`}>
                <span className="w-4 text-center text-xs text-slate-400">{ICON[l.type]}</span>
                <span className={`min-w-0 flex-1 truncate ${l.hidden ? 'opacity-40' : ''}`}>{l.type === 'text' ? l.text.split('\n')[0] || 'Text' : l.name}</span>
                <button title={l.locked ? 'Unlock' : 'Lock'} onClick={(e) => { e.stopPropagation(); p.update(l.id, { locked: !l.locked }); }} className="text-xs opacity-60 hover:opacity-100">{l.locked ? '🔒' : '🔓'}</button>
                <button title={l.hidden ? 'Show' : 'Hide'} onClick={(e) => { e.stopPropagation(); p.update(l.id, { hidden: !l.hidden }); }} className="text-xs opacity-60 hover:opacity-100">{l.hidden ? '🚫' : '👁'}</button>
              </div>
            </li>
          ))}
          {p.layers.length === 0 && <li className="px-2 text-xs text-slate-500">No layers yet.</li>}
        </ul>
      </div>
    </div>
  );
}

function LayerProps({ s, update, onDelete, onDuplicate, onReorder, onReplaceImage, onFit, onRegenerateArea, canRegenerate, textRef, assets }: Props & { s: Layer }) {
  const u = (patch: Partial<Layer>, key?: string) => update(s.id, patch, key ? `${s.id}:${key}` : undefined);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <input className={`${inputCls} font-medium`} value={s.name} onChange={(e) => u({ name: e.target.value }, 'name')} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => onDuplicate(s.id)}>Duplicate</Button>
        <Button size="sm" onClick={() => onReorder(s.id, 'up')} title="Bring forward">↑</Button>
        <Button size="sm" onClick={() => onReorder(s.id, 'down')} title="Send backward">↓</Button>
        <Button size="sm" onClick={() => onReorder(s.id, 'top')} title="Bring to front">⤒</Button>
        <Button size="sm" onClick={() => onReorder(s.id, 'bottom')} title="Send to back">⤓</Button>
        <Button size="sm" variant="danger" onClick={() => onDelete(s.id)}>Delete</Button>
      </div>

      {s.type === 'text' && <TextProps s={s} u={u} textRef={textRef} />}

      {s.type === 'image' && (
        <div className="space-y-3">
          {assets[s.assetId] && <p className="text-xs text-slate-400">Source image: {assets[s.assetId].width} × {assets[s.assetId].height}px. Images always keep their proportions.</p>}
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" onClick={() => onReplaceImage(s.id)}>Replace image…</Button>
            <Button size="sm" onClick={() => onFit(s.id, 'cover')} title="Fill the whole carousel (may crop a little)">Fill canvas</Button>
            <Button size="sm" onClick={() => onFit(s.id, 'contain')} title="Show the whole image (may leave empty edges)">Fit inside</Button>
            <Button size="sm" onClick={() => u({ flipX: !s.flipX })}>Flip ↔</Button>
          </div>
          <Button size="sm" variant="primary" disabled={!canRegenerate} onClick={onRegenerateArea} title={canRegenerate ? '' : 'Needs an image provider (OPENAI_API_KEY)'}>✨ Regenerate an area with AI…</Button>
          <Field label="Role">
            <select className={inputCls} value={s.role ?? 'photo'} onChange={(e) => u({ role: e.target.value as 'photo' })}>
              <option value="background">Background / panorama</option>
              <option value="photo">Photo / object</option>
              <option value="logo">Logo</option>
            </select>
          </Field>
        </div>
      )}

      {s.type === 'shape' && (
        <div className="space-y-3">
          <Field label="Shape">
            <select className={inputCls} value={s.shape} onChange={(e) => u({ shape: e.target.value as 'rect' })}>
              <option value="rect">Rectangle</option><option value="ellipse">Ellipse</option><option value="line">Line</option><option value="wave">Wave</option>
            </select>
          </Field>
          {(s.shape === 'rect' || s.shape === 'ellipse') && <Field label="Fill"><ColorInput value={s.fill || '#ffffff'} onChange={(v) => u({ fill: v }, 'fill')} /></Field>}
          {(s.shape === 'rect' || s.shape === 'ellipse') && <Toggle checked={!!s.fill} onChange={(v) => u({ fill: v ? '#ffffff' : '' })} label="Filled" />}
          <Field label="Stroke"><ColorInput value={s.stroke || '#ffffff'} onChange={(v) => u({ stroke: v }, 'stroke')} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Stroke width"><NumberInput value={s.strokeWidth} min={0} onChange={(v) => u({ strokeWidth: Math.max(0, v) }, 'sw')} /></Field>
            {s.shape === 'rect' && <Field label="Corner radius"><NumberInput value={s.radius} min={0} onChange={(v) => u({ radius: Math.max(0, v) }, 'r')} /></Field>}
            {s.shape === 'wave' && <Field label="Waves"><NumberInput value={s.waves ?? 2} step={0.25} min={0.5} onChange={(v) => u({ waves: Math.max(0.5, v) }, 'waves')} /></Field>}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Field label="X"><NumberInput value={s.x} onChange={(v) => u({ x: v }, 'x')} /></Field>
        <Field label="Y"><NumberInput value={s.y} onChange={(v) => u({ y: v }, 'y')} /></Field>
        <Field label="Width"><NumberInput value={s.w} min={10} onChange={(v) => {
          const w = Math.max(10, v);
          u(s.type === 'image' ? { w, h: (s.h / s.w) * w } : { w }, 'w');
        }} /></Field>
        {s.type !== 'text' && <Field label="Height"><NumberInput value={s.h} min={2} onChange={(v) => {
          const h = Math.max(2, v);
          u(s.type === 'image' ? { h, w: (s.w / s.h) * h } : { h }, 'h');
        }} /></Field>}
        <Field label="Rotation °"><NumberInput value={s.rotation} onChange={(v) => u({ rotation: v }, 'rot')} /></Field>
        <Field label="Opacity %"><NumberInput value={Math.round(s.opacity * 100)} min={0} max={100} onChange={(v) => u({ opacity: Math.min(1, Math.max(0, v / 100)) }, 'op')} /></Field>
      </div>
      <p className="text-[11px] text-slate-500">Units are pixels of a 1080 × 1920 slide. Slide 2 starts at X = 1080, slide 3 at 2160… Arrow keys nudge (Shift = 10px).</p>
    </div>
  );
}

function TextProps({ s, u, textRef }: { s: TextLayer; u: (p: Partial<TextLayer>, key?: string) => void; textRef: RefObject<HTMLTextAreaElement | null> }) {
  const weights = FONT_WEIGHTS[s.fontFamily] ?? [400, 700];
  return (
    <div className="space-y-3">
      <Field label="Text">
        <textarea ref={textRef} className={`${inputCls} min-h-20`} value={s.text} onChange={(e) => u({ text: e.target.value }, 'text')} />
      </Field>
      <Field label="Font">
        <select className={inputCls} value={s.fontFamily} style={{ fontFamily: s.fontFamily }} onChange={(e) => {
          const f = e.target.value; const ws = FONT_WEIGHTS[f] ?? [400];
          u({ fontFamily: f, fontWeight: ws.reduce((a, b) => (Math.abs(b - s.fontWeight) < Math.abs(a - s.fontWeight) ? b : a), ws[0]) });
        }}>
          {FONT_FAMILIES.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Size"><NumberInput value={s.fontSize} min={8} onChange={(v) => u({ fontSize: Math.max(8, v) }, 'fs')} /></Field>
        <Field label="Weight">
          <select className={inputCls} value={s.fontWeight} onChange={(e) => u({ fontWeight: Number(e.target.value) })}>
            {weights.map((w) => <option key={w} value={w}>{w}</option>)}
          </select>
        </Field>
        <Field label="Line height"><NumberInput value={s.lineHeight} step={0.05} min={0.6} onChange={(v) => u({ lineHeight: Math.max(0.6, v) }, 'lh')} /></Field>
        <Field label="Letter spacing"><NumberInput value={s.letterSpacing} step={0.5} onChange={(v) => u({ letterSpacing: v }, 'ls')} /></Field>
      </div>
      <Field label="Colour"><ColorInput value={s.color} onChange={(v) => u({ color: v }, 'color')} /></Field>
      <div className="flex gap-1">
        {(['left', 'center', 'right'] as const).map((a) => (
          <Button key={a} size="sm" variant={s.align === a ? 'primary' : 'secondary'} onClick={() => u({ align: a })}>{a === 'left' ? '⇤ Left' : a === 'center' ? '↔ Centre' : 'Right ⇥'}</Button>
        ))}
      </div>
      <div className="space-y-2">
        <Toggle checked={s.uppercase} onChange={(v) => u({ uppercase: v })} label="UPPERCASE" />
        <Toggle checked={s.italic} onChange={(v) => u({ italic: v })} label="Italic" />
        <Toggle checked={s.shadow} onChange={(v) => u({ shadow: v })} label="Soft shadow (readability)" />
        <Toggle checked={!!s.boxColor} onChange={(v) => u({ boxColor: v ? 'rgba(0,0,0,0.55)' : '' })} label="Background box" />
        <Toggle checked={s.allowSpan} onChange={(v) => u({ allowSpan: v })} label={<span>Intentional continuous typography <span className="text-slate-500">(may cross slides)</span></span>} />
      </div>
    </div>
  );
}
