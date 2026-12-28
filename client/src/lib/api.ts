// Browser-side API: projects/images/brand kits are local (IndexedDB); AI + export go to the server
// with the visitor's own keys attached for that request only.
import type { Analysis, AssetMeta, BrandKit, Brief, CarouselDoc, Project, ProjectSummary } from '../../../shared/types';
import * as store from './store';
import { aiHeaders, type ServerInfo } from './settings';

export type { Status } from './settings';

export class ApiError extends Error {
  code: string;
  constructor(message: string, code = '') { super(message); this.code = code; }
}

async function req<T>(url: string, init: RequestInit = {}, withKeys = false): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), ...(withKeys ? aiHeaders() : {}) } });
  } catch {
    throw new ApiError('Cannot reach the app server. Check your internet connection.', 'offline');
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  if (!res.ok) throw new ApiError(data?.error || (res.status === 413 ? 'That upload is too large.' : `Request failed (${res.status})`), data?.code || '');
  return data as T;
}
const post = (body: FormData) => ({ method: 'POST', body });

export interface Job<T> { id: string; status: 'running' | 'done' | 'error'; progress: string[]; result?: T; error?: { code: string; message: string; detail?: string } }
export interface QcCheck { id: string; label: string; ok: boolean; detail: string }
export interface ExportFile { name: string; url: string; width: number; height: number; bytes: number }
export interface ExportResult { ok: boolean; qc: { ok: boolean; checks: QcCheck[] }; slides?: ExportFile[]; panorama?: ExportFile; zip?: { name: string; url: string } }

async function convertOnServer(file: Blob): Promise<Blob> {
  const fd = new FormData();
  fd.append('file', file, 'image');
  const res = await fetch('/api/convert', post(fd));
  if (!res.ok) throw new ApiError((await res.json().catch(() => null))?.error || 'That file is not an image the app can read.');
  return res.blob();
}

async function blobOrThrow(id: string): Promise<Blob> {
  const b = await store.getAssetBlob(id);
  if (!b) throw new ApiError('An image used by this design is missing from this browser. Re-upload it.');
  return b;
}

export const api = {
  // ---- server ----
  status: () => req<ServerInfo>('/api/status'),
  testOpenAi: () => req<{ text: string[]; image: string[] }>('/api/test/openai', { method: 'POST' }, true),
  testClaude: () => req<{ reply: string; model: string; ms: number }>('/api/test/claude', { method: 'POST' }, true),

  // ---- local data ----
  projects: (): Promise<ProjectSummary[]> => store.listProjects(),
  project: async (id: string): Promise<Project> => {
    const p = await store.getProject(id);
    if (!p) throw new ApiError('Project not found in this browser.');
    return p;
  },
  createProject: (p: { name: string; slideCount: number; doc?: CarouselDoc; brief?: Partial<Brief> }) => store.createProject(p),
  updateProject: (id: string, p: Partial<Project>) => store.updateProject(id, p),
  duplicateProject: (id: string) => store.duplicateProject(id),
  deleteProject: (id: string) => store.deleteProject(id),
  uploadAsset: (file: Blob, kind: 'upload' | 'logo' | 'reference', name = 'image') => store.putAsset(file, kind, name, convertOnServer),
  assets: (kind?: string) => store.listAssets(kind),
  brands: () => store.listBrands(),
  createBrand: (b: Partial<BrandKit>) => store.saveBrand({ ...b, id: '' }),
  updateBrand: (b: BrandKit) => store.saveBrand(b),
  deleteBrand: (id: string) => store.deleteBrand(id),

  // ---- AI (the visitor's own keys are attached) ----
  generate: async (brief: Brief, slideCount: number) => {
    const fd = new FormData();
    fd.append('brief', JSON.stringify(brief));
    fd.append('slideCount', String(slideCount));
    for (const id of brief.referenceAssetIds.slice(0, 8)) fd.append('refs', await blobOrThrow(id), id);
    if (brief.logoAssetId) {
      const meta = await store.getAssetMeta(brief.logoAssetId);
      fd.append('logo', await blobOrThrow(brief.logoAssetId), 'logo');
      fd.append('logoW', String(meta?.width ?? 400));
      fd.append('logoH', String(meta?.height ?? 200));
    }
    return req<{ jobId: string }>('/api/ai/generate', post(fd), true);
  },
  regenerateRegion: async (b: { assetId: string; region: { x: number; y: number; w: number; h: number }; prompt: string; style: string }) => {
    const fd = new FormData();
    fd.append('image', await blobOrThrow(b.assetId), 'image');
    fd.append('region', JSON.stringify(b.region));
    fd.append('prompt', b.prompt);
    fd.append('style', b.style);
    return req<{ jobId: string }>('/api/ai/regenerate-region', post(fd), true);
  },
  analyze: (preview: Blob, layers: unknown, slideCount: number) => {
    const fd = new FormData();
    fd.append('preview', preview, 'preview.png');
    fd.append('layers', JSON.stringify(layers));
    fd.append('slideCount', String(slideCount));
    return req<{ jobId: string }>('/api/ai/analyze', post(fd), true);
  },
  job: <T>(id: string) => req<Job<T>>(`/api/jobs/${id}`),
  /** Downloads images a finished AI job produced and saves them in this browser under the same ids. */
  collectJobAssets: async (jobId: string, assets: AssetMeta[]) => {
    for (const a of assets) {
      const res = await fetch(`/api/jobs/${jobId}/assets/${a.id}`);
      if (!res.ok) throw new ApiError('Could not download the generated image. Try again.');
      await store.putAssetBlob(await res.blob(), { width: a.width, height: a.height }, 'generated', a.name, a.id);
    }
  },
  exportCanvas: (fd: FormData) => req<ExportResult>('/api/export', post(fd)),
};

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
