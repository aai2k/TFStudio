/**
 * The material-range warning for an optimizer window, as the badge the analysis
 * windows carry on their control row. It is checked against the wavelengths the
 * merit function evaluates rather than a plot axis, and renders nothing while
 * every material covers what the targets reach.
 */
import { NoticeBadge } from '../../analysis/chrome/popover.js';
import { useMeritRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import type { ComponentProps } from 'react';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
declare const React: typeof import('react');

const { createElement: h } = React;

export function MeritRangeBadge({ design, c, t }: { design: Partial<SavedDesign> | null; c: ComponentProps<typeof NoticeBadge>['c']; t: Parameters<typeof useMeritRangeNotice>[1] }) {
    const notice = useMeritRangeNotice(design as Parameters<typeof useMeritRangeNotice>[0], t);
    return h(NoticeBadge, { c, notices: [notice].filter(Boolean), label: t.analysisChrome.notices });
}
