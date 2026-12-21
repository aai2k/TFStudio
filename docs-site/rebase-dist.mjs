#!/usr/bin/env node
// Post-build pass: rewrite absolute /... asset paths to relative paths so the
// dist/ folder works when opened via file:// without a web server.
// Run automatically after "astro build" via the "build" npm script.

import { readFileSync, writeFileSync, readdirSync, statSync } from 'fs';
import { join, relative, dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { compactApiReference } from './compact-api-reference.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const distDir = resolve(__dirname, 'dist');

// Returns the relative prefix string needed to reach distDir from filePath's dir.
// e.g. depth-2 file → '../../'
function relPrefix(filePath) {
  const rel = relative(distDir, dirname(filePath));
  if (!rel) return './';
  const depth = rel.split(/[\\/]/).filter(Boolean).length;
  return '../'.repeat(depth);
}

// The 404 page is served by the host for any unmatched path, at any directory
// depth, so its asset references must stay absolute — relative ones would
// resolve against the missing URL and leave the page unstyled. It is not
// reachable over file://, so keeping it absolute costs the offline build
// nothing.
const skipRebase = new Set([resolve(distDir, '404.html')]);

let count = 0;

function processHtml(filePath) {
  if (skipRebase.has(filePath)) return;

  const original = readFileSync(filePath, 'utf-8');
  const pfx = relPrefix(filePath);

  // Replace attribute values that start with a single /  (not // or http)
  // Handles: href="/...", src="/...", action="/...", content="/..."
  let out = original.replace(
    /(\b(?:href|src|action|content)=["'])\/(?!\/)/g,
    `$1${pfx}`,
  );

  // Starlight applies Astro's `trailingSlash: 'always'` formatter to the
  // manual Needle sidebar links as a whole, including their hash fragment.
  // Keep the route slash, but remove the spurious slash after these fragments.
  out = out.replace(
    /(\bhref=["'][^"']*\/synthesis\/needle\/#needle-(?:automatic|manual))\/(["'])/g,
    '$1$2',
  );

  // url('/...') and url("/...") in inline style / script blocks
  out = out.replace(/\burl\('\/(?!\/)/g, `url('${pfx}`);
  out = out.replace(/\burl\("\/(?!\/)/g, `url("${pfx}`);

  if (filePath.endsWith(join('automation', 'api-reference', 'index.html'))) {
    out = compactApiReference(out);
  }

  if (out !== original) {
    writeFileSync(filePath, out, 'utf-8');
    count++;
  }
}

// Stylesheets reference their fonts (KaTeX's) as url(/_astro/...). A relative
// url() resolves against the stylesheet, so it is right for every page.
function processCss(filePath) {
  const original = readFileSync(filePath, 'utf-8');
  const out = original.replace(/\burl\((["']?)\/(?!\/)/g, `url($1${relPrefix(filePath)}`);
  if (out !== original) {
    writeFileSync(filePath, out, 'utf-8');
    count++;
  }
}

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full);
    } else if (full.endsWith('.html')) {
      processHtml(full);
    } else if (full.endsWith('.css')) {
      processCss(full);
    }
  }
}

walk(distDir);
console.log(`docs rebase: rewrote ${count} HTML and CSS file(s) in dist/ for file:// compatibility`);
