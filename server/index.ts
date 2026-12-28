// Stateless server for the public app. It stores NOTHING about visitors on disk:
//  - projects, images and brand kits live in each visitor's own browser (IndexedDB)
//  - AI keys arrive with each request (headers), are used once, and are never saved or logged
//  - the server only does heavy work: AI relay, panorama blending and pixel-exact slicing
// Results are held in memory for a few minutes so the browser can download them, then dropped.
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { ROOT, config } from './config.ts';
import { buildZip, sliceCanvas } from './imaging/slicer.ts';
import { AiError, testClaude } from './ai/claude.ts';
import { textConfigured } from './ai/llm.ts';
import { textProviderId, userAiMiddleware } from './ai/context.ts';
import { listOpenAiModels } from './ai/openaiHttp.ts';
import { analyzeComposition, buildAnalysisImages, planDesign } from './ai/design.ts';
import { localPlan } from './ai/localplan.ts';
import { buildDoc, generatePanorama, prepReferences, regenerateRegion } from './ai/generate.ts';
import { imageProvider, isMock } from './ai/providers/index.ts';
import { ProviderError } from './ai/providers/types.ts';
import { MAX_SLIDES, MIN_SLIDES, SLIDE_W, SLIDE_H, emptyBrief, slideFileName } from '../shared/types.ts';
import type { AssetMeta, Brief, Layer } from '../shared/types.ts';

const app = express();
app.disable('x-powered-by');
if (config.trustProxy) app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use('/api', userAiMiddleware);
// Never let a browser or proxy cache anything that came with someone's key.
app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 60 * 1024 * 1024, files: 70 } });
const bigUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 400 * 1024 * 1024, files: 40 } });

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => fn(req, res).catch(next);
const bad = (msg: string) => Object.assign(new Error(msg), { status: 400 });
const rid = () => randomBytes(16).toString('hex');
const clampSlides = (n: unknown) => {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(MAX_SLIDES, Math.max(MIN_SLIDES, v)) : 5;
};

/** Export size cap so the server never runs out of memory (raw RGBA is 4 bytes / pixel). */
export const MAX_EXPORT_PIXELS = 100_000_000;

// ---------------- Abuse protection ----------------
function limiter(max: number, windowMs = 60_000) {
  const hits = new Map<string, { n: number; t: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > windowMs) hits.delete(k);
    const key = req.ip || 'unknown';
    const h = hits.get(key);
    if (!h || now - h.t > windowMs) hits.set(key, { n: 1, t: now });
    else if (++h.n > max) { res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' }); return; }
    next();
  };
}
const aiLimit = limiter(30);
const exportLimit = limiter(12);

// ---------------- Status / key tests ----------------
app.get('/api/status', (_req, res) => {
  res.json({ ok: true, mock: isMock(), limits: { minSlides: MIN_SLIDES, maxSlides: MAX_SLIDES, maxExportPixels: MAX_EXPORT_PIXELS } });
});
/** Checks the visitor's OpenAI key and returns the models it can use. */
app.post('/api/test/openai', aiLimit, wrap(async (_req, res) => res.json(await listOpenAiModels())));
app.post('/api/test/claude', aiLimit, wrap(async (_req, res) => res.json(await testClaude())));

/** Converts an image the browser cannot decode (HEIC, TIFF...) to PNG. Nothing is kept. */
app.post('/api/convert', aiLimit, upload.single('file'), wrap(async (req, res) => {
  if (!req.file) throw bad('No file uploaded');
  try {
    const png = await sharp(req.file.buffer, { limitInputPixels: 400_000_000 }).rotate().png().toBuffer();
    res.type('image/png').send(png);
  } catch {
    throw bad('That file is not an image the app can read.');
  }
}));

