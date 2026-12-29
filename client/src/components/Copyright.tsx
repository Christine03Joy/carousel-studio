// Ownership notice shown on every screen: a small floating, semi-transparent badge
// plus a full footer on the dashboard.
export const OWNER = 'Christine Joy Portuguez';
export const YEAR = 2026;

/** Small floating badge. Semi-transparent; fully visible on hover.
 *  In the editor it floats over the empty bottom-left corner of the canvas (above the slide strip)
 *  and lets clicks pass through, so it never covers a control. */
export function CopyrightBadge({ inEditor = false }: { inEditor?: boolean }) {
  return (
    <div
      title={`Carousel Studio © ${YEAR} ${OWNER}. All rights reserved.`}
      className={`fixed z-40 flex ${inEditor ? "pointer-events-none bottom-[148px] left-[342px]" : "bottom-3 left-3"} select-none items-center gap-2 rounded-full border border-white/10 bg-black/40 py-1 pl-1.5 pr-3 opacity-60 shadow-lg backdrop-blur-sm transition-opacity duration-200 hover:opacity-100`}
    >
      <img src="/brand/cjp-mark.png" alt="CJP logo" className="h-6 w-auto" draggable={false} />
      <span className="text-[11px] font-medium tracking-wide text-white/90">© {YEAR} {OWNER}</span>
    </div>
  );
}

/** Full logo + notice for the bottom of the dashboard. */
export function CopyrightFooter() {
  return (
    <footer className="mt-16 flex flex-col items-center gap-3 border-t border-ink-700 pb-16 pt-10 text-center">
      <img src="/brand/cjp-logo.png" alt={`${OWNER} logo`} className="h-20 w-auto opacity-80" draggable={false} />
      <p className="text-xs text-slate-400">
        Carousel Studio — designed and developed by <span className="font-semibold text-slate-200">{OWNER}</span>.
      </p>
      <p className="text-[11px] text-slate-500">© {YEAR} {OWNER}. All rights reserved. Unauthorized copying, redistribution or resale of this application is prohibited.</p>
    </footer>
  );
}
