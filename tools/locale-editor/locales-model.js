// Parse TypeScript locale files into an editable model. Keep offsets into the
// original source so replacements preserve comments and type annotations.
//
// One file per language, plus an index.ts that
// carries `availableLocales` (the display names and the column order). A file is
// parsed on its own, so an edit to one language rewrites only that language's
// file and leaves the others byte-identical.
//
// Why surgical (offset-based) edits instead of re-serialising the whole object?
//   A locale file contains 280+ FUNCTION-valued entries (e.g. `(n) => `Trial ${n}``)
//   plus section comments and hand-tuned formatting. Re-emitting from a plain
//   object would destroy all of that. Instead we locate each value node's exact
//   [start,end) character range via the AST and splice replacements into the original
//   source, touching nothing else.

import { readFileSync, existsSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import * as acorn from 'acorn';

const PARSE_OPTS = { ecmaVersion: 'latest', sourceType: 'module' };

function parseLocale(source) {
  const stripped = stripTypeScriptTypes(source, { mode: 'strip' });
  if (stripped.length !== source.length) {
    throw new Error('TypeScript stripping changed the source offsets');
  }
  return acorn.parse(stripped, PARSE_OPTS);
}

function keyName(prop) {
  if (prop.computed) return null;
  if (prop.key.type === 'Identifier') return prop.key.name;
  if (prop.key.type === 'Literal') return String(prop.key.value);
  return null;
}

// Record one value node: recurse into a container, otherwise store a leaf.
function visit(node, code, path, leaves, objects) {
  if (node.type === 'ObjectExpression') {
    walk(node, code, path, leaves, objects);
  } else if (node.type === 'ArrayExpression') {
    walkArray(node, code, path, leaves, objects);
  } else if (node.type === 'Literal' && typeof node.value === 'string') {
    leaves.set(path, { kind: 'string', text: node.value, start: node.start, end: node.end });
  } else {
    // template literal, arrow function, number, etc. Edited as raw source.
    leaves.set(path, { kind: 'expr', text: code.slice(node.start, node.end), start: node.start, end: node.end });
  }
}

// Recursively collect leaf values and container nodes for one language object.
//   leaves:     pathStr -> { kind:'string'|'expr', text, start, end }
//   containers: pathStr -> ObjectExpression | ArrayExpression   ('' = root)
//
// Arrays are walked by index (the tutorial lesson step lists), so each string
// inside one is its own editable row rather than the whole array arriving as a
// single blob of JavaScript nobody translating the app should have to touch.
function walk(objExpr, code, prefix, leaves, objects) {
  objects.set(prefix, objExpr);
  for (const prop of objExpr.properties) {
    if (prop.type !== 'Property') continue;
    const k = keyName(prop);
    if (k == null) continue;
    visit(prop.value, code, prefix ? `${prefix}.${k}` : k, leaves, objects);
  }
}

function walkArray(arrExpr, code, prefix, leaves, objects) {
  objects.set(prefix, arrExpr);
  arrExpr.elements.forEach((el, i) => {
    if (el) visit(el, code, `${prefix}.${i}`, leaves, objects);
  });
}

function defaultExportObject(ast) {
  const exported = ast.body.find(node => node.type === 'ExportDefaultDeclaration')?.declaration;
  if (exported?.type === 'ObjectExpression') return exported;
  if (exported?.type !== 'Identifier') return null;
  return ast.body
    .filter(node => node.type === 'VariableDeclaration')
    .flatMap(node => node.declarations)
    .find(({ id, init }) => id.name === exported.name && init?.type === 'ObjectExpression')?.init ?? null;
}

// Read a `[{ code, name }, ...]` list from index.ts: `availableLocales` for the
// languages the app ships, `draftLocales` for the ones still being translated.
function collectLocaleList(ast, listName) {
  const init = ast.body
    .map(node => node.type === 'ExportNamedDeclaration' ? node.declaration : node)
    .filter(node => node?.type === 'VariableDeclaration')
    .flatMap(node => node.declarations)
    .find(({ id }) => id.name === listName)?.init;
  if (init?.type !== 'ArrayExpression') return [];
  const out = [];
  for (const element of init.elements) {
    if (element?.type !== 'ObjectExpression') continue;
    const locale = {};
    for (const property of element.properties) {
      const key = keyName(property);
      if (key && property.value.type === 'Literal') locale[key] = property.value.value;
    }
    if (locale.code) out.push({ code: locale.code, name: locale.name || locale.code });
  }
  return out;
}

function draftFileSource(code, name) {
  return `// ${name} (${code}).\n` +
    `//\n` +
    `// Draft translation. The app does not offer it until its entry moves from\n` +
    `// draftLocales to availableLocales in index.ts. Keys left out show in English.\n` +
    `\n` +
    `export default {};\n`;
}

export function buildModel(dir) {
  const indexPath = join(dir, 'index.ts');
  if (!existsSync(indexPath)) throw new Error(`No index.ts in ${dir}`);
  const indexAst = parseLocale(readFileSync(indexPath, 'utf8'));
  const shipped = collectLocaleList(indexAst, 'availableLocales');
  if (shipped.length === 0) throw new Error(`No availableLocales in ${indexPath}`);
  const available = [
    ...shipped.map((l) => ({ ...l, draft: false })),
    ...collectLocaleList(indexAst, 'draftLocales').map((l) => ({ ...l, draft: true })),
  ];

  // Per-language source, leaf and object maps, each from its own file. A draft
  // language with no file yet starts from an empty one, written on first save.
  const langs = {};   // code -> { path, code, leaves:Map, objects:Map }
  for (const { code: lc, name, draft } of available) {
    const path = join(dir, `${lc}.ts`);
    let source;
    if (existsSync(path)) source = readFileSync(path, 'utf8');
    else if (draft) source = draftFileSource(lc, name);
    else continue;
    const objExpr = defaultExportObject(parseLocale(source));
    if (!objExpr) throw new Error(`${lc}.ts has no default-exported locale object`);
    const leaves = new Map();
    const objects = new Map();
    walk(objExpr, source, '', leaves, objects);
    langs[lc] = { path, code: source, leaves, objects };
  }

  // Union of all paths across languages, in first-seen (source) order.
  const order = [];
  const seen = new Set();
  for (const { code: lc } of available) {
    const L = langs[lc];
    if (!L) continue;
    for (const path of L.leaves.keys()) {
      if (!seen.has(path)) { seen.add(path); order.push(path); }
    }
  }

  const rows = order.map((path) => {
    const cells = {};
    let kind = 'string';
    for (const { code: lc } of available) {
      const leaf = langs[lc]?.leaves.get(path) || null;
      if (leaf) {
        if (leaf.kind === 'expr') kind = 'expr';
        cells[lc] = { present: true, kind: leaf.kind, text: leaf.text };
      } else {
        cells[lc] = { present: false, kind: null, text: '' };
      }
    }
    return { path, namespace: path.split('.')[0], kind, cells };
  });

  return {
    dir,
    rows,
    languages: available,
    _internal: { langs, available },
  };
}

// ── Writing ──────────────────────────────────────────────────────────────────

function quoteString(s) {
  return `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '')}'`;
}

function keyText(k) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : `'${k.replace(/'/g, "\\'")}'`;
}

