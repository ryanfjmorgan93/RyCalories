#!/usr/bin/env node
/**
 * Writes public/robots-studio/: every robot render under public/robots/ cut out of its black
 * backdrop, so it can stand in the silver studio (docs/DESIGN.md §3, the hybrid of December 2026).
 * Run by hand after adding a render, with scripts/robot-renders.mjs; the cut-outs are committed,
 * never built in CI (src/data/robotRenders.test.ts checks there is one for every render).
 *
 * The figure keeps its own shading. Only its alpha is new: anything brighter than near-black is
 * the figure, small gaps are closed so the satin's dark creases stay solid, and the dark smear of
 * floor under the feet (the bottom fifth, where only lit metal is kept) is dropped. The canvas
 * stays the render's own size, so a cut-out sits exactly where its render did.
 *
 * Usage: node scripts/robot-studio.mjs
 */
import { mkdirSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const SRC = fileURLToPath(new URL('../public/robots/', import.meta.url));
const OUT = fileURLToPath(new URL('../public/robots-studio/', import.meta.url));

/** Grows (max) or shrinks (min) a mask by `r` pixels in a square, one axis at a time. */
function morph(mask, w, h, r, pick) {
  const pass = (src, horizontal) => {
    const out = new Uint8Array(src.length);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = src[y * w + x];
        for (let d = -r; d <= r; d++) {
          const xx = horizontal ? x + d : x;
          const yy = horizontal ? y : y + d;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          v = pick(v, src[yy * w + xx]);
        }
        out[y * w + x] = v;
      }
    return out;
  };
  return pass(pass(mask, true), false);
}

async function cutOut(src, out) {
  const { data, info } = await sharp(src).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      mask[y * w + x] = lum > 14 && !(y >= h * 0.8 && lum < 70) ? 255 : 0;
    }
  // Closing (grow, then shrink) fills the creases without fattening the outline.
  mask = morph(morph(mask, w, h, 2, Math.max), w, h, 2, Math.min);
  // extractChannel: sharp hands a blurred one-channel image back as three, which would scramble the mask.
  const alpha = await sharp(Buffer.from(mask), { raw: { width: w, height: h, channels: 1 } }).blur(1.2).extractChannel(0).raw().toBuffer();
  if (alpha.length !== w * h) throw new Error(`${src}: the mask came back the wrong size`);
  await sharp(data, { raw: { width: w, height: h, channels: 3 } })
    .joinChannel(alpha, { raw: { width: w, height: h, channels: 1 } })
    .webp({ quality: 88, alphaQuality: 90 })
    .toFile(out);
}

for (const sub of ['', 'cat/']) {
  mkdirSync(OUT + sub, { recursive: true });
  for (const f of readdirSync(SRC + sub).filter((n) => n.endsWith('.webp'))) await cutOut(SRC + sub + f, OUT + sub + f);
}
