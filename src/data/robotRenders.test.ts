import { existsSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import catalogue from './exerciseCatalogue.json';
import { findDemo } from './exerciseDemos';
import { ROBOT_RENDER_KEYS } from './robotRenders';
import sharp from 'sharp';
import { heroDemo, robotSrc, robotStudioSrc } from '@/ui/demoPicture';

const PUBLIC = fileURLToPath(new URL('../../public', import.meta.url));
const catalogueSlugs = new Set((catalogue as { slug: string }[]).map((e) => e.slug));

describe('robot renders', () => {
  it('lists exactly the files under public/robots (run scripts/robot-renders.mjs after a change)', () => {
    const files = [
      ...readdirSync(`${PUBLIC}/robots`).filter((f) => f.endsWith('.webp')).map((f) => `/robots/${f}`),
      ...readdirSync(`${PUBLIC}/robots/cat`).filter((f) => f.endsWith('.webp')).map((f) => `/robots/cat/${f}`),
    ].sort();
    expect(ROBOT_RENDER_KEYS.map((k) => robotSrc(k)).sort()).toEqual(files);
  });

  it('names only demo keys the app carries', () => {
    for (const key of ROBOT_RENDER_KEYS) {
      if (key.startsWith('cat:')) expect(catalogueSlugs.has(key.slice(4)), key).toBe(true);
      else expect(findDemo(key), key).toBeDefined();
    }
  });

  it('keeps every render small enough to bundle', () => {
    for (const key of ROBOT_RENDER_KEYS) {
      const file = `${PUBLIC}${robotSrc(key)}`;
      expect(existsSync(file), file).toBe(true);
      expect(statSync(file).size, file).toBeLessThan(48 * 1024);
    }
  });

  // The silver studio draws the cut-outs; a render added without running scripts/robot-studio.mjs
  // would show as a black box on silver.
  it('has a cut-out of every render, the same size, clear where the backdrop was', async () => {
    for (const key of ROBOT_RENDER_KEYS) {
      const file = `${PUBLIC}${robotStudioSrc(key)}`;
      expect(existsSync(file), file).toBe(true);
      expect(statSync(file).size, file).toBeLessThan(48 * 1024);
      const [cut, render] = await Promise.all([sharp(file).metadata(), sharp(`${PUBLIC}${robotSrc(key)}`).metadata()]);
      expect([cut.width, cut.height, cut.hasAlpha], file).toEqual([render.width, render.height, true]);
      const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      // A corner is backdrop; somewhere is solid figure.
      expect(data[3], file).toBe(0);
      let solid = 0;
      for (let i = 3; i < data.length; i += info.channels) solid = Math.max(solid, data[i]!);
      expect(solid, file).toBe(255);
    }
  });

  it('has no render for a key without one, or no key', () => {
    expect(robotSrc(undefined)).toBeUndefined();
    expect(robotSrc('cat:not-a-real-entry')).toBeUndefined();
  });
});

describe('heroDemo', () => {
  it('prefers the first key with a render, else the first key', () => {
    const withRender = ROBOT_RENDER_KEYS[0];
    expect(heroDemo(['no-such-demo', withRender])).toBe(withRender);
    expect(heroDemo(['no-such-demo', 'other'])).toBe('no-such-demo');
    expect(heroDemo([])).toBeUndefined();
  });
});
