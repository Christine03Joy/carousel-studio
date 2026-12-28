// Local server: projects, assets, AI (Claude + image provider), slicing/export.
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { ROOT, config } from './config.ts';
import * as store from './storage.ts';
import { buildZip, sliceCanvas } from './imaging/slicer.ts';
import { claudeConfigured, testClaude, AiError } from './ai/claude.ts';
import { analyzeComposition, buildAnalysisImages, planDesign } from './ai/design.ts';
import { localPlan } from './ai/localplan.ts';
import { buildDoc, generatePanorama, prepReferences, regenerateRegion } from './ai/generate.ts';
import { imageProvider, imageProviderStatus } from './ai/providers/index.ts';
import { ProviderError } from './ai/providers/types.ts';
import { MAX_SLIDES, MIN_SLIDES, SLIDE_W, SLIDE_H, emptyBrief, emptyDoc, newId } from '../shared/types.ts';
import type { Brief, CarouselDoc, Project, BrandKit, Layer } from '../shared/types.ts';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '25mb' }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 400 * 1024 * 1024, files: 64 } });

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);
const bad = (msg: string) => Object.assign(new Error(msg), { status: 400 });
const pid = (req: Request) => store.assertId(String(req.params.id));

/** Export size cap so the server never runs out of memory (raw RGBA is 4 bytes / pixel). */
export const MAX_EXPORT_PIXELS = 100_000_000;

// ---------------- Status ----------------
app.get('/api/status', (_req, res) => {
  res.json({
    ok: true,
    claude: { configured: claudeConfigured(), model: config.claudeModel },
    image: imageProviderStatus(),
    limits: { minSlides: MIN_SLIDES, maxSlides: MAX_SLIDES, maxExportPixels: MAX_EXPORT_PIXELS },
  });
});
app.post('/api/test/claude', wrap(async (_req, res) => res.json(await testClaude())));

// ---------------- Projects ----------------
app.get('/api/projects', wrap(async (_req, res) => res.json(await store.listProjects())));
app.post('/api/projects', wrap(async (req, res) => {
  const body = req.body ?? {};
  const n = clampSlides(body.slideCount ?? body.doc?.slideCount ?? 5);
  const now = new Date().toISOString();
  const p: Project = {
    id: newId('p'),
    name: String(body.name || 'Untitled carousel').slice(0, 80),
    createdAt: now,
    updatedAt: now,
    saved: false,
    doc: validDoc(body.doc) ?? emptyDoc(n),
    brief: { ...emptyBrief(), ...(body.brief ?? {}) },
    thumbnail: '',
    lastAnalysis: null,
  };
  res.json(await store.saveProject(p));
}));
app.get('/api/projects/:id', wrap(async (req, res) => {
  const p = await store.getProject(pid(req));
  if (!p) return res.status(404).json({ error: 'Project not found' });
  res.json(p);
}));
app.put('/api/projects/:id', wrap(async (req, res) => {
  const old = await store.getProject(pid(req));
  if (!old) return res.status(404).json({ error: 'Project not found' });
  const b = req.body ?? {};
  const doc = b.doc ? validDoc(b.doc) : old.doc;
  if (!doc) throw bad('Invalid design document');
  const p: Project = {
    ...old,
    name: typeof b.name === 'string' ? b.name.slice(0, 80) : old.name,
    saved: typeof b.saved === 'boolean' ? b.saved : old.saved,
    doc,
    brief: b.brief ? { ...emptyBrief(), ...b.brief } : old.brief,
    thumbnail: typeof b.thumbnail === 'string' && b.thumbnail.length < 2_000_000 ? b.thumbnail : old.thumbnail,
    lastAnalysis: b.lastAnalysis !== undefined ? b.lastAnalysis : old.lastAnalysis,
    ignoredChecks: Array.isArray(b.ignoredChecks) ? b.ignoredChecks.map(String).slice(0, 500) : old.ignoredChecks,
  };
  res.json(await store.saveProject(p));
}));
app.post('/api/projects/:id/duplicate', wrap(async (req, res) => {
  const old = await store.getProject(pid(req));
  if (!old) return res.status(404).json({ error: 'Project not found' });
  const now = new Date().toISOString();
  res.json(await store.saveProject({ ...old, id: newId('p'), name: `${old.name} (copy)`, createdAt: now, updatedAt: now }));
}));
app.delete('/api/projects/:id', wrap(async (req, res) => { await store.deleteProject(pid(req)); res.json({ ok: true }); }));