function serializeValue(kind, value) {
  return kind === 'expr' ? String(value) : quoteString(value);
}

// Indentation of the source line containing `pos`.
function lineIndent(code, pos) {
  let nl = code.lastIndexOf('\n', pos - 1);
  let i = nl + 1;
  let ws = '';
  while (i < code.length && (code[i] === ' ' || code[i] === '\t')) { ws += code[i]; i++; }
  return ws;
}

// A branch whose keys are exactly 0..n-1 came from an array and is emitted as one.
function isArrayBranch(children) {
  const keys = Object.keys(children);
  return keys.length > 0 && keys.every((k, i) => k === String(i));
}

// Build `{ ... }` or `[ ... ]` text for a nested tree of new keys.
//   node: { __leaf:{kind,value} } | { children:{ key: node } }
function emitTree(node, indent) {
  if (node.__leaf) return serializeValue(node.__leaf.kind, node.__leaf.value);
  const childIndent = indent + '  ';
  if (isArrayBranch(node.children)) {
    const items = Object.values(node.children).map((child) => `${childIndent}${emitTree(child, childIndent)}`);
    return `[\n${items.join(',\n')}\n${indent}]`;
  }
  const parts = Object.entries(node.children).map(
    ([k, child]) => `${childIndent}${keyText(k)}: ${emitTree(child, childIndent)}`
  );
  return `{\n${parts.join(',\n')}\n${indent}}`;
}

// Existing members of a container node, whichever kind it is.
const membersOf = (node) => (node.type === 'ArrayExpression' ? node.elements : node.properties).filter(Boolean);

// New array elements are appended, so element N lands at index N only if every
// earlier element exists. Add the missing earlier ones as empty strings (the
// editor lists those as empty), so translating step 3 of a list before step 1
// does not put it at index 0. A function value cannot be empty and is copied
// from English instead.
function fillArrayGaps(L, en, inserts) {
  const pending = new Set(inserts.map((it) => it.path));
  const exists = (p) => L.leaves.has(p) || L.objects.has(p) ||
    [...pending].some((q) => q === p || q.startsWith(`${p}.`));
  const extra = [];
  for (const it of inserts) {
    const segs = it.path.split('.');
    for (let i = 1; i < segs.length; i++) {
      const arrayPath = segs.slice(0, i).join('.');
      if (!/^\d+$/.test(segs[i]) || en.objects.get(arrayPath)?.type !== 'ArrayExpression') continue;
      for (let j = 0; j < Number(segs[i]); j++) {
        const element = `${arrayPath}.${j}`;
        if (exists(element)) continue;
        const placeholders = Array.from(en.leaves)
          .filter(([path]) => path === element || path.startsWith(`${element}.`))
          .map(([path, leaf]) => ({ path, kind: leaf.kind, value: leaf.kind === 'string' ? '' : leaf.text }));
        for (const entry of placeholders) pending.add(entry.path);
        extra.push(...placeholders);
      }
    }
  }
  return inserts.concat(extra);
}

