// Right panel tab: composition review (built-in live checks + Claude vision review).
import type { Analysis, Suggestion } from '../../../shared/types';
import { Badge, Button, ErrorBox, Spinner, Toggle } from './ui';

interface Props {
  local: Suggestion[];
  analysis: Analysis | null;
  textConfigured: boolean;
  busy: boolean;
  progress: string[];
  error: string;
  clearError: () => void;
  onRun: () => void;
  onSettings: () => void;
  onApply: (s: Suggestion) => void;
  onReject: (s: Suggestion) => void;
  onFocusSlide: (k: number) => void;
  showSubjects: boolean;
  setShowSubjects: (v: boolean) => void;
  ignoredCount: number;
  onResetIgnored: () => void;
}

export function AnalysisPanel(p: Props) {
  const ai = p.analysis;
  const open = ai?.suggestions.filter((s) => s.status === 'open') ?? [];
  const done = ai?.suggestions.filter((s) => s.status !== 'open') ?? [];
  return (
    <div className="space-y-5 p-4">
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Live checks</h3>
          {p.local.length === 0 ? <Badge tone="emerald">All clear</Badge> : <Badge tone={p.local.some((s) => s.severity === 'high') ? 'rose' : 'amber'}>{p.local.length} found</Badge>}
        </div>
        <p className="text-[11px] text-slate-500">Always on: split text, cut-off elements, edge spacing, image resolution, background coverage{ai ? ', and subjects found by the AI review' : ''}.</p>
        {p.local.map((s) => <Card key={s.id} s={s} onApply={p.onApply} onReject={p.onReject} onFocusSlide={p.onFocusSlide} rejectLabel="Ignore" />)}
        {p.ignoredCount > 0 && <button className="text-[11px] text-slate-500 underline hover:text-slate-300" onClick={p.onResetIgnored}>Show {p.ignoredCount} ignored check{p.ignoredCount > 1 ? 's' : ''} again</button>}
      </section>

      <section className="space-y-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">AI composition review</h3>
        {!p.textConfigured && <p className="text-xs text-slate-400">Add your own OpenAI or Claude key to let the AI review faces, products, balance, hierarchy and transitions. <button onClick={p.onSettings} className="text-violet-300 underline">Add my key</button></p>}
        <Button variant="primary" className="w-full" disabled={!p.textConfigured || p.busy} onClick={p.onRun}>
          {p.busy ? <><Spinner /> Reviewing…</> : ai ? '↻ Run AI review again' : '🔍 Run AI review'}
        </Button>
        {p.busy && <ol className="space-y-1 text-xs text-slate-400">{p.progress.map((m, i) => <li key={i}>▸ {m}</li>)}</ol>}
        {p.error && <ErrorBox message={p.error} onClose={p.clearError} />}
        {ai && !p.busy && (
          <div className="space-y-3">
            <div className="rounded-lg border border-ink-600 bg-ink-800 p-3">
              <div className="flex items-center gap-3">
                {ai.score !== null && <div className="text-3xl font-bold grad-text">{ai.score}</div>}
                <p className="text-xs leading-relaxed text-slate-300">{ai.summary}</p>
              </div>
              <p className="mt-2 text-[10px] text-slate-500">{new Date(ai.createdAt).toLocaleString()} · {ai.model}</p>
            </div>
            <Toggle checked={p.showSubjects} onChange={p.setShowSubjects} label={`Show detected subjects (${ai.subjects.length})`} />
            {open.map((s) => <Card key={s.id} s={s} onApply={p.onApply} onReject={p.onReject} onFocusSlide={p.onFocusSlide} rejectLabel="Reject" />)}
            {done.length > 0 && (
              <details className="text-xs text-slate-500">
                <summary className="cursor-pointer">{done.length} handled suggestion{done.length > 1 ? 's' : ''}</summary>
                <ul className="mt-2 space-y-1">{done.map((s) => <li key={s.id}>{s.status === 'accepted' ? '✓' : '✕'} {s.title}</li>)}</ul>
              </details>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function Card({ s, onApply, onReject, onFocusSlide, rejectLabel }: { s: Suggestion; onApply: (s: Suggestion) => void; onReject: (s: Suggestion) => void; onFocusSlide: (k: number) => void; rejectLabel: string }) {
  const auto = s.action.type !== 'none';
  return (
    <div className="rounded-lg border border-ink-600 bg-ink-800 p-3">
      <div className="flex items-start gap-2">
        <Badge tone={s.severity === 'high' ? 'rose' : s.severity === 'medium' ? 'amber' : 'slate'}>{s.severity}</Badge>
        <span className="text-sm font-medium leading-snug">{s.title}</span>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{s.detail}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {auto ? <Button size="sm" variant="primary" onClick={() => onApply(s)}>Accept</Button> : <Badge tone="sky">manual</Badge>}
        <Button size="sm" variant="ghost" onClick={() => onReject(s)}>{auto ? rejectLabel : 'Dismiss'}</Button>
        <span className="ml-auto flex gap-1">
          {s.slides.map((k) => <button key={k} onClick={() => onFocusSlide(k)} className="rounded bg-ink-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-violet-500/40">S{k}</button>)}
        </span>
      </div>
    </div>
  );
}
