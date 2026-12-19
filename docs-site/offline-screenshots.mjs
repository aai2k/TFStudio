import { readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import sharp from 'sharp';

async function losslessWebp(source) {
  const image = sharp(source, { animated: true });
  const before = await image.metadata();
  if (before.depth !== 'uchar' || before.hasProfile || before.orientation) return;

  const webp = await image.webp({ lossless: true }).toBuffer();
  if (webp.length >= source.length) return;
  const after = await sharp(webp, { animated: true }).metadata();
  const fields = ['width', 'height', 'pages', 'pageHeight', 'loop', 'delay'];
  if (fields.some(key => !isDeepStrictEqual(before[key], after[key]))) return;

  // WebP can discard RGB values under fully transparent pixels even in lossless mode.
  // Compare small groups of frames so the longest animation needs no full RGBA copies.
  const count = before.pages ?? 1;
  for (let page = 0; page < count; page += 8) {
    const pages = Math.min(8, count - page);
    const rgba = bytes => sharp(bytes, { page, pages }).ensureAlpha().raw().toBuffer();
    if (!(await rgba(source)).equals(await rgba(webp))) return;
  }
  return webp;
}

function updatePages(root, urls) {
  for (const name of readdirSync(root, { recursive: true })) {
    if (!name.endsWith('.html')) continue;
    const path = join(root, name);
    const html = readFileSync(path, 'utf8');
    const updated = html.replace(/(["'])(\/[^"'?#]+\.(?:png|gif))(?=["'?#])/g,
      (match, quote, url) => urls.has(url) ? quote + urls.get(url) : match);
    if (updated !== html) writeFileSync(path, updated);
  }
}

async function compressScreenshots({ dir, logger }) {
  const root = fileURLToPath(dir);
  const urls = new Map();
  let saved = 0;
  async function convert(folder, extension, concurrency) {
    const path = join(root, folder);
    await Readable.from(readdirSync(path)).forEach(async name => {
      if (!name.endsWith(extension)) return;
      const source = readFileSync(join(path, name));
      const webp = await losslessWebp(source);
      if (!webp) return;
      const dest = name.slice(0, -extension.length) + '.webp';
      writeFileSync(join(path, dest), webp, { flag: 'wx' });
      unlinkSync(join(path, name));
      urls.set(`/${folder}/${name}`, `/${folder}/${dest}`);
      saved += source.length - webp.length;
    }, { concurrency });
  }
  await convert('screenshots', '.png', 4);
  await convert('diagrams/optimization', '.gif', 1);
  updatePages(root, urls);
  logger.info(`Converted ${urls.size} manual images to lossless WebP, saved ${saved} bytes`);
}

export const offlineScreenshots = {
  name: 'offline-screenshots',
  hooks: { 'astro:build:done': compressScreenshots },
};
