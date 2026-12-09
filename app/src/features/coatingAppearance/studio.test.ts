import { describe, expect, it } from 'vitest';
import { createEnvironment } from './environment';
import { unit } from './rays';
import { getStudioMap, studioChannel } from './studio';

const studio = { surround: 'studio', sampleTiltDeg: 0, lampAzimuthDeg: 0, lampElevationDeg: 0,
  lampSizeDeg: 20, lampIntensity: 0 } as const;

describe('studio enclosure', () => {
  it('retains the range between the negative fill and the measured diffusers', () => {
    const map = getStudioMap();
    let min = 255, max = 0;
    for (let i = 0; i < map.data.length; i += 4) {
      min = Math.min(min, map.data[i]!);
      max = Math.max(max, map.data[i]!);
    }
    expect(studioChannel[min]).toBeLessThan(.02);
    expect(studioChannel[max]).toBeGreaterThan(10);
  });

  it('samples the same place on the tabletop from different ray heights', () => {
    const sample = createEnvironment(studio, [0, 0, 0], 1);
    const central = sample([0, 0, 0], [0, -1, 0]);
    expect(sample([0, .4, 0], [0, -1, 0])).toEqual(central);
    expect(sample([2, 0, 0], [0, -1, 0])).not.toEqual(central);
  });

  it('resolves the adjustable stripbox in front of the captured surround', () => {
    const sample = createEnvironment({ ...studio, lampIntensity: 4 }, [0, 0, 0], 1);
    const unlit = createEnvironment(studio, [0, 0, 0], 1);
    const offAxis = unit([.5, 0, 1]);
    expect(sample([0, 0, 0], [0, 0, 1])).toEqual([4, 4, 4]);
    expect(sample([0, 0, 0], offAxis)).toEqual(unlit([0, 0, 0], offAxis));
  });
});
