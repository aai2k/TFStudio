import { DesignContext } from '../state/DesignContext.js';
import { useCurrentEnvironment } from './windows/design/environments/currentEnvironment.js';
declare const React: typeof import('react');

/** Navigation stays visible at the ends of the list and when the design has only its base environment. */
export function environmentGroup<T extends object>(tb: { groups: { environments: string }; environmentCaption: (number: number, count: number) => string }, btn: (id: string, action?: string) => T, environment: { number: number; count: number } | null | undefined) {
    const { number, count } = environment ?? { number: 1, count: 1 };
    const manage = btn('environments');
    const arrows = [
        { ...btn('environment-previous', 'environment-previous'), disabled: number <= 1 },
        { ...btn('environment-next', 'environment-next'), disabled: number >= count },
    ];
    return {
        key: 'environments',
        label: count > 1 ? tb.environmentCaption(number, count) : tb.groups.environments,
        // Search and Quick Access only list navigation when there are alternatives.
        items: count > 1 ? [manage, ...arrows] : [manage],
        columns: [manage, { stack: 'always' as const, items: arrows }],
    };
}

/**
 * The open design's current environment as makeTabs takes it, and the
 * actions Previous and Next run. The ribbon is drawn inside the design
 * provider in the app; drawn outside one it has no design and no
 * environments.
 */
export function useRibbonEnvironment() {
    const design = React.useContext(DesignContext)?.design;
    const current = useCurrentEnvironment(design);
    return {
        environment: { number: current.number, count: current.count },
        actions: {
            'environment-previous': () => current.step(-1),
            'environment-next': () => current.step(1),
        },
    };
}
