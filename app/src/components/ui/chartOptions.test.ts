import { expect, it } from 'vitest';
import { getPalette } from '../../constants/colorPalettes.js';
import { axisTooltip, cartesianOption } from './chartOptions.js';

it.each(['Light', 'Charcoal'])('uses the %s plot palette for both crosshair lines', name => {
    const palette = getPalette(name);
    const option = cartesianOption({ colors: palette, tooltip: axisTooltip() });
    expect(option.tooltip).toMatchObject({
        axisPointer: {
            lineStyle: { color: palette.text, opacity: 0.5 },
            crossStyle: { color: palette.text, opacity: 0.5 },
        },
    });
});
