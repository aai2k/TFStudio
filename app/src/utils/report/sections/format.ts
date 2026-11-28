/**
 * Formatting and table helpers shared by the report block builders.
 *
 * Numbers render with a fixed decimal count; a missing or non-finite value
 * prints as a dash so a gap never prints `NaN`. Cell contents handed to `table`
 * are already escaped and formatted by the caller.
 */

import { escapeHtml } from '../svgChart.js';
import { PLOT_SIZES } from '../blocks.js';

export const DASH = '–';

export const pct = (frac: number | null | undefined, d = 2) => (frac == null || !isFinite(frac)) ? DASH : (frac * 100).toFixed(d);
export const num = (v: number | null | undefined, d = 2) => (v == null || !isFinite(v)) ? DASH : v.toFixed(d);
export const deg = (t: number) => Number.isInteger(t) ? `${t}` : t.toFixed(1);

/** Shorten an over-long material name so a layer table stays narrow. */
export function cull(name: unknown, max = 18) {
  const s = String(name == null ? '' : name);
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

export function tt<Key extends string, Text>(tr: Partial<Record<Key, Text>> | null | undefined, key: Key, fallback: Text) {
  return (tr && tr[key] != null) ? tr[key] : fallback;
}
/** A unit symbol as the document's language writes it, from t.units by key. */
export function unitOf<Key extends string>(tr: { units?: Partial<Record<Key, string>> } | null | undefined, key: Key) { return tt(tr?.units, key, key); }
/** A polarization as the document's language writes it; s and p are symbols. */
export function polText(tr: { polAvg?: string } | null | undefined, pol: string) { return pol === 'avg' ? tt(tr, 'polAvg', pol) : pol; }

export function blockTitle(tr: { sectionTitles?: Partial<Record<string, string>> } | null | undefined, type: string, fallback: string) {
  return (tr && tr.sectionTitles && tr.sectionTitles[type]) || fallback;
}

export function errNote(msg: unknown) {
  return `<p class="tf-note tf-err">${escapeHtml(msg)}</p>`;
}

export function note(html: string) {
  return `<p class="tf-note">${html}</p>`;
}

/**
 * One block of the document: a heading, an optional small subtitle on the
 * heading's right, and the body. `breakable` lets a long block (the layer
 * table) split across pages; everything else keeps together.
 */
export function wrap(type: string, title: string, inner: string, { subtitle = '', breakable = false, heading = true } = {}) {
  const cls = `tf-block tf-block-${type}${breakable ? ' tf-breakable' : ''}`;
  const head = heading
    ? `<h2><span>${escapeHtml(title)}</span>${subtitle ? `<span class="tf-sub">${subtitle}</span>` : ''}</h2>`
    : '';
  return `<section class="${cls}" data-block="${type}">${head}${inner}</section>`;
}

/**
 * Heading subtitle for a block: the design's name when several designs render
 * one after another, then whatever the block adds.
 */
export function subtitleOf(ctx: { designName?: string; designLabel?: string } | null | undefined, extra = '') {
  const parts = [];
  if (ctx && ctx.designName) {
    const name = escapeHtml(cull(ctx.designName, 40));
    parts.push(ctx.designLabel ? `<b>${escapeHtml(ctx.designLabel)}</b> ${name}` : name);
  }
  if (extra) parts.push(extra);
  return parts.join(' · ');
}

/** Letter label of the i-th design in a comparison: A, B, …, Z, AA, AB, … */
export function designLetter(i: number) {
  let n = i, out = '';
  do { out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26) - 1; } while (n >= 0);
  return out;
}

/** Smaller heading inside a block, for the front and back coating. */
export function h3(text: string, right = '') {
  return `<h3><span>${escapeHtml(text)}</span>${right ? `<span class="tf-sub">${right}</span>` : ''}</h3>`;
}

/**
 * HTML table from a header array and row arrays (cells already escaped and
 * formatted). `align[i]` is 'r' for a numeric column. A row may be given as
 * `{ cells, cls }` to carry a class, for the heavy rule at a group boundary.
 */
type Cell = string | number | boolean | null | undefined;
type Row = Cell[] | { cells: Cell[]; cls?: string };
type TableOptions = { align?: string[]; cls?: string };

export function table(headers: Cell[], rows: Row[], opts: TableOptions = {}) {
  const align = opts.align || [];
  const th = headers.map((label, i) =>
    `<th${align[i] === 'r' ? ' class="r"' : ''}>${label}</th>`).join('');
  const trs = rows.map(row => {
    const cells = Array.isArray(row) ? row : row.cells;
    const cls = Array.isArray(row) ? '' : (row.cls ? ` class="${row.cls}"` : '');
    return `<tr${cls}>` + cells.map((cell, i) =>
      `<td${align[i] === 'r' ? ' class="r"' : ''}>${cell}</td>`).join('') + '</tr>';
  }).join('');
  const cls = opts.cls ? ` ${opts.cls}` : '';
  return `<table class="tf-table${cls}"><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table>`;
}

/** `rows` cut into `ncol` consecutive slices of near-equal length. */
export function splitRows<T>(rows: T[], ncol: number) {
  const per = Math.ceil(rows.length / Math.max(1, ncol));
  const out = [];
  for (let k = 0; k < ncol; k++) {
    const slice = rows.slice(k * per, (k + 1) * per);
    if (slice.length) out.push(slice);
  }
  return out;
}

/** Tables laid side by side, each taking an equal share of the width. */
export function flow(tables: string[]) {
  if (tables.length === 1) return tables[0]!;
  return `<div class="tf-flow">${tables.join('')}</div>`;
}

/** Small color square ahead of a material name. */
export function chip(color: string | null | undefined) {
  return `<span class="tf-chip" style="background:${escapeHtml(color || '#999')}"></span>`;
}

/** Color square plus the (escaped) material name. */
export function matCell(row: { color?: string | null; material?: string | null }) {
  return chip(row.color) + escapeHtml(cull(row.material));
}

/** Plot height in px for a size id; 0 means no plot. */
export function plotHeight(size: string | undefined) {
  return PLOT_SIZES[size as keyof typeof PLOT_SIZES] ?? PLOT_SIZES.m;
}

/** One color per design in a comparison, in the order the designs are given. */
export const DESIGN_COLORS = ['#c62828', '#1565c0', '#2e7d32', '#6a1b9a', '#ef6c00', '#00838f', '#5d4037', '#455a64'];
