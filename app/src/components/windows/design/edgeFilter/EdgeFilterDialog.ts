import type { Palette } from '../../../../constants/colorPalettes.js';
import type en from '../../../../constants/locales/en.js';
import { getCurrentLocale } from '../../../../constants/locales/index.js';
import { useDesign } from '../../../../state/DesignContext.js';
import { embedDesignMaterials } from '../../../../utils/materials/designMaterials.js';
import { designWithPool } from '../../../../utils/synthesis/poolRequest.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { DialogFrame } from '../../analysis/chrome/dialog.js';
import { HelpButton } from '../../../ui/HelpButton.js';
import { applyFormula, newFormulaDesign } from '../stackFormula/recipe.js';
import type { FormulaSeed, FormulaSide } from '../stackFormula/recipe.js';
import { useEdgeSearch } from './useEdgeSearch.js';
import type { EdgeOptions } from './useEdgeSearch.js';
import { EdgeInputs } from './EdgeInputs.js';
import { EdgeResults } from './EdgeResults.js';
import { RecipeFooter } from '../stackFormula/RecipeFooter.js';
import { compileEdgeRecipe, edgeFormula, edgeOptions, storeEdgeOptions } from './model.js';

declare const React: typeof import('react');
const { createElement: h, useEffect, useMemo, useRef, useState } = React;
type Props = { c: Palette; t: typeof en; folderName?: string; onClose: () => void;
    onCreate: (design: SavedDesign) => void; onOpenFormula: (seed: FormulaSeed) => void };

export function EdgeFilterDialog({ c, t, folderName, onClose, onCreate, onOpenFormula }: Props) {
    const { design, hasActiveDesign, checkpoint, updateDesign } = useDesign();
    const z = t.edgeFilter;
    const [options, setOptions] = useState(() => edgeOptions(design));
    const [substrate, setSubstrate] = useState(design.substrate?.material || 'builtin:BK7');
    const [selected, select] = useState(0);
    const [side, setSide] = useState<FormulaSide>('front');
    const [name, setName] = useState(z.defaultName);
    const search = useEdgeSearch();
    const symmetric = design.surfaceMode === 'symmetric';
    const activeSide = symmetric ? 'front' : side;
    const seed = useMemo(() => edgeFormula(search.report, selected, options, substrate), [search.report, selected, options, substrate]);
    const recipe = useMemo(() => compileEdgeRecipe(seed, design, activeSide), [seed, design, activeSide]);
    const designName = name.trim();
    const canApply = Boolean(recipe && hasActiveDesign);
    const canCreate = Boolean(recipe && folderName && designName);

    useEffect(() => {
        const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) onClose(); };
        document.addEventListener('keydown', key);
        return () => document.removeEventListener('keydown', key);
    }, [onClose]);
    useEffect(() => storeEdgeOptions(options), [options]);

    const patch = <K extends keyof EdgeOptions>(key: K, value: EdgeOptions[K]) => {
        if (search.busy && key !== 'periods') return;
        setOptions(old => ({ ...old, [key]: value }));
        if (key !== 'periods') search.clear();
    };
    const apply = (replace: boolean) => {
        if (!canApply || !recipe) return;
        checkpoint();
        updateDesign(applyFormula(design, recipe, replace));
        onClose();
    };
    const create = () => {
        if (!canCreate || !recipe) return;
        onCreate(embedDesignMaterials({ ...newFormulaDesign(designName, recipe, design.materials), notes: '' }));
        onClose();
    };
    const start = () => {
        select(0);
        const input = designWithPool(design, [options.incident, options.a, options.b].map(id => ({ id })));
        void search.start(input, options);
    };

    const firstSearch = useRef(start);
    useEffect(() => firstSearch.current(), []);

    return h(DialogFrame, { c, title: z.title, layout: 'tool', width: 920, onClose, closeTitle: t.windowChrome.close,
        headerActions: h(HelpButton, { c, anchor: 'design/edge-filter', locale: getCurrentLocale(), size: 18, title: z.help }),
        footer: h(RecipeFooter, { c, t, side, setSide, symmetric, name, setName, hasDesign: hasActiveDesign, onClose,
            hasFolder: Boolean(folderName), canApply, canCreate, apply, create }),
    }, h('div', { style: { display: 'flex', flex: 1, gap: 16, overflowY: 'auto', minHeight: 300 } },
        h(EdgeInputs, { c, t, options, substrate, busy: search.busy, onOption: patch, onSubstrate: setSubstrate,
            onSearch: start, onStop: search.stop }),
        h(EdgeResults, { c, t, search, design, options, selected, onSelect: select, recipe,
            openFormula: seed ? () => onOpenFormula(seed) : undefined })));
}
