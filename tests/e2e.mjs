// Real-browser walkthrough of the main workflow (needs Edge or Chrome).
// Uses the test image provider (no API keys, no cost). Run: node tests/e2e.mjs
// Screenshots go to tests/output/.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import JSZip from 'jszip';
import puppeteer from 'puppeteer-core';

const exe = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find((p) => fs.existsSync(p));
if (!exe) throw new Error('Needs Microsoft Edge or Google Chrome');

const out = path.resolve('tests/output');
fs.mkdirSync(out, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carousel-e2e-'));

// A 6-slide test panorama: sky gradient, sun, hills, a "person" marker.
const pano = path.join(dataDir, 'test-panorama.png');
const W = 6480, H = 1920;
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#1e3a8a"/><stop offset=".5" stop-color="#9d174d"/><stop offset="1" stop-color="#f59e0b"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#g)"/>
  <circle cx="2400" cy="900" r="300" fill="#fde68a"/>
  <path d="M0 1500 Q 1600 1200 3240 1500 T 6480 1450 V1920 H0 Z" fill="#14532d"/>
  <rect x="4200" y="1100" width="160" height="420" rx="70" fill="#111"/>
</svg>`)).png().toFile(pano);

const PORT = 5313;
const server = spawn(process.execPath, ['server/index.ts'], {
  env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, IMAGE_PROVIDER: 'mock', ANTHROPIC_API_KEY: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
server.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); };

let browser;
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${base}/api/status`)).ok) break; } catch {} await sleep(250); }
  browser = await puppeteer.launch({ executablePath: exe, headless: 'new', args: ['--no-first-run', '--window-size=1600,960'], defaultViewport: { width: 1600, height: 960 } });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.accept());
  const shot = (n) => page.screenshot({ path: path.join(out, `${n}.png`) });

  // 1. Dashboard
  await page.goto(base, { waitUntil: 'networkidle0' });
  await page.waitForSelector('::-p-text(Create new carousel)');
  await sleep(600);
  await shot('01-dashboard');
  check('Dashboard loads', true);

  // 2. Upload a panorama -> auto slide count
  const [chooser] = await Promise.all([page.waitForFileChooser(), page.click('::-p-text(Upload & slice a panorama)')]);
  await chooser.accept([pano]);
  await page.waitForSelector('::-p-text(fits)', { timeout: 15000 });
  const fitsText = await page.$eval('::-p-text(fits)', (el) => el.textContent);
  check('Upload suggests 6 slides for a 6480×1920 image', /6 slides/.test(fitsText), fitsText);
  await page.click("::-p-xpath(//button[normalize-space()='Create'])");
  await page.waitForSelector('canvas', { timeout: 15000 });
  await sleep(1500);
  await shot('02-workspace-upload');
  const pid = await page.evaluate(() => location.hash.slice(1));
  check('Workspace opens with project id in URL', /^p_/.test(pid), pid);

  // 3. Add a headline and push it across the slide 1|2 boundary -> check flags it -> accept fix
  await page.click('::-p-text(T Headline)');
  await sleep(300);
  const xInput = await page.$("::-p-xpath(//label[span[normalize-space()='X']]//input)");
  await xInput.focus();
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control');
  await xInput.type('700');
  await page.keyboard.press('Tab');
  await sleep(700);
  await page.click('::-p-text(Review)');
  await sleep(400); await shot('03a-review');
  await page.waitForSelector('::-p-text(is split between slides 1 and 2)', { timeout: 5000 });
  check('Live check flags headline split across slides 1|2', true);
  await shot('03-split-warning');
  await page.click('::-p-text(Accept)');
  await sleep(1500);
  const proj = await (await fetch(`${base}/api/projects/${pid}`)).json();
  const head = proj.doc.layers.find((l) => l.type === 'text');
  check('Accepting the fix moves the headline fully into one slide', head && (head.x + head.w <= 1080 || head.x >= 1080), head && `x=${Math.round(head.x)} w=${Math.round(head.w)}`);

  // 4. Swipe preview
  await page.click('::-p-text(Swipe preview)');
  await page.waitForSelector('img[alt="carousel"]', { timeout: 10000 });
  await page.click('::-p-text(Next →)');
  await sleep(700);
  await shot('04-swipe-preview');
  await page.keyboard.press('Escape');
  check('Swipe preview renders', true);

  // 5. Slide inspector
  const thumbs = await page.$$('button[title^="Inspect slide"]');
  check('Slide strip shows 6 slides', thumbs.length === 6, `${thumbs.length}`);
  await thumbs[2].click();
  await sleep(1200);
  await shot('05-slide-inspector');
  await page.keyboard.press('Escape');

  // 6. Export -> QC -> files
  await page.click('::-p-text(Export ⬇)');
  await page.waitForSelector('::-p-text(Export 6 slides)', { timeout: 10000 });
  await sleep(1200);
  await page.click('::-p-text(Export 6 slides)');
  await page.waitForSelector('::-p-text(Export ready)', { timeout: 120000 });
  await sleep(500);
  await shot('06-export-done');
  const zipHref = await page.$eval('a[href*=".zip"]', (a) => a.getAttribute('href'));
  const zip = await JSZip.loadAsync(Buffer.from(await (await fetch(base + zipHref)).arrayBuffer()));
  const slideFiles = Object.keys(zip.files).filter((n) => /_Slide_\d\d\.png$/.test(n)).sort();
  check('ZIP contains 6 correctly named slides', slideFiles.length === 6 && /_Slide_01\.png$/.test(slideFiles[0]), slideFiles.join(', '));
  let allSize = true;
  for (const n of slideFiles) { const m = await sharp(await zip.file(n).async('nodebuffer')).metadata(); if (m.width !== 1080 || m.height !== 1920) allSize = false; }
  check('Every exported slide is exactly 1080×1920', allSize);
  // The panorama was 6480 wide = exactly 6 slides: slide 3 must equal the source region (modulo the added headline on slide 1/2).
  const s4 = await sharp(await zip.file(slideFiles[3]).async('nodebuffer')).removeAlpha().raw().toBuffer();
  const ref4 = await sharp(pano).extract({ left: 3240, top: 0, width: 1080, height: 1920 }).removeAlpha().raw().toBuffer();
  let maxDiff = 0; for (let i = 0; i < s4.length; i++) maxDiff = Math.max(maxDiff, Math.abs(s4[i] - ref4[i]));
  check('Slide 4 matches the uploaded panorama region (no stretching/shift)', maxDiff <= 3, `max channel difference ${maxDiff}`);
  await page.click('::-p-text(Back to editor)');

  // 7. AI generate (test provider + built-in planner)
  await page.click('::-p-text(AI Create)');
  await page.type('textarea', 'A coastal road at sunset that flows through every slide');
  await page.click('::-p-text(Generate seamless carousel)');
  await page.waitForFunction(() => !document.body.innerText.includes('Designing…'), { timeout: 120000 });
  await sleep(1500);
  await shot('07-ai-generated');
  const proj2 = await (await fetch(`${base}/api/projects/${pid}`)).json();
  const bg = proj2.doc.layers.find((l) => l.type === 'image' && l.role === 'background');
  check('AI generation replaces the design with a full-width panorama layer', bg && bg.w === 6 * 1080, bg && `w=${bg.w}`);

  // 8. Dashboard shows the project with a thumbnail
  await page.click('::-p-text(Dashboard)');
  await page.waitForSelector('::-p-text(Recent projects)');
  await sleep(800);
  await shot('08-dashboard-after');
  const thumbsOk = await page.$$eval('img', (imgs) => imgs.some((i) => i.src.startsWith('data:image/jpeg')));
  check('Dashboard shows a project thumbnail', thumbsOk);

  check('No browser errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  console.error('E2E crashed:', e);
  results.push({ name: 'crash', ok: false });
} finally {
  await browser?.close();
  server.kill();
  await sleep(300);
  fs.rmSync(dataDir, { recursive: true, force: true });
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed. Screenshots: ${out}`);
process.exit(failed ? 1 : 0);
