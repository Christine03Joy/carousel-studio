// Undo/redo for the design document.
import { useCallback, useRef, useState } from 'react';

export function useHistory<T>(initial: T) {
  const [state, setState] = useState({ past: [] as T[], present: initial, future: [] as T[] });
  const previewBase = useRef<T | null>(null);
  const lastMerge = useRef<{ key: string; t: number } | null>(null);

  /** Commit a change. Changes with the same mergeKey within 1.2 s become one undo step (typing, sliders). */
  const change = useCallback((next: T, mergeKey?: string) => {
    const now = Date.now();
    const merge = mergeKey && lastMerge.current?.key === mergeKey && now - lastMerge.current.t < 1200;
    lastMerge.current = mergeKey ? { key: mergeKey, t: now } : null;
    previewBase.current = null;
    setState((s) => (merge ? { ...s, present: next, future: [] } : { past: [...s.past, s.present].slice(-100), present: next, future: [] }));
  }, []);

  /** Live update while dragging (no undo step yet). */
  const preview = useCallback((next: T) => {
    setState((s) => {
      if (previewBase.current === null) previewBase.current = s.present;
      return { ...s, present: next };
    });
  }, []);

  /** Turn the live drag into a single undo step. */
  const commitPreview = useCallback(() => {
    const base = previewBase.current;
    previewBase.current = null;
    lastMerge.current = null;
    if (base !== null) setState((s) => ({ past: [...s.past, base].slice(-100), present: s.present, future: [] }));
  }, []);

  const undo = useCallback(() => setState((s) => (s.past.length ? { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future] } : s)), []);
  const redo = useCallback(() => setState((s) => (s.future.length ? { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1) } : s)), []);
  const reset = useCallback((v: T) => { previewBase.current = null; setState({ past: [], present: v, future: [] }); }, []);

  return { doc: state.present, change, preview, commitPreview, undo, redo, reset, canUndo: state.past.length > 0, canRedo: state.future.length > 0 };
}
