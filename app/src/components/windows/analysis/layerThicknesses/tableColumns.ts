import type { ResultsColumn } from '../../../ui/ResultsSection.ts';
import type en from '../../../../constants/locales/en.js';
import type { ThicknessRow } from './thicknessModel.ts';

export function tableColumns(lt: (typeof en)['layerThicknesses']): ResultsColumn<ThicknessRow>[] {
    const num = (digits: number) => (value: number | null) => (value == null ? '' : value.toFixed(digits));
    return [
        { key: 'layerNumber', label: lt.colLayer },
        { key: 'materialName', label: lt.colMaterial, align: 'left' },
        { key: 'd', label: lt.colPhysical, fmt: num(2) },
        { key: 'ot', label: lt.colOptical, fmt: num(2) },
        { key: 'qwot', label: 'QWOT', fmt: num(4) },
        { key: 'fwot', label: 'FWOT', fmt: num(4) },
    ];
}
