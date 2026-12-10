import { expect, it } from 'vitest';
import { directionFrame, rotateLockedView, type ViewAngles } from './orbit.js';

const start: ViewAngles = { yawDeg: 31, pitchDeg: -47, rollDeg: 15 };
const frame = (v: ViewAngles) => directionFrame(v.yawDeg, v.pitchDeg, 0, v.rollDeg);

it.each([['x', 0], ['y', 1], ['z', 2]] as const)('orbits only about scene %s, including through a full turn', (axis, component) => {
    const original = frame(start);
    let view = start;
    for (let step = 0; step < 24; step++) {
        view = rotateLockedView(view, axis, 15);
        const next = frame(view);
        for (const key of ['forward', 'right', 'up'] as const) {
            expect(next[key][component]).toBeCloseTo(original[key][component], 11);
        }
    }
    const result = frame(view);
    for (const key of ['forward', 'right', 'up'] as const) {
        original[key].forEach((value, i) => expect(result[key][i]).toBeCloseTo(value, 11));
    }
});

it('rolls a head-on camera around Z and traverses an X-axis pole without flipping the picture', () => {
    const headOn = { yawDeg: 0, pitchDeg: 0, rollDeg: 0 };
    const rolled = frame(rotateLockedView(headOn, 'z', 90));
    expect(rolled.forward[2]).toBe(1);
    expect(rolled.right[1]).toBeCloseTo(1, 12);
    const pole = rotateLockedView(headOn, 'x', 90);
    expect(pole.pitchDeg).toBeCloseTo(-90, 12);
    const beyond = frame(rotateLockedView(pole, 'x', 90));
    expect(beyond.forward[2]).toBeCloseTo(-1, 12);
    expect(beyond.right[0]).toBeCloseTo(1, 12);
    expect(beyond.up[1]).toBeCloseTo(-1, 12);
});
