import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { applyEdits, buildModel, validateSource } from './locales-model.js';

test('edits TypeScript locales in place and can start a draft', t => {
  const directory = mkdtempSync(join(tmpdir(), 'tfstudio-locales-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const write = (file, text) => writeFileSync(join(directory, file), text);
  write('index.ts', `
    export const availableLocales = [{ code: 'en', name: 'English' }, { code: 'zh', name: '中文' }] as const;
    export const draftLocales = [{ code: 'it', name: 'Italiano' }] as const;
  `);
  const english = "export default { menu: { title: 'Title', count: (n: number) => `Total ${n}` } };\r\n";
  const chinese = "import type { LocaleShape } from './localeTypes.js';\r\n" +
    "const locale: LocaleShape<typeof en> = { menu: { title: '标题 🪞', count: (n) => `数量 ${n}` } };\r\n" +
    "export default locale;\r\n";
  write('en.ts', english);
  write('zh.ts', chinese);
  const model = buildModel(directory);
  assert.equal(model.rows.find(row => row.path === 'menu.count').cells.en.text, '(n: number) => `Total ${n}`');

  const edits = [
    { lang: 'zh', path: 'menu.title', kind: 'string', value: '新标题' },
    { lang: 'it', path: 'menu.title', kind: 'string', value: 'Titolo' },
  ];
  const [modified, draft] = applyEdits(model, edits);
  assert.equal(modified.source, chinese.replace('标题 🪞', '新标题'));
  assert.equal(draft.path, join(directory, 'it.ts'));
  validateSource(modified.source);
  validateSource(draft.source);
  assert.throws(() => validateSource("const missing: number = 1"), /default-exported/);
});