function clampSlides(n: unknown) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return 5;
  return Math.min(MAX_SLIDES, Math.max(MIN_SLIDES, v));
}
function validDoc(d: unknown): CarouselDoc | null {
  if (!d || typeof d !== 'object') return null;
  const doc = d as CarouselDoc;
  if (!Array.isArray(doc.layers) || !doc.background) return null;
  return { slideCount: clampSlides(doc.slideCount), background: doc.background, layers: doc.layers.slice(0, 500) };
}

// ---------------- Assets ----------------
app.post('/api/assets', upload.single('file'), wrap(async (req, res) => {
  if (!req.file) throw bad('No file uploaded');
  const kind = (['upload', 'logo', 'reference'] as const).find((k) => k === req.body?.kind) ?? 'upload';
  try {
    res.json(await store.saveAsset(req.file.buffer, kind, req.file.originalname));
  } catch {
    throw bad('That file is not an image the app can read (use PNG, JPG, WebP, GIF, TIFF, AVIF or HEIC).');
  }
}));
app.get('/api/assets', wrap(async (req, res) => res.json(await store.listAssets(req.query.kind ? String(req.query.kind) : undefined))));
app.get('/files/assets/:id', wrap(async (req, res) => {
  const id = String(req.params.id).replace(/\.[a-z]+$/, '');
  const p = await store.assetPath(store.assertId(id));
  if (!p) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(p);
}));

