// Everything a visitor creates lives in THEIR browser (IndexedDB): projects, images, brand kits.
// The server never stores any of it.
import JSZip from 'jszip';
import { emptyBrief, emptyDoc, newId, type AssetMeta, type BrandKit, type Brief, type CarouselDoc, type Project, type ProjectSummary } from '../../../shared/types';

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('carousel-studio', 1);
    r.onupgradeneeded = () => {
      for (const s of ['projects', 'assets', 'blobs', 'brands']) r.result.createObjectStore(s, { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(new Error('This browser blocked local storage, so projects cannot be saved. Leave private/incognito mode and try again.'));
  });
  return dbp;
}
async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('Storage is full. Delete old projects or back up and clear space.'));
  });
}
const getAll = <T>(s: string) => run<T[]>(s, 'readonly', (st) => st.getAll());

/** Ask the browser not to evict our data when disk space is low. */
export const requestPersistence = () => navigator.storage?.persist?.().catch(() => false);

// ---------------- Projects ----------------
export async function listProjects(): Promise<ProjectSummary[]> {
  const all = await getAll<Project>('projects');
  return all
    .map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, saved: p.saved, slideCount: p.doc.slideCount, thumbnail: p.thumbnail }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
export const getProject = (id: string) => run<Project | undefined>('projects', 'readonly', (s) => s.get(id));
export async function putProject(p: Project): Promise<Project> {
  p.updatedAt = new Date().toISOString();
  await run('projects', 'readwrite', (s) => s.put(p));
  return p;
}
export async function createProject(o: { name: string; slideCount: number; doc?: CarouselDoc; brief?: Partial<Brief> }): Promise<Project> {
  const now = new Date().toISOString();
  return putProject({
    id: newId('p'), name: (o.name || 'Untitled carousel').slice(0, 80), createdAt: now, updatedAt: now, saved: false,
    doc: o.doc ?? emptyDoc(o.slideCount), brief: { ...emptyBrief(), ...(o.brief ?? {}) }, thumbnail: '', lastAnalysis: null,
  });
}
export async function updateProject(id: string, patch: Partial<Project>): Promise<Project> {
  const old = await getProject(id);
  if (!old) throw new Error('Project not found');
  return putProject({ ...old, ...patch, id: old.id, createdAt: old.createdAt });
}
export async function duplicateProject(id: string): Promise<Project> {
  const old = await getProject(id);
  if (!old) throw new Error('Project not found');
  const now = new Date().toISOString();
  return putProject({ ...old, id: newId('p'), name: `${old.name} (copy)`, createdAt: now, updatedAt: now });
}
export const deleteProject = (id: string) => run('projects', 'readwrite', (s) => s.delete(id)).then(() => undefined);

// ---------------- Images ----------------
async function decodeSize(blob: Blob): Promise<{ width: number; height: number }> {
  const bmp = await createImageBitmap(blob);
  const size = { width: bmp.width, height: bmp.height };
  bmp.close();
  return size;
}

