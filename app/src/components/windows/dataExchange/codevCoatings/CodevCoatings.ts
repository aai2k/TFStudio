/**
 * Imports and exports CODE V MULTILAYER (MUL) coatings: the .seq command file
 * that enters a stack in MDA, and the .mul file CODE V saves from it. File
 * format conventions and conversions live in codevCoatingFile.js.
 */

import { useDesign } from '../../../../state/DesignContext.js';
import { useUnresolvedMaterials } from '../../../../utils/materials/useUnresolvedMaterials.js';
import { usePersistentNumber } from '../../../ui/usePersistentState.js';
import { useWindowSession } from '../../windowSession.js';
import { useActionStatus } from '../chrome/actionStatus.js';
import { CodevLayout } from './CodevLayout.js';
import { codevCoatingsSession } from './sessionState.js';
import { useGenerateAction, useSaveAction } from './useExportActions.js';
import { useImportAction, useLibraryAction, useLoadAction } from './useImportActions.js';
import type * as ReactTypes from 'react';
declare const React: typeof ReactTypes;

type LayoutProps = ReactTypes.ComponentProps<typeof CodevLayout>;
type SetterProps = Pick<LayoutProps, 'setTab' | 'setSide' | 'setTitle' | 'setSaveName' | 'setRefNm' | 'setAnglesDeg' | 'setPanelWidth'>;
type Library = Parameters<Parameters<typeof useLibraryAction>[0]['setLibrary']>[0];

const { createElement: h, useState } = React;

export function CodevCoatings({ c, t }: Pick<LayoutProps, 'c' | 't'>) {
    const z = t.codevCoatings;
    const { design, updateDesign, checkpoint, hasActiveDesign } = useDesign();
    const missingMaterialIds = useUnresolvedMaterials(design);
    const [session, setField, patch] = useWindowSession(codevCoatingsSession, design);
    const [loading, setLoading] = useState(false);
    const [library, setLibrary] = useState<Library | null>(null);
    const { status, flash, clear } = useActionStatus();
    const [gStart, setGStart] = usePersistentNumber('tfstudio-codev-gStart', 400);
    const [gEnd, setGEnd] = usePersistentNumber('tfstudio-codev-gEnd', 800);
    const [gStep, setGStep] = usePersistentNumber('tfstudio-codev-gStep', 10);
    const setters: SetterProps = {
        setTab: value => setField('tab', value),
        setSide: value => setField('side', value),
        setTitle: value => setField('title', value),
        setSaveName: value => setField('saveName', value),
        setRefNm: value => setField('refNm', value!),
        setAnglesDeg: value => setField('anglesDeg', value),
        setPanelWidth: value => setField('panelWidth', value),
    };

    const file = { z, flash, stack: session.stack, fileName: session.fileName, filePath: session.filePath };
    const onLoad = useLoadAction({ z, flash, clear, setLoading, setFile: patch });
    const importCoating = useImportAction({ ...file, checkpoint, updateDesign, hasActiveDesign });
    const saveToLibrary = useLibraryAction({ ...file, setLibrary });
    const exportArgs = {
        ...session, z, flash, design, gStart, gEnd, gStep,
        setExport: (preview: string, exportWarnings: typeof session.exportWarnings) => patch({ preview, exportWarnings }),
    };
    const onGenerate = useGenerateAction(exportArgs);
    const onSave = useSaveAction(exportArgs);
    const onLibrarySaved = (name: string) => flash('success', t.coatingLibrary.saveDialog.saved(name));

    return h(CodevLayout, {
        ...session, ...setters, c, t, z, design, hasActiveDesign, loading, status, missingMaterialIds,
        gStart, setGStart: setGStart as (value: number | null) => void,
        gEnd, setGEnd: setGEnd as (value: number | null) => void,
        gStep, setGStep: setGStep as (value: number | null) => void,
        onLoad, importCoating, saveToLibrary, onGenerate, onSave,
        library, closeLibrary: () => setLibrary(null), onLibrarySaved,
    });
}
