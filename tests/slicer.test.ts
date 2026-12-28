import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import JSZip from 'jszip';

// Test image provider (fake painter, no key, no cost) for every test run.
process.env.IMAGE_PROVIDER = 'mock';

const { sliceCanvas, buildZip } = await import('../server/imaging/slicer.ts');
const { app } = await import('../server/index.ts');
const { sliceRects, suggestSlideCount, slideFileName } = await import('../shared/types.ts');
const { chooseSize } = await import('../server/ai/providers/types.ts');

/** Random-noise canvas: every pixel distinct, so any misplaced pixel is detected. */
async function noiseCanvas(w: number, h: number): Promise<Buffer> {
  const data = Buffer.alloc(w * h * 3);
  let s = 12345;
  for (let i = 0; i < data.length; i++) { s = (s * 1103515245 + 12345) >>> 0; data[i] = s >>> 24; }
  return sharp(data, { raw: { width: w, height: h, channels: 3 } }).png({ compressionLevel: 1 }).toBuffer();
}

let server: ReturnType<typeof app.listen>;
let base = '';
before(async () => {
  await new Promise<void>((r) => { server = app.listen(0, '127.0.0.1', () => r()); });
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});
after(() => { server?.close(); });

test('slice rectangles are contiguous and exact', () => {
  const r = sliceRects(7);
  assert.equal(r.length, 7);
  r.forEach((s, i) => { assert.equal(s.x, i * 1080); assert.equal(s.w, 1080); assert.equal(s.h, 1920); });
  assert.equal(suggestSlideCount(5400, 1920), 5);
  assert.equal(suggestSlideCount(6000, 1920), 6);
  assert.equal(slideFileName('My Project!', 0, 'png'), 'My_Project_Slide_01.png');
});

test('5-slide PNG: every slide 1080x1920, lossless, reassembles exactly', async () => {
  const canvas = await noiseCanvas(5400, 1920);
  const res = await sliceCanvas(canvas, { slideCount: 5, slideW: 1080, slideH: 1920, format: 'png', jpgQuality: 95, projectName: 'Test' });
  assert.ok(res.qc.ok, JSON.stringify(res.qc.checks.filter((c) => !c.ok)));
  assert.equal(res.slides.length, 5);
  assert.deepEqual(res.slides.map((s) => s.name), [1, 2, 3, 4, 5].map((i) => `Test_Slide_0${i}.png`));
  // Independent re-check: put the slices side by side and compare with the source.
  const joined = await sharp({ create: { width: 5400, height: 1920, channels: 3, background: '#000' } })
    .composite(res.slides.map((s, i) => ({ input: s.buffer, left: i * 1080, top: 0 }))).removeAlpha().raw().toBuffer();
  const orig = await sharp(canvas).raw().toBuffer();
  assert.ok(joined.equals(orig), 'reassembled canvas differs from original');
  const zip = await JSZip.loadAsync(await buildZip(res, true));
  assert.deepEqual(Object.keys(zip.files).sort(), ['Test_Full_Carousel.png', 'Test_Slide_01.png', 'Test_Slide_02.png', 'Test_Slide_03.png', 'Test_Slide_04.png', 'Test_Slide_05.png', 'quality-check.txt']);
});

test('JPG export passes QC within compression tolerance', async () => {
  // Smooth image (realistic for JPG).
  const canvas = await sharp({ create: { width: 3240, height: 1920, channels: 3, background: '#3366aa' } }).png().toBuffer();
  const res = await sliceCanvas(canvas, { slideCount: 3, slideW: 1080, slideH: 1920, format: 'jpg', jpgQuality: 92, projectName: 'J' });
  assert.ok(res.qc.ok);
  assert.equal(res.slides[2].name, 'J_Slide_03.jpg');
  const m = await sharp(res.slides[0].buffer).metadata();
  assert.equal(m.format, 'jpeg');
});

test('wrong canvas size is rejected, never stretched', async () => {
  const canvas = await noiseCanvas(5000, 1920);
  const res = await sliceCanvas(canvas, { slideCount: 5, slideW: 1080, slideH: 1920, format: 'png', jpgQuality: 95, projectName: 'X' });
  assert.equal(res.qc.ok, false);
  assert.equal(res.slides.length, 0);
  assert.equal(res.qc.checks[0].id, 'proportions');
});

