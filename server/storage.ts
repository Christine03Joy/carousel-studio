// File-based storage: data/projects/*.json, data/assets/*, data/brands/*.json, data/exports/<job>/
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { config } from './config.ts';
import type { AssetMeta, BrandKit, Project, ProjectSummary } from '../shared/types.ts';
import { newId } from '../shared/types.ts';

export const dirs = {
  projects: path.join(config.dataDir, 'projects'),
  assets: path.join(config.dataDir, 'assets'),
  brands: path.join(config.dataDir, 'brands'),
  exports: path.join(config.dataDir, 'exports'),
};
for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });

const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
export function assertId(id: string): string {
  if (!SAFE_ID.test(id)) throw Object.assign(new Error('Invalid id'), { status: 400 });
  return id;
}

async function writeJson(file: string, data: unknown) {
  const tmp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data));
  await fsp.rename(tmp, file);
}
async function readJson<T>(file: string): Promise<T | null> {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')) as T; } catch { return null; }
}

// ---------- Projects ----------
export async function listProjects(): Promise<ProjectSummary[]> {
  const files = (await fsp.readdir(dirs.projects)).filter((f) => f.endsWith('.json'));
  const out: ProjectSummary[] = [];
  for (const f of files) {
    const p = await readJson<Project>(path.join(dirs.projects, f));
    if (p) out.push({ id: p.id, name: p.name, updatedAt: p.updatedAt, saved: p.saved, slideCount: p.doc.slideCount, thumbnail: p.thumbnail });
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
export const getProject = (id: string) => readJson<Project>(path.join(dirs.projects, `${assertId(id)}.json`));
export async function saveProject(p: Project): Promise<Project> {
  assertId(p.id);
  p.updatedAt = new Date().toISOString();
  await writeJson(path.join(dirs.projects, `${p.id}.json`), p);
  return p;
}
export async function deleteProject(id: string) {
  await fsp.rm(path.join(dirs.projects, `${assertId(id)}.json`), { force: true });
}

// ---------- Assets ----------
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** Stores an image. Anything that is not PNG/JPEG/WebP is converted to PNG. Never resized. */
export async function saveAsset(buf: Buffer, kind: AssetMeta['kind'], name = ''): Promise<AssetMeta> {
  const meta = await sharp(buf, { limitInputPixels: 400_000_000 }).metadata();
  const known: Record<string, string> = { png: 'image/png', jpeg: 'image/jpeg', webp: 'image/webp' };
  let mime = known[meta.format ?? ''] ?? '';
  let data = buf; // keep original bytes - no recompression
  if (!mime || (meta.orientation ?? 1) > 1) {
    // Unsupported format or rotated photo: apply EXIF orientation and store losslessly as PNG.
    data = await sharp(buf, { limitInputPixels: 400_000_000 }).rotate().png().toBuffer();
    mime = 'image/png';
  }
  const info = await sharp(data, { limitInputPixels: 400_000_000 }).metadata();
  const a: AssetMeta = {
    id: newId('a'),
    mime,
    width: info.width ?? 0,
    height: info.height ?? 0,
    kind,
    createdAt: new Date().toISOString(),
    name: name.slice(0, 120),
  };
  await fsp.writeFile(path.join(dirs.assets, `${a.id}.${EXT[mime]}`), data);
  await writeJson(path.join(dirs.assets, `${a.id}.json`), a);
  return a;
}
export const getAssetMeta = (id: string) => readJson<AssetMeta>(path.join(dirs.assets, `${assertId(id)}.json`));
export async function assetPath(id: string): Promise<string | null> {
  const m = await getAssetMeta(id);
  return m ? path.join(dirs.assets, `${m.id}.${EXT[m.mime]}`) : null;
}
export async function readAsset(id: string): Promise<Buffer> {
  const p = await assetPath(id);
  if (!p) throw Object.assign(new Error('Image not found'), { status: 404 });
  return fsp.readFile(p);
}
export async function listAssets(kind?: string): Promise<AssetMeta[]> {
  const files = (await fsp.readdir(dirs.assets)).filter((f) => f.endsWith('.json'));
  const out: AssetMeta[] = [];
  for (const f of files) {
    const a = await readJson<AssetMeta>(path.join(dirs.assets, f));
    if (a && (!kind || a.kind === kind)) out.push(a);
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// ---------- Brand kits ----------
export async function listBrands(): Promise<BrandKit[]> {
  const files = (await fsp.readdir(dirs.brands)).filter((f) => f.endsWith('.json'));
  const out: BrandKit[] = [];
  for (const f of files) { const b = await readJson<BrandKit>(path.join(dirs.brands, f)); if (b) out.push(b); }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
export async function saveBrand(b: BrandKit) {
  assertId(b.id);
  b.updatedAt = new Date().toISOString();
  await writeJson(path.join(dirs.brands, `${b.id}.json`), b);
  return b;
}
export async function deleteBrand(id: string) {
  await fsp.rm(path.join(dirs.brands, `${assertId(id)}.json`), { force: true });
}