// ---------------- Background jobs (long AI calls) ----------------
interface JobAsset { mime: string; buf: Buffer }
interface Job {
  id: string; ip: string; status: 'running' | 'done' | 'error'; progress: string[];
  result?: unknown; error?: { code: string; message: string; detail?: string }; assets: Map<string, JobAsset>;
}
const jobs = new Map<string, Job>();
function startJob(ip: string, run: (progress: (m: string) => void, job: Job) => Promise<unknown>): Job {
  const running = [...jobs.values()].filter((j) => j.ip === ip && j.status === 'running').length;
  if (running >= 3) throw Object.assign(new Error('You already have 3 AI tasks running. Wait for one to finish.'), { status: 429 });
  const job: Job = { id: rid(), ip, status: 'running', progress: [], assets: new Map() };
  jobs.set(job.id, job);
  const progress = (m: string) => { job.progress.push(m); };
  run(progress, job).then(
    (result) => { job.result = result; job.status = 'done'; },
    (err) => {
      job.status = 'error';
      job.error = { code: err?.code || 'error', message: err?.message || 'Something went wrong.', detail: err?.detail };
      console.error(`[job] failed (${err?.code || 'error'})`); // details may echo user input: keep logs minimal
    },
  );
  setTimeout(() => jobs.delete(job.id), 20 * 60 * 1000).unref();
  return job;
}
const jobFor = (req: Request) => {
  const j = jobs.get(String(req.params.id));
  return j; // the job id is a 128-bit secret known only to the visitor who started it
};
app.get('/api/jobs/:id', (req, res) => {
  const job = jobFor(req);
  if (!job) return res.status(404).json({ error: 'Job not found (it may have expired or the app restarted).' });
  res.json({ id: job.id, status: job.status, progress: job.progress, result: job.result, error: job.error });
});
app.get('/api/jobs/:id/assets/:aid', (req, res) => {
  const a = jobFor(req)?.assets.get(String(req.params.aid));
  if (!a) return res.status(404).end();
  res.type(a.mime).send(a.buf);
});

const jobAssetMeta = async (job: Job, buf: Buffer, name: string): Promise<AssetMeta> => {
  const id = `a_${rid().slice(0, 16)}`;
  const m = await sharp(buf, { limitInputPixels: 400_000_000 }).metadata();
  job.assets.set(id, { mime: 'image/png', buf });
  return { id, mime: 'image/png', width: m.width ?? 0, height: m.height ?? 0, kind: 'generated', createdAt: new Date().toISOString(), name };
};

// ---------------- AI: generate a full design ----------------
// multipart: brief (JSON), slideCount, refs[] (files), logo (file), logoW, logoH
app.post('/api/ai/generate', aiLimit, upload.fields([{ name: 'refs', maxCount: 8 }, { name: 'logo', maxCount: 1 }]), wrap(async (req, res) => {
  const files = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
  const brief: Brief = { ...emptyBrief(), ...JSON.parse(String(req.body?.brief || '{}')) };
  const slideCount = clampSlides(req.body?.slideCount);
  const references = (files.refs ?? []).map((f) => f.buffer);
  const logoFile = files.logo?.[0];
  const logo = logoFile ? { id: brief.logoAssetId, width: Number(req.body?.logoW) || 400, height: Number(req.body?.logoH) || 200 } : null;
  const job = startJob(req.ip || 'unknown', async (progress, j) => {
    const provider = brief.imagesEnabled ? imageProvider() : null;
    let plan;
    let planModel = 'built-in planner';
    if (textConfigured()) {
      progress(`${textProviderId() === 'claude' ? 'Claude' : 'ChatGPT'} is designing the overall concept, layout and story…`);
      const r = await planDesign(brief, slideCount, references, Boolean(logo), Boolean(provider));
      plan = r.plan;
      planModel = r.model;
    } else {
      progress('No text AI configured - using the built-in layout planner.');
      plan = localPlan(brief, slideCount);
    }
    const assets: AssetMeta[] = [];
    let panoramaId = '';
    if (provider) {
      const refsPng = await prepReferences(references);
      const pano = await generatePanorama(provider, plan, brief.style, slideCount, refsPng, progress);
      const meta = await jobAssetMeta(j, pano, `${plan.title} panorama`);
      assets.push(meta);
      panoramaId = meta.id;
    } else if (brief.imagesEnabled) {
      progress('No image AI key added - building a graphic design without AI imagery.');
    }
    progress('Assembling editable layers…');
    const doc = buildDoc(plan, slideCount, panoramaId, logo);
    return { doc, plan, planModel, imageModel: provider ? `${provider.label} (${provider.model})` : '', assets };
  });
  res.json({ jobId: job.id });
}));

// ---------------- AI: regenerate a selected area of an image ----------------
// multipart: image (file), region (JSON), prompt, style
app.post('/api/ai/regenerate-region', aiLimit, upload.single('image'), wrap(async (req, res) => {
  const provider = imageProvider();
  if (!provider) throw bad('Add your OpenAI API key in AI settings to use AI regeneration.');
  const region = JSON.parse(String(req.body?.region || 'null'));
  const prompt = String(req.body?.prompt || '').slice(0, 2000);
  if (!req.file || !region || !prompt) throw bad('image, region and prompt are required');
  const src = req.file.buffer;
  const style = String(req.body?.style || '').slice(0, 80);
  const job = startJob(req.ip || 'unknown', async (progress, j) => {
    progress('Repainting the selected area with matching light and style…');
    const out = await regenerateRegion(provider, src, region, prompt, style);
    return { asset: await jobAssetMeta(j, out, 'Regenerated image') };
  });
  res.json({ jobId: job.id });
}));

