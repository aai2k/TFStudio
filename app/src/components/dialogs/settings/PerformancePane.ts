// Preferences → Updates: update checks.
import { UpdateCheckRow } from './UpdateCheckRow.js';

declare const React: typeof import('react');
const { createElement: h } = React;

export const PerformancePane = ({ updateCheckEnabled, setUpdateCheckEnabled, c, t }: Parameters<typeof UpdateCheckRow>[0]) =>
  h('div', null,
    h(UpdateCheckRow, { updateCheckEnabled, setUpdateCheckEnabled, c, t })
  );
