import { expect, it } from 'vitest';
import { alignedView, keyboardViewChange, orbitAppearanceDrag, softboxView } from './camera.js';
import { directionFrame, type ViewAngles } from './orbit.js';
import { dot } from './rays.js';

const frame = (v: ViewAngles, tilt = 0) => directionFrame(v.yawDeg, v.pitchDeg, tilt, v.rollDeg);
const headOn = { ...softboxView, yawDeg: 0, pitchDeg: 0, rollDeg: 0 };

it.each([softboxView, headOn, { ...headOn, pitchDeg: 90, rollDeg: 75 }])(
    'follows screen right and down from yaw $yawDeg and roll $rollDeg', view => {
        const start = frame(view, 60);
        const right = frame(orbitAppearanceDrag(view, 'free', 200, 0), 60);
        const down = frame(orbitAppearanceDrag(view, 'free', 0, 200), 60);
        expect(dot(right.right, start.forward)).toBeCloseTo(1, 12);
        expect(dot(right.up, start.up)).toBeCloseTo(1, 12);
        expect(dot(down.up, start.forward)).toBeCloseTo(-1, 12);
        expect(dot(down.right, start.right)).toBeCloseTo(1, 12);
    });

it('keeps turning vertically across both poles, including after releasing the pointer', () => {
    let view = headOn;
    for (const z of [0, -1, 0, 1]) {
        view = { ...view, ...orbitAppearanceDrag(view, 'free', 0, 200) };
        expect(frame(view).forward[2]).toBeCloseTo(z, 12);
        expect(frame(view).right[0]).toBeCloseTo(1, 12);
    }
});

it.each([['ArrowRight', 1, 0], ['ArrowUp', 0, -1]] as const)('moves %s in the same direction as a drag', (key, dx, dy) => {
    const change = keyboardViewChange(softboxView, 'free', { key, ctrlKey: false, shiftKey: false }, null);
    const keys = frame({ ...softboxView, ...change });
    const drag = frame(orbitAppearanceDrag(softboxView, 'free', dx * 5 / .45, dy * 5 / .45));
    expect(dot(keys.forward, drag.forward)).toBeCloseTo(1, 12);
    expect(dot(keys.right, drag.right)).toBeCloseTo(1, 12);
});

it.each([0, 60, -90, 90, -127.5, 180])('aligns the view with the part at %d° sample tilt', tilt => {
    for (const [side, yawDeg] of [['front', 0], ['rear', 180], ['edge', 90]] as const) {
        const actual = frame(alignedView(side, tilt), tilt);
        const expected = frame({ ...headOn, yawDeg });
        expect(dot(actual.forward, expected.forward)).toBeCloseTo(1, 12);
        expect(dot(actual.up, expected.up)).toBeCloseTo(1, 12);
    }
});
