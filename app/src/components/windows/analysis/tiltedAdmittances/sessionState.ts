import { registryKeys, sessionDefaults } from '../../../../constants/analysisDefaults.js';
import { createWindowSession } from '../../windowSession.js';

export type Session = {
    material: string; comparison: string; incidentMedium: string;
    start: number; end: number; step: number; angle: number;
    normalization: 'ordinary' | 'modified'; component: 're' | 'im';
    compare: boolean; showMaterialBands: boolean; showTable: boolean;
};

export const tiltedAdmittancesSession = createWindowSession<Session>({
    ...sessionDefaults('tiltedAdmittances'),
    material: 'builtin:SiO2', comparison: 'builtin:Ta2O5', incidentMedium: 'builtin:Air',
} as Session, {
    id: 'tiltedAdmittances',
    savable: registryKeys('tiltedAdmittances') as (keyof Session)[],
});
