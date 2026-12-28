import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-gradient-to-r from-violet-500 to-indigo-500 text-white shadow-lg shadow-violet-900/30 hover:from-violet-400 hover:to-indigo-400',
  secondary: 'bg-ink-700 text-slate-100 hover:bg-ink-600 border border-ink-600',
  ghost: 'text-slate-300 hover:bg-ink-700 hover:text-white',
  danger: 'bg-rose-600/90 text-white hover:bg-rose-500',
};

export function Button({ variant = 'secondary', size = 'md', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg' }) {
  const sz = size === 'sm' ? 'px-2.5 py-1.5 text-xs' : size === 'lg' ? 'px-5 py-3 text-base' : 'px-3.5 py-2 text-sm';
  return <button {...p} className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition disabled:opacity-40 disabled:pointer-events-none ${sz} ${VARIANTS[variant]} ${className}`} />;
}

export function Field({ label, hint, children, className = '' }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-slate-500">{hint}</span>}
    </label>
  );
}

export const inputCls = 'w-full rounded-lg border border-ink-600 bg-ink-900 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-violet-400 focus:outline-none';

export function NumberInput({ value, onChange, step = 1, min, max, className = '' }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; className?: string }) {
  return (
    <input type="number" className={`${inputCls} ${className}`} value={Number.isFinite(value) ? Math.round(value * 100) / 100 : 0} step={step} min={min} max={max}
      onChange={(e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) onChange(v); }} />
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) {
  return (
    <label className="flex cursor-pointer select-none items-center gap-2 text-sm text-slate-300">
      <span onClick={(e) => { e.preventDefault(); onChange(!checked); }} className={`relative h-5 w-9 shrink-0 rounded-full transition ${checked ? 'bg-violet-500' : 'bg-ink-600'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${checked ? 'left-4.5' : 'left-0.5'}`} />
      </span>
      <span onClick={(e) => { e.preventDefault(); onChange(!checked); }}>{label}</span>
    </label>
  );
}

export function Modal({ title, onClose, children, wide = false, footer }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-ink-600 bg-ink-850 shadow-2xl ${wide ? 'max-w-5xl' : 'max-w-lg'}`}>
        <div className="flex items-center justify-between border-b border-ink-700 px-5 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded-md px-2 py-1 text-slate-400 hover:bg-ink-700 hover:text-white" aria-label="Close">✕</button>
        </div>
        <div className="overflow-auto p-5">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-ink-700 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Badge({ tone = 'slate', children }: { tone?: 'slate' | 'rose' | 'amber' | 'emerald' | 'violet' | 'sky'; children: ReactNode }) {
  const t: Record<string, string> = {
    slate: 'bg-slate-700/60 text-slate-200', rose: 'bg-rose-500/20 text-rose-300', amber: 'bg-amber-500/20 text-amber-300',
    emerald: 'bg-emerald-500/20 text-emerald-300', violet: 'bg-violet-500/20 text-violet-300', sky: 'bg-sky-500/20 text-sky-300',
  };
  return <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${t[tone]}`}>{children}</span>;
}

export function Spinner({ className = '' }: { className?: string }) {
  return <span className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white ${className}`} />;
}

export function ErrorBox({ message, onClose }: { message: string; onClose?: () => void }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-sm text-rose-200">
      <span className="flex-1">{message}</span>
      {onClose && <button onClick={onClose} className="text-rose-300 hover:text-white">✕</button>}
    </div>
  );
}

export function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const safe = /^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff';
  return (
    <div className="flex items-center gap-2">
      <input type="color" value={safe} onChange={(e) => onChange(e.target.value)} className="h-8 w-10 cursor-pointer" />
      <input className={`${inputCls} font-mono uppercase`} value={value} onChange={(e) => onChange(e.target.value)} maxLength={7} />
    </div>
  );
}

/** Pick image files with a hidden input. */
export function pickFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.click();
  });
}