/** Saves an image. Formats the browser cannot decode (HEIC, TIFF...) are converted by the server (nothing kept there). */
export async function putAsset(file: Blob, kind: AssetMeta['kind'], name = '', convert?: (b: Blob) => Promise<Blob>): Promise<AssetMeta> {
  let blob = file;
  let size: { width: number; height: number };
  try { size = await decodeSize(blob); } catch {
    if (!convert) throw new Error('That file is not an image this browser can read.');
    blob = await convert(file);
    size = await decodeSize(blob);
  }
  return putAssetBlob(blob, size, kind, name);
}
export async function putAssetBlob(blob: Blob, size: { width: number; height: number }, kind: AssetMeta['kind'], name: string, id = newId('a')): Promise<AssetMeta> {
  const meta: AssetMeta = { id, mime: blob.type || 'image/png', width: size.width, height: size.height, kind, createdAt: new Date().toISOString(), name: name.slice(0, 120) };
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const t = d.transaction(['assets', 'blobs'], 'readwrite');
    t.objectStore('assets').put(meta);
    t.objectStore('blobs').put({ id, blob });
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('Storage is full. Delete old projects to free space.'));
  });
  return meta;
}
export async function getAssetBlob(id: string): Promise<Blob | null> {
  const r = await run<{ id: string; blob: Blob } | undefined>('blobs', 'readonly', (s) => s.get(id));
  return r?.blob ?? null;
}
export const getAssetMeta = (id: string) => run<AssetMeta | undefined>('assets', 'readonly', (s) => s.get(id));
export async function listAssets(kind?: string): Promise<AssetMeta[]> {
  const all = await getAll<AssetMeta>('assets');
  return all.filter((a) => !kind || a.kind === kind).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Removes images no project or brand kit uses any more (keeps anything from the last day). */
export async function collectGarbage() {
  const used = new Set<string>();
  for (const p of await getAll<Project>('projects')) {
    for (const l of p.doc.layers) if (l.type === 'image') used.add(l.assetId);
    for (const id of p.brief.referenceAssetIds) used.add(id);
    if (p.brief.logoAssetId) used.add(p.brief.logoAssetId);
  }
  for (const b of await getAll<BrandKit>('brands')) b.logoAssetIds.forEach((id) => used.add(id));
  const cutoff = new Date(Date.now() - 24 * 3600_000).toISOString();
  for (const a of await getAll<AssetMeta>('assets')) {
    if (used.has(a.id) || a.createdAt > cutoff) continue;
    await run('assets', 'readwrite', (s) => s.delete(a.id));
    await run('blobs', 'readwrite', (s) => s.delete(a.id));
  }
}

// ---------------- Brand kits ----------------
export const listBrands = async () => (await getAll<BrandKit>('brands')).sort((a, b) => a.name.localeCompare(b.name));
export async function saveBrand(b: Partial<BrandKit>): Promise<BrandKit> {
  const kit: BrandKit = {
    id: b.id || newId('b'), name: String(b.name || 'Brand kit').slice(0, 60),
    colors: (b.colors ?? []).filter((c) => /^#[0-9a-fA-F]{6}$/.test(c)).slice(0, 12),
    headingFont: b.headingFont || 'Playfair Display', bodyFont: b.bodyFont || 'Inter',
    logoAssetIds: (b.logoAssetIds ?? []).slice(0, 10), updatedAt: new Date().toISOString(),
  };
  await run('brands', 'readwrite', (s) => s.put(kit));
  return kit;
}
export const deleteBrand = (id: string) => run('brands', 'readwrite', (s) => s.delete(id)).then(() => undefined);

// ---------------- Backup / restore (browser storage can be cleared, so offer a file) ----------------
export async function makeBackup(): Promise<Blob> {
  const zip = new JSZip();
  const projects = await getAll<Project>('projects');
  const brands = await getAll<BrandKit>('brands');
  const assets = await getAll<AssetMeta>('assets');
  zip.file('data.json', JSON.stringify({ version: 1, projects, brands, assets }));
  for (const a of assets) { const b = await getAssetBlob(a.id); if (b) zip.file(`assets/${a.id}`, b); }
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
}
export async function restoreBackup(file: Blob): Promise<{ projects: number }> {
  const zip = await JSZip.loadAsync(file);
  const raw = await zip.file('data.json')?.async('string');
  if (!raw) throw new Error('That is not a Carousel Studio backup file.');
  const data = JSON.parse(raw) as { projects: Project[]; brands: BrandKit[]; assets: AssetMeta[] };
  for (const a of data.assets ?? []) {
    const f = zip.file(`assets/${a.id}`);
    if (!f) continue;
    const blob = new Blob([await f.async('arraybuffer')], { type: a.mime });
    await putAssetBlob(blob, { width: a.width, height: a.height }, a.kind, a.name, a.id);
  }
  for (const b of data.brands ?? []) await run('brands', 'readwrite', (s) => s.put(b));
  for (const p of data.projects ?? []) await run('projects', 'readwrite', (s) => s.put(p));
  return { projects: data.projects?.length ?? 0 };
}
