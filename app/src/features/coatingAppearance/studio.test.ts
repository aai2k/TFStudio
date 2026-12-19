import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { basename, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createEnvironment } from './environment';
import { decodeEnvironment, loadAppearanceEnvironment, sampleRadianceMap } from './environmentMaps';
import { unit } from './rays';
import { defaultRoomColors } from './roomSurround';

const studio = { surround: 'studio', roomColors: defaultRoomColors, sampleTiltDeg: 0, lampAzimuthDeg: 0, lampElevationDeg: 0,
  lampSizeDeg: 20, lampIntensity: 0 } as const;

// SHA-256 of every decoded RGB9_E5 texel before the archives were repacked.
const originals = {
  room: {
    draft: '4bb590ba13a144fc8012ec57c2dc0f8f13e61097f48abb152935c2966a2b732c',
    balanced: '889e4a4811c19a69075ab328457679c2d8677f7f09426b9d8ecc087fc6353536',
    high: '6e4dfb18050f31f6348df782cc426f72a69b262a49ec23cb3a615df85d28f29a',
  },
  studio: {
    draft: '798754bd81faa920587d3b2a9086dadfaca1a9f102cf7576265516b03baafabe',
    balanced: 'c5e639498ca5b366c7c0323667067667c22bb3ce0a232f41e3f2de5942b41f30',
    high: '171339806bfa85a647798e74f90dd4afbbe2ee0b74ff6e96ec4b6cad04495ab4',
  },
  softbox: {
    draft: 'f1812f274bdbe3598591e60b8c795a4b7c83375a86c8263d0c0817afeedf0fa0',
    balanced: '6ab9565975da7f7ce7d0d68cb1529626a6784ae94897424eb77815ebfaf690bb',
    high: '8252d3f7ce3ad3aec5b05a22150014dd9cdce82e25313fb30cadad2c715d8089',
  },
};

describe('studio enclosure', () => {
  it('uses the desktop scanlines and discards a panorama if the user switches presets', async () => {
    const original = readFileSync(join(import.meta.dirname, 'environments', 'room-draft.rgb9e5'));
    const invoke = vi.fn(async () => Uint8Array.from(gunzipSync(original)).buffer);
    vi.stubGlobal('__TAURI_INTERNALS__', { invoke });
    vi.stubEnv('PROD', true);
    try {
      const map = await loadAppearanceEnvironment('room', 'draft');
      expect(invoke).toHaveBeenCalledWith('appearance_panorama', { name: 'room-draft.rgb9e5' }, undefined);
      expect(createHash('sha256').update(map.data).digest('hex')).toBe(originals.room.draft);
      const abort = new AbortController();
      const pending = loadAppearanceEnvironment('room', 'draft', abort.signal);
      abort.abort();
      await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    }
  });

  it.each(['draft', 'balanced', 'high'] as const)('has one softbox brightness at each pole in %s', quality => {
    const bytes = readFileSync(join(import.meta.dirname, 'environments', `softbox-${quality}.rgb9e5`));
    const map = decodeEnvironment(gunzipSync(bytes), quality, 'softbox');
    expect(createHash('sha256').update(map.data).digest('hex')).toBe(originals.softbox[quality]);
    for (const v of [0, 1]) {
      const levels = Array.from({ length: 64 }, (_, i) => sampleRadianceMap(map, i / 64, v)[1]);
      // One quantization step near the upper fill in RGB9_E5.
      expect(Math.max(...levels) - Math.min(...levels)).toBeLessThanOrEqual(1 / 256);
    }
  });

  it('packs the photographic presets at each advertised resolution and retains HDR lighting', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async path => {
      const archive = readFileSync(join(import.meta.dirname, 'environments', basename(String(path))));
      return new Response(new Uint8Array(archive));
    });
    try {
      for (const surround of ['studio', 'room'] as const) {
        for (const [quality, width] of [['draft', 512], ['balanced', 1024], ['high', 4096]] as const) {
          const map = await loadAppearanceEnvironment(surround, quality);
          expect([map.width, map.height]).toEqual([width, width / 2]);
          expect(createHash('sha256').update(map.data).digest('hex')).toBe(originals[surround][quality]);
          let min = Infinity, max = 0;
          for (let y = .005; y < 1; y += .01) {
            for (let x = .005; x < 1; x += .01) {
              const [red, green, blue] = sampleRadianceMap(map, x, y);
              min = Math.min(min, red);
              max = Math.max(max, red);
              if (surround === 'studio' && (red !== green || red !== blue)) throw new Error('Studio radiance must be neutral.');
            }
          }
          expect(min).toBeLessThan(.02);
          expect(max).toBeGreaterThan(3);
        }
      }
    } finally { fetch.mockRestore(); }
  });

  it('decodes shared exponents before filtering and blends over the panorama seam', () => {
    const map = { width: 2, height: 1, data: Uint32Array.of((16 << 27) | 256, (18 << 27) | 256) };
    expect(sampleRadianceMap(map, .25, .5)).toEqual([1, 0, 0]);
    expect(sampleRadianceMap(map, .75, .5)).toEqual([4, 0, 0]);
    for (const u of [0, .5, 1]) {
      expect(sampleRadianceMap(map, u, .5)).toEqual([2.5, 0, 0]);
    }
  });

  it('samples the same place on the tabletop from different ray heights', () => {
    const panorama = { width: 2, height: 2, data: Uint32Array.of(0, 0, (16 << 27) | 256, (18 << 27) | 256) };
    const sample = createEnvironment(studio, [0, 0, 0], 1, panorama);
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