function findAncestor(locale, lang, insert, segments) {
  let ancestor = '';
  for (let i = 0; i < segments.length - 1; i++) {
    const candidate = segments.slice(0, i + 1).join('.');
    if (locale.objects.has(candidate)) {
      ancestor = candidate;
      continue;
    }
    // Adding a second property here would shadow the old value.
    if (locale.leaves.has(candidate)) {
      throw new Error(`Cannot add ${insert.path} to ${lang}: ${candidate} is a value there, not a block.`);
    }
    break;
  }
  return ancestor;
}

function groupInsertions(locale, lang, inserts) {
  const groups = new Map();
  for (const insert of inserts) {
    const segments = insert.path.split('.');
    const ancestor = findAncestor(locale, lang, insert, segments);
    const node = locale.objects.get(ancestor);
    if (!node) throw new Error(`No insertion point for ${insert.path} in ${lang}`);
    if (!groups.has(ancestor)) groups.set(ancestor, { node, tree: { children: {} } });
    const relative = segments.slice(ancestor ? ancestor.split('.').length : 0);
    let cursor = groups.get(ancestor).tree;
    for (const key of relative.slice(0, -1)) {
      if (!cursor.children[key]?.children) cursor.children[key] = { children: {} };
      cursor = cursor.children[key];
    }
    cursor.children[relative.at(-1)] = { __leaf: { kind: insert.kind, value: insert.value } };
  }
  return groups.values();
}

// Apply edits and return the new source of every language an edit touched:
//   edits:   [{ path, lang, kind:'string'|'expr', value }]
//   returns: [{ lang, path, source }]  — languages with no edits are absent.
export function applyEdits(model, edits) {
  const { langs } = model._internal;

  const byLang = {};   // lang -> { replacements:[], inserts:[] }
  const bucket = (lang) => (byLang[lang] ||= { replacements: [], inserts: [] });

  for (const e of edits) {
    if (!Object.hasOwn(langs, e.lang)) throw new Error(`Unknown language: ${e.lang}`);
    const L = langs[e.lang];
    const leaf = L.leaves.get(e.path);
    const expected = leaf ?? langs.en.leaves.get(e.path);
    if (!expected || expected.kind !== e.kind || typeof e.value !== 'string') {
      throw new Error(`Invalid edit for ${e.lang}.${e.path}`);
    }
    if (leaf) {
      bucket(e.lang).replacements.push({
        start: leaf.start, end: leaf.end, text: serializeValue(e.kind, e.value),
      });
    } else {
      bucket(e.lang).inserts.push({ path: e.path, kind: e.kind, value: e.value });
    }
  }

  const written = [];
  for (const [lang, work] of Object.entries(byLang)) {
    const L = langs[lang];
    const { replacements } = work;
    const inserts = fillArrayGaps(L, langs.en, work.inserts);

    for (const { node, tree } of groupInsertions(L, lang, inserts)) {
      const braceIndent = lineIndent(L.code, node.start);
      const childIndent = braceIndent + '  ';
      const intoArray = node.type === 'ArrayExpression';
      const props = Object.entries(tree.children).map(
        ([k, child]) => (intoArray ? emitTree(child, childIndent) : `${keyText(k)}: ${emitTree(child, childIndent)}`)
      );
      const members = membersOf(node);
      if (members.length > 0) {
        // Insert after the last member (and after a trailing comma if any).
        const pos = members[members.length - 1].end;
        replacements.push({ start: pos, end: pos, text: `,\n${childIndent}${props.join(`,\n${childIndent}`)}` });
      } else {
        const pos = node.start + 1; // just after `{` or `[`
        replacements.push({ start: pos, end: pos, text: `\n${childIndent}${props.join(`,\n${childIndent}`)}\n${braceIndent}` });
      }
    }

    // Apply from highest offset to lowest so earlier offsets stay valid.
    replacements.sort((a, b) => b.start - a.start || b.end - a.end);
    let out = L.code;
    for (const r of replacements) {
      out = out.slice(0, r.start) + r.text + out.slice(r.end);
    }
    written.push({ lang, path: L.path, source: out });
  }

  return written;
}

// Validate that the produced source still parses.
export function validateSource(src) {
  if (!defaultExportObject(parseLocale(src))) {
    throw new Error('Expected a default-exported locale object');
  }
}
