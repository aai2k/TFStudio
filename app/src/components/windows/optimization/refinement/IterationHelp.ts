import { dropPositionFrom, useDismiss } from '../../../ui/PickerDropdown.js';
import { ownerWindow } from '../../../ui/ownerWindow.js';
import { ALL_ORDER, automaticMaxIter, defaultMaxIter } from '../../../../utils/refinement/methods.js';
import type en from '../../../../constants/locales/en.js';
declare const React: typeof import('react');

const { createElement: h } = React;

export function IterationHelp({ method, methodLabel, tr }: { method: string; methodLabel: string; tr: typeof en.refinement }) {
    const [position, setPosition] = React.useState<ReturnType<typeof dropPositionFrom> | null>(null);
    const trigger = React.useRef<HTMLButtonElement>(null);
    const panel = React.useRef<HTMLDivElement>(null);
    const hideTimer = React.useRef<number | undefined>(undefined);
    const id = React.useId();
    const comparison = method === 'all';
    const cancelHide = () => window.clearTimeout(hideTimer.current);
    const hide = () => { cancelHide(); setPosition(null); };
    useDismiss(position !== null, hide, panel, trigger);
    React.useEffect(() => () => window.clearTimeout(hideTimer.current), []);
    function show() {
        cancelHide();
        const element = trigger.current;
        if (!element) return;
        const view = ownerWindow(element);
        setPosition(dropPositionFrom(element.getBoundingClientRect(), Math.min(324, view.innerWidth - 8), view));
    }
    function hideAfterLeaving() {
        cancelHide();
        hideTimer.current = window.setTimeout(() => {
            if (!trigger.current?.matches(':focus-visible')) hide();
        }, 160);
    }
    const formattedLimit = (id: string, limit: number) => id === 'dls-multi' ? tr.cyclesPerRestart(limit) : limit;
    return h(React.Fragment, null,
        h('button', { type: 'button', ref: trigger, className: 'refinement-iteration-help', 'aria-label': tr.iterationHelp,
            'aria-expanded': position !== null, 'aria-controls': position ? id : undefined,
            onMouseEnter: show, onMouseLeave: hideAfterLeaving, onFocus: show, onBlur: hide, onClick: show }, '?'),
        position && h('div', { id, ref: panel, role: 'region', 'aria-label': tr.iterationHelp,
            className: 'refinement-iteration-panel', onMouseEnter: cancelHide, onMouseLeave: hideAfterLeaving,
            style: { top: position.top ?? undefined, bottom: position.bottom ?? undefined, left: position.left, width: position.width, maxHeight: position.maxH } },
            h('p', null, comparison ? tr.comparisonIterationsTip : tr.iterationsTip),
            comparison ? h('table', null,
                h('thead', null, h('tr', null, h('th', { scope: 'col' }, methodLabel), h('th', { scope: 'col' }, tr.defaultLimit), h('th', { scope: 'col' }, tr.automaticLimit))),
                h('tbody', null, ALL_ORDER.map(id => h('tr', { key: id },
                    h('th', { scope: 'row' }, (tr.methods as Record<string, string>)[id]),
                    h('td', null, formattedLimit(id, defaultMaxIter(id))),
                    h('td', null, formattedLimit(id, automaticMaxIter(id))),
                ))),
            ) : h('dl', null, h('dt', null, tr.automaticLimit), h('dd', null, formattedLimit(method, automaticMaxIter(method)))),
        ),
    );
}
