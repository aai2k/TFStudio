import { expect, it } from 'vitest';
import { restoreLayoutCopies } from './layoutStorage.js';
import { makeGroup, tabsIn } from './treeUtils.js';

it('restores saved popup bounds with each existing window copy ID used once', () => {
    const monteCarlo = { title: 'Monte Carlo', toolId: 'error-analysis' };
    const open = [{ ...monteCarlo, id: 'existing-dock' }, { ...monteCarlo, id: 'existing-float' }];
    const bounds = { width: 900, height: 600, left: 140, top: 220 };
    const saved = {
        tree: makeGroup([{ ...monteCarlo, id: 'new-dock' }]),
        floats: [{ ...monteCarlo, id: 'new-popup', bounds }, { ...monteCarlo, id: 'extra-copy', bounds }],
    };

    const restored = restoreLayoutCopies(saved, open);

    expect(tabsIn(restored.tree).map(tab => tab.id)).toEqual(['existing-dock']);
    expect(restored.floats).toEqual([
        { ...monteCarlo, id: 'existing-float', popupId: 'new-popup', bounds },
        { ...monteCarlo, id: 'extra-copy', bounds },
    ]);
});
