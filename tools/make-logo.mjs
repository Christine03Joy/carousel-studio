import sharp from 'sharp';
const src = process.argv[2];
// Turn dark ink into white (for the dark app UI) with alpha = how dark the pixel was; paper becomes transparent.
async function cut(left, top, width, height, out) {
  const { data, info } = await sharp(src).extract({ left, top, width, height }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const rgba = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0; i < info.width * info.height; i++) {
    const a = Math.max(0, Math.min(255, Math.round((175 - data[i]) * 255 / 110))); // ink ~60, paper ~235
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = 255;
    rgba[i * 4 + 3] = a;
  }
  await sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).trim({ threshold: 1 }).png().toFile(out);
  const m = await sharp(out).metadata();
  console.log(out, m.width, m.height);
}
await cut(215, 330, 255, 200, 'client/public/brand/cjp-mark.png');      // monogram only
await cut(30, 330, 627, 360, 'client/public/brand/cjp-logo.png');       // monogram + name