// ---------------- AI: composition analysis ----------------
app.post('/api/ai/analyze', aiLimit, upload.single('preview'), wrap(async (req, res) => {
  if (!textConfigured()) throw Object.assign(new Error('Add your OpenAI or Anthropic key in AI settings for the AI review. The built-in checks still run.'), { status: 400, code: 'no_key' });
  if (!req.file) throw bad('Missing preview image');
  const layers: Layer[] = JSON.parse(String(req.body?.layers || '[]'));
  const slideCount = clampSlides(req.body?.slideCount);
  const preview = req.file.buffer;
  const job = startJob(req.ip || 'unknown', async (progress) => {
    progress('Preparing slide and seam previews…');
    const { slides, seams } = await buildAnalysisImages(preview, slideCount);
    progress(`${textProviderId() === 'claude' ? 'Claude' : 'ChatGPT'} is reviewing ${slides.length} slides and ${seams.length} transitions…`);
    const a = await analyzeComposition(slides, seams, layers, slideCount);
    return { createdAt: new Date().toISOString(), ...a };
  });
  res.json({ jobId: job.id });
}));

// ---------------- Export: slice + quality control ----------------
const exportsStore = new Map<string, { files: Map<string, Buffer>; t: number }>();
let exportsRunning = 0;

app.post('/api/export', exportLimit, bigUpload.array('chunks', 40), wrap(async (req, res) => {
  if (exportsRunning >= 2) throw Object.assign(new Error('The server is busy slicing other exports. Try again in a few seconds.'), { status: 503 });
  exportsRunning++;
  try {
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

    const projectName = String(o.projectName || 'Carousel').slice(0, 80);
    const result = await sliceCanvas(full, {
      slideCount, slideW, slideH, format: o.format === 'jpg' ? 'jpg' : 'png',
      jpgQuality: Number(o.jpgQuality) || 95, projectName,
    });
    if (!result.qc.ok) return res.json({ ok: false, qc: result.qc });

    const id = rid();
    const zipName = `${slideFileName(projectName, 0, 'png').replace(/_Slide_01\.\w+$/, '')}_Carousel.zip`;
    const store = new Map<string, Buffer>();
    for (const s of result.slides) store.set(s.name, s.buffer);
    store.set(result.panorama.name, result.panorama.buffer);
    store.set(zipName, await buildZip(result, Boolean(o.includePanorama)));
    exportsStore.set(id, { files: store, t: Date.now() });
    while (exportsStore.size > 4) exportsStore.delete(exportsStore.keys().next().value as string);
    setTimeout(() => exportsStore.delete(id), 15 * 60 * 1000).unref();

    const url = (n: string) => `/files/exports/${id}/${encodeURIComponent(n)}`;
    res.json({
      ok: true,
      qc: result.qc,
      slides: result.slides.map((s) => ({ name: s.name, url: url(s.name), width: s.width, height: s.height, bytes: s.buffer.length })),
      panorama: { name: result.panorama.name, url: url(result.panorama.name), width: result.panorama.width, height: result.panorama.height, bytes: result.panorama.buffer.length },
      zip: { name: zipName, url: url(zipName) },
    });
  } finally { exportsRunning--; }
}));
app.get('/files/exports/:job/:name', (req, res) => {
  const buf = exportsStore.get(String(req.params.job))?.files.get(path.basename(String(req.params.name)));
  if (!buf) return res.status(404).send('This download has expired. Export again.');
  const name = path.basename(String(req.params.name));
  res.setHeader('Cache-Control', 'no-store');
  res.type(path.extname(name));
  if (req.query.dl) res.attachment(name);
  res.send(buf);
});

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
  if (status >= 500) console.error('[server]', err?.message || err);
  res.status(status).json({ error: err?.code === 'LIMIT_FILE_SIZE' ? 'That file is too large.' : err?.message || 'Server error', code: err?.code, detail: err?.detail });
});

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(ROOT, 'server', 'index.ts')) {
  app.listen(config.port, config.host, () => {
    console.log(`Carousel Studio running at http://localhost:${config.port}`);
    console.log('Visitors bring their own OpenAI / Anthropic keys. The server stores no keys and no user data.');
  });
}

export { app };
