import { afterEach, expect, it, vi } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import { currentPalette } from '../../utils/theme/appearance.js';
import { saveChartPicture, setChartPictureAnnotation } from './chartPicture.js';
import { drawPicture } from './plotSurface.js';

vi.mock('../../utils/theme/appearance.js', () => ({ currentPalette: vi.fn() }));
vi.mock('./plotSurface.js', () => ({ drawPicture: vi.fn() }));

const picture = 'data:image/png;base64,iVBORw0KGgo=';
const dark = getPalette('Charcoal');
const chart = {
    getOption: () => ({
        backgroundColor: dark.panel,
        toolbox: [{ feature: { mySaveAsImage: { name: 'TFStudio_spectrum', pixelRatio: 2 } } }],
    }),
    getWidth: () => 480,
    getHeight: () => 300,
};

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

it('sends a Light theme PNG and the proposed filename to the desktop save dialog', async () => {
    vi.mocked(currentPalette).mockReturnValue(dark);
    vi.mocked(drawPicture).mockReturnValue(picture);
    const save = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('electronAPI', { saveChartPicture: save });
    const linkClick = vi.spyOn(HTMLAnchorElement.prototype, 'click');

    await expect(saveChartPicture(chart)).resolves.toBe(true);
    const light = getPalette('Light');
    expect(drawPicture).toHaveBeenCalledWith(
        expect.objectContaining({ backgroundColor: light.panel }),
        { width: 480, height: 300, pixelRatio: 2, backgroundColor: light.panel, excludeComponents: ['toolbox'] },
    );
    expect(save).toHaveBeenCalledWith(picture, 'TFStudio_spectrum.png', 'Save picture');
    expect(linkClick).not.toHaveBeenCalled();

    save.mockResolvedValue(false);
    await expect(saveChartPicture(chart)).resolves.toBe(false);
    save.mockRejectedValue('Access denied');
    await expect(saveChartPicture(chart)).rejects.toBe('Access denied');
});

it('downloads a PNG in the browser', async () => {
    vi.mocked(drawPicture).mockReturnValue(picture);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    await expect(saveChartPicture(chart)).resolves.toBe(true);
    expect(click.mock.contexts[0]).toMatchObject({ href: picture, download: 'TFStudio_spectrum.png' });
});

it('includes the measurement annotation in the saved picture', async () => {
    const spectrum = { ...chart, getOption: () => ({ ...chart.getOption(), series: [] }) };
    const markArea = { data: [[{ xAxis: 500 }, { xAxis: 700 }]] as [{ xAxis: number }, { xAxis: number }][] };
    vi.mocked(drawPicture).mockReturnValue(picture);
    vi.stubGlobal('electronAPI', { saveChartPicture: vi.fn().mockResolvedValue(true) });
    setChartPictureAnnotation(spectrum, { type: 'line', data: [], markArea });
    await saveChartPicture(spectrum);
    expect(drawPicture).toHaveBeenLastCalledWith(
        expect.objectContaining({ series: [expect.objectContaining({ markArea })] }),
        expect.anything(),
    );
    expect(spectrum.getOption().series).toEqual([]);
});