test('higher resolution (1440x2560) slices exactly', async () => {
  const canvas = await noiseCanvas(2880, 2560);
  const res = await sliceCanvas(canvas, { slideCount: 2, slideW: 1440, slideH: 2560, format: 'png', jpgQuality: 95, projectName: 'Hi' });
  assert.ok(res.qc.ok);
  assert.equal(res.slides[1].width, 1440);
});

test('export API joins rendered chunks and serves files + ZIP', async () => {
  const canvas = await noiseCanvas(4320, 1920);
  // Two chunks of two slides, like the browser sends for wide canvases.
  const c1 = await sharp(canvas).extract({ left: 0, top: 0, width: 2160, height: 1920 }).png().toBuffer();
  const c2 = await sharp(canvas).extract({ left: 2160, top: 0, width: 2160, height: 1920 }).png().toBuffer();
  const fd = new FormData();
  fd.append('chunks', new Blob([new Uint8Array(c1)], { type: 'image/png' }), 'c1.png');
  fd.append('chunks', new Blob([new Uint8Array(c2)], { type: 'image/png' }), 'c2.png');
  fd.append('offsets', JSON.stringify([0, 2160]));
  fd.append('options', JSON.stringify({ slideCount: 4, slideW: 1080, slideH: 1920, format: 'png', projectName: 'Api Test', includePanorama: true }));
  const r = await fetch(`${base}/api/export`, { method: 'POST', body: fd });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.ok(j.ok, JSON.stringify(j.qc));
  assert.equal(j.slides.length, 4);
  const s3 = Buffer.from(await (await fetch(base + j.slides[2].url)).arrayBuffer());
  const want = await sharp(canvas).extract({ left: 2160, top: 0, width: 1080, height: 1920 }).raw().toBuffer();
  assert.ok((await sharp(s3).raw().toBuffer()).equals(want), 'slide 3 differs from its canvas region');
  const zr = await fetch(`${base}${j.zip.url}?dl=1`);
  assert.match(zr.headers.get('content-disposition') || '', /attachment/);
  const zip = await JSZip.loadAsync(Buffer.from(await zr.arrayBuffer()));
  assert.ok(zip.file('Api_Test_Slide_04.png'));
});

test('generation size chooser respects provider limits', () => {
  const lim = { custom: true, multiple: 16, maxEdge: 3840, minPixels: 655_360, maxPixels: 8_294_400, maxRatio: 3, fixedSizes: [[1536, 1024]] as [number, number][] };
  for (const ratio of [0.5625, 1.125, 2.8125, 3]) {
    const [w, h] = chooseSize(lim, ratio);
    assert.ok(w % 16 === 0 && h % 16 === 0 && w <= 3840 && h <= 3840 && w * h <= 8_294_400 && w * h >= 655_360, `${ratio}: ${w}x${h}`);
    assert.ok(Math.abs(w / h - ratio) / ratio < 0.02, `${ratio}: ${w}x${h}`);
  }
});

test('AI generate pipeline (test provider, no text AI) builds a seamless doc and returns the image as a job asset', async () => {
  for (const slideCount of [5, 8]) { // 5 = single pass, 8 = tiled out-painting
    const fd = new FormData();
    fd.append('slideCount', String(slideCount));
    fd.append('brief', JSON.stringify({ prompt: 'city skyline at dusk', style: 'Cinematic', headlines: ['Hello', 'World'], imagesEnabled: true }));
    const r = await fetch(`${base}/api/ai/generate`, { method: 'POST', body: fd });
    const { jobId } = await r.json();
    let job: any;
    for (let i = 0; i < 200; i++) {
      job = await (await fetch(`${base}/api/jobs/${jobId}`)).json();
      if (job.status !== 'running') break;
      await new Promise((res) => setTimeout(res, 100));
    }
    assert.equal(job.status, 'done', JSON.stringify(job.error));
    const doc = job.result.doc;
    assert.equal(doc.slideCount, slideCount);
    const bg = doc.layers.find((l: any) => l.type === 'image' && l.role === 'background');
    assert.ok(bg, 'panorama layer missing');
    assert.equal(bg.w, slideCount * 1080);
    const a = job.result.assets.find((m: any) => m.id === bg.assetId);
    assert.equal(a.width, slideCount * 1080);
    assert.equal(a.height, 1920);
    const img = Buffer.from(await (await fetch(`${base}/api/jobs/${jobId}/assets/${bg.assetId}`)).arrayBuffer());
    const m = await sharp(img).metadata();
    assert.deepEqual([m.width, m.height], [slideCount * 1080, 1920]);
    assert.equal(doc.layers.filter((l: any) => l.type === 'text').length, 2);
  }
});

