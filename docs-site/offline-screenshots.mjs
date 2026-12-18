import { readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

async function losslessWebp(png) {
  const image = sharp(png);
  const { depth, pages, hasProfile, orientation } = await image.metadata();
  if (depth !== 'uchar' || pages > 1 || hasProfile || orientation) return;

  const webp = await image.webp({ lossless: true }).toBuffer();
  if (webp.length >= png.length) return;

  // WebP can discard RGB values under fully transparent pixels even in lossless mode.
  const rgba = bytes => sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const before = await rgba(png);
  const after = await rgba(webp);
  if (before.info.width === after.info.width && before.info.height === after.info.height
    && before.data.equals(after.data)) return webp;
}

function updatePages(root, urls) {
  for (const name of readdirSync(root, { recursive: true })) {
    if (!name.endsWith('.html')) continue;
    const path = join(root, name);
    const html = readFileSync(path, 'utf8');
    const updated = html.replace(/(["'])(\/screenshots\/[^"'?#/]+\.png)(?=["'?#])/g,
      (match, quote, url) => urls.has(url) ? quote + urls.get(url) : match);
    if (updated !== html) writeFileSync(path, updated);
  }
}

async function compressScreenshots({ dir, logger }) {
  const root = fileURLToPath(dir);
  const screenshots = join(root, 'screenshots');
  const urls = new Map();
  let saved = 0;
  // Match the default libuv pool and keep only a few full-size RGBA pairs in memory.
  await Readable.from(readdirSync(screenshots)).forEach(async name => {
    if (!name.endsWith('.png')) return;
    const png = readFileSync(join(screenshots, name));
    const webp = await losslessWebp(png);
    if (!webp) return;
    const dest = name.replace(/\.png$/, '.webp');
    writeFileSync(join(screenshots, dest), webp, { flag: 'wx' });
    unlinkSync(join(screenshots, name));
    urls.set('/screenshots/' + name, '/screenshots/' + dest);
    saved += png.length - webp.length;
  }, { concurrency: 4 });
  updatePages(root, urls);
  logger.info(`Converted ${urls.size} screenshots to lossless WebP, saved ${saved} bytes`);
}

export const offlineScreenshots = {
  name: 'offline-screenshots',
  hooks: { 'astro:build:done': compressScreenshots },
};
