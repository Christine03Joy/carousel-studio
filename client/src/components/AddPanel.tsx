// Left panel tab: add elements, background, slide count / boundaries, templates.
import { MAX_SLIDES, MIN_SLIDES, type Background, type CarouselDoc } from '../../../shared/types';
import { TEMPLATES } from '../lib/templates';
import { Button, ColorInput, Field, NumberInput } from './ui';

interface Props {
  doc: CarouselDoc;
  onAddText: (kind: 'headline' | 'body') => void;
  onAddShape: (shape: 'rect' | 'ellipse' | 'line' | 'wave') => void;
  onAddImage: (role: 'photo' | 'logo' | 'background') => void;
  onBackground: (b: Background, mergeKey?: string) => void;
  onSlideCount: (n: number) => void;
  onShift: (dx: number) => void;
  onTemplate: (id: string) => void;
}

export function AddPanel({ doc, onAddText, onAddShape, onAddImage, onBackground, onSlideCount, onShift, onTemplate }: Props) {
  const bg = doc.background;
  const stops = bg.kind === 'linear' ? bg.stops : [{ offset: 0, color: bg.color }, { offset: 1, color: bg.color }];
  return (
    <div className="space-y-6 p-4">
      <section className="space-y-2">
        <H>Add</H>
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={() => onAddText('headline')}>T Headline</Button>
          <Button onClick={() => onAddText('body')}>T Body text</Button>
          <Button onClick={() => onAddImage('photo')}>🖼 Image</Button>
          <Button onClick={() => onAddImage('logo')}>◎ Logo</Button>
          <Button onClick={() => onAddImage('background')} className="col-span-2">🌄 Panorama / background image</Button>
        </div>
        <div className="grid grid-cols-4 gap-2 pt-1">
          <Button size="sm" onClick={() => onAddShape('rect')} title="Rectangle">▭</Button>
          <Button size="sm" onClick={() => onAddShape('ellipse')} title="Circle">◯</Button>
          <Button size="sm" onClick={() => onAddShape('line')} title="Line across slides">―</Button>
          <Button size="sm" onClick={() => onAddShape('wave')} title="Wave across slides">∿</Button>
        </div>
      </section>

      <section className="space-y-3">
        <H>Slides & boundaries</H>
        <Field label="Number of slides" hint="Each slide is always exactly 1080 × 1920 (9:16).">
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => onSlideCount(doc.slideCount - 1)} disabled={doc.slideCount <= MIN_SLIDES}>−</Button>
            <span className="w-16 text-center text-sm font-semibold">{doc.slideCount}</span>
            <Button size="sm" onClick={() => onSlideCount(doc.slideCount + 1)} disabled={doc.slideCount >= MAX_SLIDES}>+</Button>
            <span className="text-xs text-slate-500">{doc.slideCount * 1080} × 1920</span>
          </div>
        </Field>
        <Field label="Move slide boundaries" hint="Shifts the cut lines across your design (moves every layer the opposite way).">
          <div className="flex flex-wrap gap-1.5">
            {[-100, -10, 10, 100].map((d) => <Button key={d} size="sm" onClick={() => onShift(-d)}>{d > 0 ? `${d} →` : `← ${-d}`}</Button>)}
          </div>
        </Field>
      </section>

      <section className="space-y-3">
        <H>Background</H>
        <div className="flex gap-1.5">
          <Button size="sm" variant={bg.kind === 'solid' ? 'primary' : 'secondary'} onClick={() => onBackground({ kind: 'solid', color: stops[0].color })}>Solid</Button>
          <Button size="sm" variant={bg.kind === 'linear' ? 'primary' : 'secondary'} onClick={() => onBackground({ kind: 'linear', angle: 90, stops: stops.length >= 2 ? stops : [{ offset: 0, color: stops[0].color }, { offset: 1, color: '#000000' }] })}>Gradient</Button>
        </div>
        {bg.kind === 'solid' && <ColorInput value={bg.color} onChange={(c) => onBackground({ kind: 'solid', color: c }, 'bg')} />}
        {bg.kind === 'linear' && (
          <div className="space-y-2">
            {bg.stops.map((s, i) => (
              <div key={i} className="flex items-center gap-2">
                <div className="flex-1"><ColorInput value={s.color} onChange={(c) => onBackground({ ...bg, stops: bg.stops.map((x, j) => (j === i ? { ...x, color: c } : x)) }, 'bg')} /></div>
                {bg.stops.length > 2 && <button className="text-xs text-slate-500 hover:text-rose-300" onClick={() => onBackground({ ...bg, stops: bg.stops.filter((_, j) => j !== i).map((x, j, a) => ({ ...x, offset: j / (a.length - 1) })) })}>✕</button>}
              </div>
            ))}
            <div className="flex items-end gap-2">
              <Field label="Angle °" className="w-24"><NumberInput value={bg.angle} onChange={(v) => onBackground({ ...bg, angle: v }, 'bg')} /></Field>
              {bg.stops.length < 5 && <Button size="sm" onClick={() => onBackground({ ...bg, stops: [...bg.stops, { offset: 1, color: '#ffffff' }].map((x, j, a) => ({ ...x, offset: j / (a.length - 1) })) })}>+ Colour</Button>}
            </div>
            <p className="text-[11px] text-slate-500">The gradient runs across the whole carousel, so it flows seamlessly from slide to slide.</p>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <H>Seamless templates</H>
        <p className="text-[11px] text-slate-500">Replaces the current design (undo with Ctrl+Z).</p>
        <div className="space-y-1.5">
          {TEMPLATES.map((t) => (
            <button key={t.id} onClick={() => onTemplate(t.id)} className="w-full rounded-lg border border-ink-600 bg-ink-800 px-3 py-2 text-left hover:border-violet-400">
              <span className="block text-sm font-medium">{t.name}</span>
              <span className="block text-[11px] text-slate-400">{t.description}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

const H = ({ children }: { children: string }) => <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{children}</h3>;
