/**
 * The locale registry: which languages the app offers, and how a component gets
 * its strings.
 *
 * One file per language in this folder, each exporting the whole string tree as
 * its default export. English is the reference: `en.js` defines every key that
 * exists, and `npm run i18n:scan` compares the others against it.
 *
 * To add a language, write its file, import it here, add it to `locales` and to
 * `availableLocales`. Nothing outside this folder needs to change: the language
 * menu, the report language list and the locale editor all read
 * `availableLocales`.
 *
 * `draftLocales` lists languages that can be translated in the locale editor
 * but are not offered in the app yet. Their files are not imported here, so a
 * half-done translation never reaches a user. To ship one, move its entry to
 * `availableLocales` and import its file as above.
 */
import en from './en.js';
import ru from './ru.js';
import zh from './zh.js';
import it from './it.js';

export const availableLocales = [
  { code: 'en', name: 'English' },
  { code: 'ru', name: 'Русский' },
  { code: 'zh', name: '中文' },
  { code: 'it', name: 'Italiano' }
];

export const draftLocales = [
  { code: 'de', name: 'Deutsch' },
  { code: 'fr', name: 'Français' },
  { code: 'es', name: 'Español' },
  { code: 'pt', name: 'Português' },
  { code: 'ja', name: '日本語' },
  { code: 'ko', name: '한국어' }
];

const locales = { en, ru, zh, it };

// The locale objects exactly as written, with no English fill-in. Tooling needs
// this rather than `getLocale`: the completeness scan reports what a locale is
// actually missing, which the merge in `getLocale` would hide.
export const localeSources = locales;

// The kind of one node in the tree. This is the single definition of "shape"
// used by the fill-in below, by `npm run i18n:scan` and by the completeness
// test, so all three agree on what counts as a difference.
//
// An array is NOT an object here. The tutorial step lists are arrays and the
// tutorial player iterates them, so a locale that writes one as a plain object
// keyed 0..n carries every string through intact and still breaks the window.
// A checker that lumps the two together cannot see that.
export function nodeShape(value: unknown) {
  if (Array.isArray(value)) return 'array';
  if (value === null) return 'null';
  // 'function', 'object', 'string', and the number/boolean a locale must never hold.
  return value === undefined ? 'missing' : typeof value;
}

// A locale may be partial. Any key it does not define is served from English, so
// a half-filled translation renders English text instead of blank labels, and a
// missing nested block cannot throw on property access. Keys the locale defines
// win even when the value is an empty string, because English uses '' in a few
// places on purpose. Keys absent from English are dropped, and so is a locale
// branch whose shape disagrees with English.
function mergeWithEnglish(englishNode: object, localeNode: Record<string, unknown> | null): object {
  const out = (Array.isArray(englishNode) ? [] : {}) as unknown as Record<string, unknown>;
  for (const [key, englishValue] of Object.entries(englishNode)) {
    const englishShape = nodeShape(englishValue);
    const localeValue = localeNode ? localeNode[key] : undefined;
    if (englishShape === 'object' || englishShape === 'array') {
      const localeBranch = nodeShape(localeValue) === englishShape ? localeValue as Record<string, unknown> : null;
      out[key] = mergeWithEnglish(englishValue as object, localeBranch);
    } else {
      out[key] = localeNode && key in localeNode ? localeValue : englishValue;
    }
  }
  return out;
}

// Merging walks ~3600 keys, and `getLocale` is called on every render, so the
// result is cached per locale. It also keeps the object identity stable, which
// React memoisation downstream relies on.
const mergedLocales: Record<string, typeof en> = {};

export function getLocale(code: string) {
  const sources = locales as unknown as Record<string, typeof en>;
  if (code === 'en' || !sources[code]) return en;
  return (mergedLocales[code] ||= mergeWithEnglish(en, sources[code] as unknown as Record<string, unknown>) as typeof en);
}

// The language the UI runs in. The shell renders from it and code outside React
// reads it with `getCurrentLocale`, so both always agree, whether the language
// came from settings.json or from the Settings dialog. localStorage keeps a copy
// for the first frame of the next launch, which is drawn before settings.json
// has been read.
let currentLocale = (() => {
  try {
    return localStorage.getItem('locale') || 'en';
  } catch (_) {
    return 'en';
  }
})();
const localeListeners = new Set<() => void>();

export function getCurrentLocale() {
  return currentLocale;
}

export function setCurrentLocale(code: string) {
  if (code === currentLocale) return;
  currentLocale = code;
  try {
    localStorage.setItem('locale', code);
  } catch (_) {}
  localeListeners.forEach(listener => listener());
}

// For React's useSyncExternalStore: `listener` runs after every change.
export function subscribeLocale(listener: () => void) {
  localeListeners.add(listener);
  return () => localeListeners.delete(listener);
}