// ---------------- Brand kits ----------------
app.get('/api/brands', wrap(async (_req, res) => res.json(await store.listBrands())));
app.post('/api/brands', wrap(async (req, res) => res.json(await store.saveBrand(cleanBrand({ ...req.body, id: newId('b') })))));
app.put('/api/brands/:id', wrap(async (req, res) => res.json(await store.saveBrand(cleanBrand({ ...req.body, id: pid(req) })))));
app.delete('/api/brands/:id', wrap(async (req, res) => { await store.deleteBrand(pid(req)); res.json({ ok: true }); }));
function cleanBrand(b: Partial<BrandKit> & { id: string }): BrandKit {
  return {
    id: b.id,
    name: String(b.name || 'Brand kit').slice(0, 60),
    colors: (Array.isArray(b.colors) ? b.colors : []).filter((c) => /^#[0-9a-fA-F]{6}$/.test(c)).slice(0, 12),
    headingFont: String(b.headingFont || 'Playfair Display'),
    bodyFont: String(b.bodyFont || 'Inter'),
    logoAssetIds: (Array.isArray(b.logoAssetIds) ? b.logoAssetIds : []).filter((x) => /^[A-Za-z0-9_-]+$/.test(x)).slice(0, 10),
    updatedAt: '',
  };
}

// ---------------- Background jobs (long AI calls) ----------------
interface Job { id: string; status: 'running' | 'done' | 'error'; progress: string[]; result?: unknown; error?: { code: string; message: string; detail?: string } }
const jobs = new Map<string, Job>();
function startJob(run: (progress: (m: string) => void) => Promise<unknown>): Job {
  const job: Job = { id: newId('j'), status: 'running', progress: [] };
  jobs.set(job.id, job);
  const progress = (m: string) => { job.progress.push(m); console.log(`[job ${job.id}] ${m}`); };
  run(progress).then(
    (result) => { job.result = result; job.status = 'done'; },
    (err) => {
      job.status = 'error';
      job.error = { code: err?.code || 'error', message: err?.message || 'Something went wrong.', detail: err?.detail };
      console.error(`[job ${job.id}] failed:`, err?.detail || err?.message || err);
    },
  );
  setTimeout(() => jobs.delete(job.id), 60 * 60 * 1000).unref();
  return job;
}
app.get('/api/jobs/:id', (req, res) => {
  const job = jobs.get(String(req.params.id));
  if (!job) return res.status(404).json({ error: 'Job not found (the app may have restarted).' });
  res.json(job);
});

// ---------------- AI: generate a full design ----------------
app.post('/api/ai/generate', wrap(async (req, res) => {
  const brief: Brief = { ...emptyBrief(), ...(req.body?.brief ?? {}) };
  const slideCount = clampSlides(req.body?.slideCount);
  const job = startJob(async (progress) => {
    const refs = await Promise.all(brief.referenceAssetIds.slice(0, 8).map((id) => store.readAsset(id).catch(() => null)));
    const references = refs.filter((b): b is Buffer => Boolean(b));
    const logoMeta = brief.logoAssetId ? await store.getAssetMeta(brief.logoAssetId) : null;
    const provider = brief.imagesEnabled ? imageProvider() : null;
    let plan;
    let planModel = 'built-in planner';
    if (claudeConfigured()) {
      progress('Claude is designing the overall concept, layout and story…');
      const r = await planDesign(brief, slideCount, references, Boolean(logoMeta), Boolean(provider));
      plan = r.plan;
      planModel = r.model;
    } else {
      progress('Claude is not configured - using the built-in layout planner.');
      plan = localPlan(brief, slideCount);
    }
    let panoramaId = '';
    if (provider) {
      const refsPng = await prepReferences(references);
      const pano = await generatePanorama(provider, plan, brief.style, slideCount, refsPng, progress);
      panoramaId = (await store.saveAsset(pano, 'generated', `${plan.title} panorama`)).id;
    } else if (brief.imagesEnabled) {
      progress('No image provider configured - building a graphic design without AI imagery.');
    }
    progress('Assembling editable layers…');
    const doc = buildDoc(plan, slideCount, panoramaId, logoMeta ? { id: logoMeta.id, width: logoMeta.width, height: logoMeta.height } : null);
    return { doc, plan, planModel, imageModel: provider ? `${provider.label} (${provider.model})` : '' };
  });
  res.json({ jobId: job.id });
}));

// ---------------- AI: regenerate a selected area of an image layer ----------------
app.post('/api/ai/regenerate-region', wrap(async (req, res) => {
  const { assetId, region, prompt, style } = req.body ?? {};
  const provider = imageProvider();
  if (!provider) throw bad('No image provider is configured. Add OPENAI_API_KEY to the .env file to use AI regeneration.');
  if (!assetId || !region || !prompt) throw bad('assetId, region and prompt are required');
  const src = await store.readAsset(store.assertId(String(assetId)));
  const job = startJob(async (progress) => {
    progress('Repainting the selected area with matching light and style…');
    const out = await regenerateRegion(provider, src, region, String(prompt).slice(0, 2000), String(style || ''));
    return { asset: await store.saveAsset(out, 'generated', 'Regenerated image') };
  });
  res.json({ jobId: job.id });
}));

// ---------------- AI: composition analysis ----------------
app.post('/api/ai/analyze', upload.single('preview'), wrap(async (req, res) => {
  if (!claudeConfigured()) throw Object.assign(new Error('Claude is not configured. Add ANTHROPIC_API_KEY to the .env file for the AI review. The built-in checks still run.'), { status: 400, code: 'no_key' });
  if (!req.file) throw bad('Missing preview image');
  const layers: Layer[] = JSON.parse(String(req.body?.layers || '[]'));
  const slideCount = clampSlides(req.body?.slideCount);
  const preview = req.file.buffer;
  const job = startJob(async (progress) => {
    progress('Preparing slide and seam previews…');
    const { slides, seams } = await buildAnalysisImages(preview, slideCount);
    progress(`Claude is reviewing ${slides.length} slides and ${seams.length} transitions…`);
    const a = await analyzeComposition(slides, seams, layers, slideCount);
    return { createdAt: new Date().toISOString(), ...a };
  });
  res.json({ jobId: job.id });
}));

// ---------------- Export: slice + quality control ----------------
app.post('/api/export', upload.array('chunks', 64), wrap(async (req, res) => {
  const o = JSON.parse(String(req.body?.options || '{}'));
  const slideCount = clampSlides(o.slideCount);
  const slideW = Math.round(Number(o.slideW) || SLIDE_W);
  const slideH = Math.round(Number(o.slideH) || SLIDE_H);
  if (Math.abs(slideW / slideH - 9 / 16) > 1e-9) throw bad('Slide size must be exactly 9:16.');
  if (slideCount * slideW * slideH > MAX_EXPORT_PIXELS) throw bad('This resolution is too large for this many slides. Choose a smaller export size.');
  const files = (req.files as Express.Multer.File[]) ?? [];
  if (!files.length) throw bad('No canvas received');
  const offsets: number[] = JSON.parse(String(req.body?.offsets || '[0]'));
  const W = slideCount * slideW;

  // Join the rendered chunks (browsers cap canvas width) into one full canvas.
  let full: Buffer;
  if (files.length === 1 && offsets[0] === 0) {
    full = files[0].buffer;
  } else {
    const parts = [];
    for (let i = 0; i < files.length; i++) {
      const m = await sharp(files[i].buffer).metadata();
      if (m.height !== slideH || (m.width ?? 0) % slideW !== 0) throw bad(`Canvas part ${i + 1} has the wrong size (${m.width}×${m.height}).`);
      parts.push({ input: files[i].buffer, left: Math.round(offsets[i]), top: 0 });
    }
    full = await sharp({ create: { width: W, height: slideH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }, limitInputPixels: 400_000_000 })
      .composite(parts).png({ compressionLevel: 1 }).toBuffer();
  }

  const result = await sliceCanvas(full, {
    slideCount, slideW, slideH,
    format: o.format === 'jpg' ? 'jpg' : 'png',
    jpgQuality: Number(o.jpgQuality) || 95,
    projectName: String(o.projectName || 'Carousel'),
  });
  if (!result.qc.ok) return res.json({ ok: false, qc: result.qc });

  const jobId = newId('x');
  const dir = path.join(store.dirs.exports, jobId);
  await fsp.mkdir(dir, { recursive: true });
  for (const s of result.slides) await fsp.writeFile(path.join(dir, s.name), s.buffer);
  await fsp.writeFile(path.join(dir, result.panorama.name), result.panorama.buffer);
  const zipName = `${result.slides[0].name.replace(/_Slide_01\.\w+$/, '')}_Carousel.zip`;
  await fsp.writeFile(path.join(dir, zipName), await buildZip(result, Boolean(o.includePanorama)));
  const url = (n: string) => `/files/exports/${jobId}/${encodeURIComponent(n)}`;
  res.json({
    ok: true,
    qc: result.qc,
    slides: result.slides.map((s) => ({ name: s.name, url: url(s.name), width: s.width, height: s.height, bytes: s.buffer.length })),
    panorama: { name: result.panorama.name, url: url(result.panorama.name), width: result.panorama.width, height: result.panorama.height, bytes: result.panorama.buffer.length },
    zip: { name: zipName, url: url(zipName) },
  });
  cleanupExports().catch(() => {});
}));
app.get('/files/exports/:job/:name', wrap(async (req, res) => {
  const job = store.assertId(String(req.params.job));
  const name = path.basename(String(req.params.name));
  const file = path.join(store.dirs.exports, job, name);
  if (!fs.existsSync(file)) return res.status(404).end();
  if (req.query.dl) res.attachment(name);
  res.sendFile(file);
}));
async function cleanupExports() {
  // Keep the 30 most recent export folders.
  const names = await fsp.readdir(store.dirs.exports);
  const stats = await Promise.all(names.map(async (n) => ({ n, t: (await fsp.stat(path.join(store.dirs.exports, n))).mtimeMs })));
  for (const s of stats.sort((a, b) => b.t - a.t).slice(30)) await fsp.rm(path.join(store.dirs.exports, s.n), { recursive: true, force: true });
}

// ---------------- Frontend ----------------
const dist = path.join(ROOT, 'dist');
app.use(express.static(dist));
app.get(/^\/(?!api\/|files\/).*/, (_req, res) => {
  const index = path.join(dist, 'index.html');
  if (fs.existsSync(index)) res.sendFile(index);
  else res.status(503).send('The interface is not built yet. Run: npm run build');
});

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof AiError || err instanceof ProviderError ? err.status : err?.status || (err?.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err?.message || 'Server error', code: err?.code, detail: err?.detail });
});

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(ROOT, 'server', 'index.ts')) {
  app.listen(config.port, '127.0.0.1', () => {
    console.log(`Carousel Studio running at http://localhost:${config.port}`);
    console.log(`Claude: ${claudeConfigured() ? config.claudeModel : 'not configured'} | Images: ${imageProviderStatus().configured ? imageProviderStatus().label : 'not configured'}`);
  });
}

export { app };
