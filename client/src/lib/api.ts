// Thin wrapper around the local server API.
import type { Analysis, AssetMeta, BrandKit, Brief, CarouselDoc, Project, ProjectSummary } from '../../../shared/types';

export class ApiError extends Error {
  code: string;
  constructor(message: string, code = '') { super(message); this.code = code; }
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiError('Cannot reach the app server. Is it running? (start.ps1)', 'offline');
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status})`, data?.code || '');
  return data as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export interface Status {
  claude: { configured: boolean; model: string };
  image: { id: string; label: string; model: string; configured: boolean; test: boolean };
  limits: { minSlides: number; maxSlides: number; maxExportPixels: number };
}
export interface Job<T> { id: string; status: 'running' | 'done' | 'error'; progress: string[]; result?: T; error?: { code: string; message: string; detail?: string } }

export const api = {
  status: () => req<Status>('/api/status'),
  testClaude: () => req<{ reply: string; model: string; ms: number }>('/api/test/claude', { method: 'POST' }),
  projects: () => req<ProjectSummary[]>('/api/projects'),
  project: (id: string) => req<Project>(`/api/projects/${id}`),
  createProject: (p: { name: string; slideCount: number; doc?: CarouselDoc; brief?: Partial<Brief> }) => req<Project>('/api/projects', json('POST', p)),
  updateProject: (id: string, p: Partial<Project>) => req<Project>(`/api/projects/${id}`, json('PUT', p)),
  duplicateProject: (id: string) => req<Project>(`/api/projects/${id}/duplicate`, { method: 'POST' }),
  deleteProject: (id: string) => req<{ ok: true }>(`/api/projects/${id}`, { method: 'DELETE' }),
  uploadAsset: (file: Blob, kind: 'upload' | 'logo' | 'reference', name = 'image') => {
    const fd = new FormData();
    fd.append('kind', kind);
    fd.append('file', file, name);
    return req<AssetMeta>('/api/assets', { method: 'POST', body: fd });
  },
  assets: (kind?: string) => req<AssetMeta[]>(`/api/assets${kind ? `?kind=${kind}` : ''}`),
  brands: () => req<BrandKit[]>('/api/brands'),
  createBrand: (b: Partial<BrandKit>) => req<BrandKit>('/api/brands', json('POST', b)),
  updateBrand: (b: BrandKit) => req<BrandKit>(`/api/brands/${b.id}`, json('PUT', b)),
  deleteBrand: (id: string) => req<{ ok: true }>(`/api/brands/${id}`, { method: 'DELETE' }),
  generate: (brief: Brief, slideCount: number) => req<{ jobId: string }>('/api/ai/generate', json('POST', { brief, slideCount })),
  regenerateRegion: (b: { assetId: string; region: { x: number; y: number; w: number; h: number }; prompt: string; style: string }) => req<{ jobId: string }>('/api/ai/regenerate-region', json('POST', b)),
  analyze: (preview: Blob, layers: unknown, slideCount: number) => {
    const fd = new FormData();
    fd.append('preview', preview, 'preview.png');
    fd.append('layers', JSON.stringify(layers));
    fd.append('slideCount', String(slideCount));
    return req<{ jobId: string }>('/api/ai/analyze', { method: 'POST', body: fd });
  },
  job: <T>(id: string) => req<Job<T>>(`/api/jobs/${id}`),
  exportCanvas: (fd: FormData) => req<ExportResult>('/api/export', { method: 'POST', body: fd }),
};

export interface QcCheck { id: string; label: string; ok: boolean; detail: string }
export interface ExportFile { name: string; url: string; width: number; height: number; bytes: number }
export interface ExportResult { ok: boolean; qc: { ok: boolean; checks: QcCheck[] }; slides?: ExportFile[]; panorama?: ExportFile; zip?: { name: string; url: string } }

/** Polls a background job until it finishes; reports progress messages. */
export async function waitForJob<T>(jobId: string, onProgress?: (msgs: string[]) => void, signal?: { cancelled: boolean }): Promise<T> {
  for (;;) {
    if (signal?.cancelled) throw new ApiError('Cancelled', 'cancelled');
    const j = await api.job<T>(jobId);
    onProgress?.(j.progress);
    if (j.status === 'done') return j.result as T;
    if (j.status === 'error') throw new ApiError(j.error?.message || 'The job failed', j.error?.code);
    await new Promise((r) => setTimeout(r, 1200));
  }
}

export type { Analysis };
