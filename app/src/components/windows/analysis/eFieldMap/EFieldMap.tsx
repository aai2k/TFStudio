import { useCallback, useMemo } from 'react';
import { useMaterialsRangeNotice } from '../../../materials/MaterialRangeNotice.js';
import { BadgeRow } from '../chrome/badgeRow.js';
import { AnalysisWindow, ControlRow, PlotArea } from '../chrome/layout.js';
import { NoticeBadge, SettingDivider, SettingsMenu } from '../chrome/popover.js';
import { FieldChoices, FieldValueRows } from '../eFieldEvaluation/EFieldControls.js';
import { yAxisTitle } from '../eFieldEvaluation/yScale.js';
import { SurfaceChart } from '../plotEngine/charts.js';
import { MapResults } from '../plotEngine/MapResults.js';
import { MapColorRow, MapRenderChoice, MapWavelengthRows } from '../wavelengthAngleMap/MapControls.js';
import { useFieldMap } from './useFieldMap.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';

type Props = { c: Palette; t: typeof en };

function FieldMapControls({ c, t, state }: Props & { state: ReturnType<typeof useFieldMap> }) {
    const { patch, materials, lambdaStart, lambdaEnd, result } = state;
    const fix = useCallback(([from, to]: [number, number]) => patch({ lambdaStart: from, lambdaEnd: to }), [patch]);
    const notice = useMaterialsRangeNotice(materials, lambdaStart, lambdaEnd, t, fix);
    const wam = t.wavelengthAngleMap;
    const shared = { c, t, state, wam };
    return <ControlRow c={c} trailing={[
        <NoticeBadge key="notices" c={c} notices={[notice].filter(Boolean)} label={t.analysisChrome.notices} />,
        <SettingsMenu key="setup" c={c} t={t} windowId="eFieldMap" width={330}
            label={t.analysisChrome.settings} title={t.analysisChrome.settingsTip}>
            <MapWavelengthRows {...shared} />
            <FieldValueRows c={c} ef={t.eField} state={state} />
            {result?.ok && <div style={{ fontSize: 10, color: c.textDim, padding: '2px 0 4px' }}>
                {wam.gridSize(result.x.length, result.y.length, result.x.length * result.y.length)}
            </div>}
            <SettingDivider c={c} />
            <MapColorRow {...shared} />
        </SettingsMenu>,
    ]}>
        <FieldChoices c={c} ef={t.eField} state={state} />
        <MapRenderChoice {...shared} />
    </ControlRow>;
}

export function EFieldMap({ c, t }: Props) {
    const state = useFieldMap();
    const { design, environment, result, render, colorscale, quantity, component } = state;
    const spec = useMemo(() => ({
        xVar: 'depth', yVar: 'lambda', z: 'E', render, colorscale,
        titles: { x: t.eField.xAxisTitle, y: t.eField.wavelength, z: yAxisTitle(quantity, component) },
    }), [t, render, colorscale, quantity, component]);
    return <AnalysisWindow c={c}>
        <FieldMapControls c={c} t={t} state={state} />
        <PlotArea>
            <SurfaceChart key={render} c={c} t={t} design={design} spec={spec} result={result}
                prompt={state.pending ? t.wavelengthAngleMap.computingFirst : t.eField.noLayers} />
        </PlotArea>
        <BadgeRow c={c} t={t} design={design} environment={environment} evalBadge={false} />
        <MapResults c={c} t={t} design={design} result={result} titles={spec.titles} fileSuffix="field_map"
            open={state.showTable} setOpen={value => state.set('showTable', value)} />
    </AnalysisWindow>;
}
