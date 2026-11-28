// Preferences → Updates: the startup update toggle plus an on-demand check.
//
// The result of an on-demand check is reported inline here rather than through
// the notification card. The Preferences dialog sits above the card's stacking
// context, so a card raised from this button would be hidden behind the dialog.
import { Checkbox } from '../../ui/Checkbox.js';
import { useUpdate } from '../../ui/UpdateContext.js';
import { Row, buttonStyle } from './ui.js';
import type { Colors } from './ui.js';
import type en from '../../../constants/locales/en.js';

declare const React: typeof import('react');
type Props = { updateCheckEnabled?: boolean; setUpdateCheckEnabled?: (enabled: boolean) => void; c: Colors & { accent: string }; t: typeof en };
type Decision = { state: 'available'; latest: string } | { state: 'up-to-date'; current: string }
  | { state: 'failed'; reason: string } | { state: 'skipped' } | null | undefined;
type Update = { status: string; decision: Decision; checkQuiet: () => void; openReleases: () => void };
const { createElement: h } = React;

// A check that did not complete reports its reason, never "up to date".
function resultText(decision: Decision, t: typeof en) {
  if (!decision) return null;
  if (decision.state === 'available') return t.update.badgeAvailable(decision.latest);
  if (decision.state === 'up-to-date') return t.update.upToDateBody(decision.current);
  if (decision.state === 'failed') return (t.update.reasons as Record<string, string>)[decision.reason] || decision.reason;
  return null;
}

const linkStyle = (c: Props['c']): import('react').CSSProperties => ({
  background: 'transparent', border: 'none', padding: 0,
  color: c.accent, cursor: 'pointer', fontSize: '12px', fontWeight: '600',
});

export const UpdateCheckRow = ({ updateCheckEnabled, setUpdateCheckEnabled, c, t }: Props) => {
  const update = useUpdate() as Update | null;
  const checking = update?.status === 'checking';
  const result = checking ? t.settings.updateChecking : resultText(update?.decision, t);

  return h('div', null,
    h(Row, { c, label: t.settings.updateCheck, hint: t.settings.updateCheckHint },
      h(Checkbox, {
        c,
        checked: updateCheckEnabled !== false,
        onChange: (e) => setUpdateCheckEnabled && setUpdateCheckEnabled(e.target.checked),
      })
    ),
    update && h('div', {
      style: { display: 'flex', alignItems: 'center', gap: '10px', marginTop: '12px', flexWrap: 'wrap' },
    },
      h('button', {
        onClick: update.checkQuiet,
        disabled: checking,
        style: { ...buttonStyle(c), opacity: checking ? 0.6 : 1, cursor: checking ? 'default' : 'pointer' },
      }, t.settings.updateCheckNow),
      result && h('span', { style: { fontSize: '12px', color: c.textDim }, role: 'status' }, result),
      update.decision?.state === 'available' && h('button', {
        onClick: update.openReleases,
        style: linkStyle(c),
      }, t.update.openReleases)
    )
  );
};