test('the server holds no keys: AI endpoints refuse without the visitor key, nothing is cached or stored', async () => {
  const r = await fetch(`${base}/api/test/openai`, { method: 'POST' });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /OpenAI API key/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  const c = await fetch(`${base}/api/test/claude`, { method: 'POST' });
  assert.equal(c.status, 400);
  const fd = new FormData();
  fd.append('preview', new Blob([new Uint8Array(await noiseCanvas(540, 960))]), 'p.png');
  fd.append('layers', '[]');
  fd.append('slideCount', '1');
  const a = await fetch(`${base}/api/ai/analyze`, { method: 'POST', body: fd });
  assert.equal(a.status, 400);
  assert.match((await a.json()).error, /key/i);
  // Per-server project / asset storage no longer exists.
  const p = await fetch(`${base}/api/projects`);
  assert.equal(p.headers.get('content-type')?.includes('application/json') && p.status === 200, false);
});

test('visitor key + models travel as per-request headers to OpenAI (fake OpenAI endpoint)', async () => {
  const http = await import('node:http');
  let seen = '';
  const fake = http.createServer((req, res) => {
    seen = String(req.headers.authorization);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data: [{ id: 'gpt-5.9' }, { id: 'gpt-image-2.6-sunburst' }, { id: 'gpt-4o-mini-tts' }, { id: 'text-embedding-3' }] }));
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', () => r()));
  const { config } = await import('../server/config.ts');
  const cfg = config as { openaiBaseUrl: string };
  const old = cfg.openaiBaseUrl;
  cfg.openaiBaseUrl = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
  try {
    const r = await fetch(`${base}/api/test/openai`, { method: 'POST', headers: { 'x-openai-key': 'sk-visitor-123' } });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    assert.equal(seen, 'Bearer sk-visitor-123');
    assert.deepEqual(j.text, ['gpt-5.9']);
    assert.deepEqual(j.image, ['gpt-image-2.6-sunburst']);
  } finally { cfg.openaiBaseUrl = old; fake.close(); }
});

test('chat planning through the visitor ChatGPT key uses their model and returns a plan (fake OpenAI endpoint)', async () => {
  const http = await import('node:http');
  let body: any = null;
  let auth = '';
  const plan = {
    title: 'Coast', concept: 'A road at sunset', panoramaPrompt: 'a road', slides: [{ slide: 1, scene: 's', purpose: 'p' }], palette: ['#112233', '#445566'],
    headingFont: 'Inter', bodyFont: 'Inter', textLayers: [], connectors: [], background: { angle: 90, colors: ['#112233', '#445566'] }, logoSlide: 0,
  };
  const fake = http.createServer((req, res) => {
    auth = String(req.headers.authorization);
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      body = JSON.parse(raw);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ model: 'gpt-5.9', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(plan) } }] }));
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', () => r()));
  const { config } = await import('../server/config.ts');
  const cfg = config as { openaiBaseUrl: string };
  const old = cfg.openaiBaseUrl;
  cfg.openaiBaseUrl = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
  try {
    const fd = new FormData();
    fd.append('slideCount', '3');
    fd.append('brief', JSON.stringify({ prompt: 'coast', style: 'Cinematic', headlines: [], imagesEnabled: false }));
    const r = await fetch(`${base}/api/ai/generate`, { method: 'POST', body: fd, headers: { 'x-openai-key': 'sk-visitor-9', 'x-openai-text-model': 'gpt-5.9' } });
    const { jobId } = await r.json();
    let job: any;
    for (let i = 0; i < 100; i++) { job = await (await fetch(`${base}/api/jobs/${jobId}`)).json(); if (job.status !== 'running') break; await new Promise((res) => setTimeout(res, 100)); }
    assert.equal(job.status, 'done', JSON.stringify(job.error));
    assert.equal(job.result.planModel, 'gpt-5.9');
    assert.equal(auth, 'Bearer sk-visitor-9');
    assert.equal(body.model, 'gpt-5.9');
    assert.equal(body.response_format.type, 'json_schema');
  } finally { cfg.openaiBaseUrl = old; fake.close(); }
});
