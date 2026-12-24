import type { ComponentProps } from 'react';
import { ActionButton } from './controls.js';

type Props = Omit<ComponentProps<typeof ActionButton>, 'disabled'> & { running: boolean };

// Automatic updates can start several times a second. Keep the toolbar the
// same width and show Stop only for calculations long enough to interrupt.
export function AutoStopButton({ running, ...button }: Props) {
    return <span className={running ? 'tf-delayed-show' : undefined}
        style={{ display: 'inline-flex', visibility: running ? undefined : 'hidden' }}>
        <ActionButton {...button} disabled={!running} />
    </span>;
}
