import { wheelTicks, wheelTravel } from '../../../ui/wheelStep.js';

declare const React: typeof import('react');
const { useEffect, useState } = React;

export const DEFAULT_FONT_SIZE = 12;

function listenForZoom(host: HTMLElement, setSize: React.Dispatch<React.SetStateAction<number>>) {
    let carry = 0;
    function wheel(event: WheelEvent) {
        if (!(event.ctrlKey || event.metaKey) || !event.deltaY) {
            carry = 0;
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const step = wheelTicks(wheelTravel(event), carry);
        carry = step.carry;
        if (step.ticks) setSize(size => Math.max(8, Math.min(32, size + step.ticks)));
    }

    function reset(event: KeyboardEvent) {
        if (!(event.ctrlKey || event.metaKey) || event.key !== '0') return;
        event.preventDefault();
        event.stopPropagation();
        carry = 0;
        setSize(DEFAULT_FONT_SIZE);
    }

    // React registers passive wheel handlers, which cannot stop page zoom.
    host.addEventListener('wheel', wheel, { passive: false });
    host.addEventListener('keydown', reset);
    return () => {
        host.removeEventListener('wheel', wheel);
        host.removeEventListener('keydown', reset);
    };
}

/** Keep the editor size across file switches, outside document history. */
export function useEditorZoom(host: React.RefObject<HTMLElement | null>) {
    const [size, setSize] = useState(DEFAULT_FONT_SIZE);
    useEffect(() => host.current ? listenForZoom(host.current, setSize) : undefined, [host]);
    return size;
}
