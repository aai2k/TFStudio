// Preferences → Language: interface locale.
import { availableLocales } from '../../../constants/locales/index.js';
import { Row, selectStyle } from './ui.js';
import type { Colors } from './ui.js';
import type en from '../../../constants/locales/en.js';

declare const React: typeof import('react');
const { createElement: h } = React;

export const LanguagePane = ({ locale, setLocale, c, t }: { locale: string; setLocale: (locale: string) => void; c: Colors; t: typeof en }) =>
  h('div', null,
    h(Row, { c, label: t.settings.language },
      h('select', {
        value: locale,
        onChange: (e: import('react').ChangeEvent<HTMLSelectElement>) => setLocale(e.target.value),
        style: selectStyle(c),
      },
        availableLocales.map(loc => h('option', { key: loc.code, value: loc.code }, loc.name))
      )
    )
  );
