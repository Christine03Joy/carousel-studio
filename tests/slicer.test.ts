import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import sharp from 'sharp';
import JSZip from 'jszip';

// Isolated data folder + test image provider for every test run.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'carousel-test-'));
process.env.IMAGE_PROVIDER = 'mock';
process.env.ANTHROPIC_API_KEY = '';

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
after(() => { server?.close(); fs.rmSync(process.env.DATA_DIR!, { recursive: true, force: true }); });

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

test('AI generate pipeline (test provider, no Claude) builds a seamless doc', async () => {
  for (const slideCount of [5, 8]) { // 5 = single pass, 8 = tiled out-painting
    const r = await fetch(`${base}/api/ai/generate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slideCount, brief: { prompt: 'city skyline at dusk', style: 'Cinematic', headlines: ['Hello', 'World'], imagesEnabled: true } }),
    });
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
    const meta = await (await fetch(`${base}/api/assets`)).json();
    const a = meta.find((m: any) => m.id === bg.assetId);
    assert.equal(a.width, slideCount * 1080);
    assert.equal(a.height, 1920);
    assert.equal(doc.layers.filter((l: any) => l.type === 'text').length, 2);
  }
});
