import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CadModel } from './cadModel.js';
import { buildCadSelectionMask, paintCadSelection } from './cadSelectionMask.js';
import type { AppearanceSettings } from './renderer.js';

interface Props {
    model: CadModel;
    settings: AppearanceSettings;
    width: number;
    height: number;
    selected: ReadonlySet<string>;
}

function scheduleMask(work: ReturnType<typeof buildCadSelectionMask>, ready: (pixels: Uint32Array) => void) {
    function advance() {
        const deadline = performance.now() + 4;
        do {
            const result = work.next();
            if (result.done) {
                ready(result.value);
                return;
            }
        } while (performance.now() < deadline);
        frame = requestAnimationFrame(advance);
    }
    let frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
}

export function CadSelectionOverlay({ model, settings, width, height, selected }: Props) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const { yawDeg, pitchDeg, rollDeg, sampleTiltDeg, zoom, panX, panY, cadPivotMm } = settings;
    const projection = useMemo(() => ({
        model, width, height, view: { yawDeg, pitchDeg, rollDeg, sampleTiltDeg, zoom, panX, panY, cadPivotMm },
    }), [model, width, height, yawDeg, pitchDeg, rollDeg, sampleTiltDeg, zoom, panX, panY, cadPivotMm]);
    const [mask, setMask] = useState<{ projection: typeof projection; pixels: Uint32Array } | null>(null);

    useLayoutEffect(() => {
        if (projection.width < 1 || projection.height < 1) return;
        const work = buildCadSelectionMask(projection.model, projection.view, projection);
        return scheduleMask(work, pixels => setMask({ projection, pixels }));
    }, [projection]);

    const currentMask = mask?.projection === projection && selected.size ? mask.pixels : null;
    useLayoutEffect(() => {
        if (!currentMask) return;
        const context = canvas.current?.getContext('2d');
        if (!context) return;
        const image = context.createImageData(width, height);
        paintCadSelection(image, currentMask, model, selected);
        context.putImageData(image, 0, 0);
    }, [currentMask, model, selected, width, height]);

    return <canvas ref={canvas} width={width} height={height} aria-hidden="true" className="appearance-selection-overlay"
        style={{ pointerEvents: 'none', visibility: currentMask ? 'visible' : 'hidden' }}/>;
}
