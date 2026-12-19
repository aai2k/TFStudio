import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { offlineScreenshots } from './offline-screenshots.mjs';

test('the offline manual keeps every animation frame and rewrites local links before indexing', async t => {
  const root = mkdtempSync(join(tmpdir(), 'tfstudio-manual-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const url = '/diagrams/optimization/refine-cg.gif';
  const original = new URL('./public' + url, import.meta.url);
  const page = join(root, 'index.html');
  mkdirSync(join(root, 'screenshots'));
  mkdirSync(join(root, 'diagrams/optimization'), { recursive: true });
  copyFileSync(original, join(root, url));
  writeFileSync(page, `<img src="${url}"><a href='${url}#figure'>GIF</a><img src="https://example.org${url}">`);

  await offlineScreenshots.hooks['astro:build:done']({ dir: pathToFileURL(root), logger: { info() {} } });

  const dest = url.replace('.gif', '.webp');
  assert.equal(readFileSync(page, 'utf8'),
    `<img src="${dest}"><a href='${dest}#figure'>GIF</a><img src="https://example.org${url}">`);
  assert.equal(existsSync(join(root, url)), false);
  const gif = readFileSync(original);
  const webp = readFileSync(join(root, dest));
  assert.ok(webp.length < gif.length);
  const animation = async bytes => {
    const image = sharp(bytes, { animated: true });
    const { width, pageHeight, pages, loop, delay } = await image.metadata();
    return { width, pageHeight, pages, loop, delay, rgba: await image.ensureAlpha().raw().toBuffer() };
  };
  assert.deepEqual(await animation(webp), await animation(gif));
});
