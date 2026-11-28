import type en from '../../../../constants/locales/en.js';
import type { Palette } from '../../../../constants/colorPalettes.js';
import { getCurrentLocale } from '../../../../constants/locales/index.js';
import { useDesign } from '../../../../state/DesignContext.js';
import { embedDesignMaterials } from '../../../../utils/materials/designMaterials.js';
import type { SavedDesign } from '../../../../utils/io/newDesign.js';
import { parseStackFormula } from '../../../../utils/synthesis/stackFormula.js';
import { DialogFrame } from '../../analysis/chrome/dialog.js';
import { FormulaResults } from './FormulaResults.js';
import { HelpButton } from '../../../ui/HelpButton.js';
import { applyFormula, compileFormula, newFormulaDesign, seedFormula } from './recipe.js';
import type { FormulaRecipe, FormulaSeed, FormulaSide } from './recipe.js';
import { FormulaFields } from './FormulaFields.js';
import { RecipeFooter } from './RecipeFooter.js';

declare const React: typeof import('react');
const { createElement: h, useEffect, useMemo, useState } = React;
type Locale = typeof en;
type Props = { c: Palette; t: Locale; folderName?: string; seed?: FormulaSeed; onClose: () => void;
    onCreate: (design: SavedDesign) => void };
type Words = Locale['stackFormula'];

function errorText(result: ReturnType<typeof compileFormula>, words: Words, hasSides: boolean) {
    if (hasSides) return words.errors.formulaMedia;
    if (result.layers) return '';
    const error = words.errors[result.errorKey as keyof Words['errors']];
    if (typeof error !== 'function') return error || words.invalidFormula;
    const [subject, number] = result.errorArgs ?? [];
    return error(subject, Number(number));
}

export function StackFormulaDialog({ c, t, onClose, onCreate, folderName, seed }: Props) {
    const { design, hasActiveDesign, checkpoint, updateDesign } = useDesign();
    const z = t.stackFormula;
    const [draft, setDraft] = useState(() => seed ?? seedFormula(design));
    const [side, setSide] = useState<FormulaSide>('front');
    const [substrateFirst, setSubstrateFirst] = useState(true);
    const [name, setName] = useState(z.defaultName);
    const symmetric = hasActiveDesign && design.surfaceMode === 'symmetric';
    const activeSide = symmetric ? 'front' : side;
    const parsed = useMemo(() => parseStackFormula(draft.text), [draft.text]);
    const compiled = useMemo(() => compileFormula(draft, design, substrateFirst), [draft, design, substrateFirst]);
    const problem = errorText(compiled, z, parsed.ok && parsed.hasSides);
    const recipe = useMemo<FormulaRecipe | null>(() => problem || !compiled.layers ? null
        : { ...draft, side: activeSide, layers: compiled.layers }, [problem, compiled.layers, draft, activeSide]);

    useEffect(() => {
        const missing = compiled.unknownSymbols?.filter(sym => !draft.rows.some(row => row.sym === sym));
        if (missing?.length) setDraft(previous => ({ ...previous, rows: [...previous.rows, ...missing.map(sym => ({ sym, material: '' }))] }));
    }, [compiled.unknownSymbols, draft.rows]);
    useEffect(() => {
        const close = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) onClose(); };
        document.addEventListener('keydown', close);
        return () => document.removeEventListener('keydown', close);
    }, [onClose]);

    const patch = (change: Partial<FormulaSeed>) => setDraft(old => ({ ...old, ...change }));
    const apply = (replace: boolean) => {
        if (!recipe || !hasActiveDesign) return;
        checkpoint();
        updateDesign(applyFormula(design, recipe, replace));
        onClose();
    };
    const create = () => {
        if (!recipe || !name.trim() || !folderName) return;
        onCreate(embedDesignMaterials(newFormulaDesign(name.trim(), recipe, design.materials)));
        onClose();
    };
    return h(DialogFrame, { c, title: z.title, layout: 'tool', width: 860, onClose, closeTitle: z.cancel,
        headerActions: h(HelpButton, { c, anchor: 'design/stack-formula', locale: getCurrentLocale(), size: 18, title: z.help }),
        footer: h(RecipeFooter, { c, t, side, setSide, symmetric, name, setName, hasDesign: hasActiveDesign,
            hasFolder: Boolean(folderName), canApply: Boolean(recipe && hasActiveDesign),
            canCreate: Boolean(recipe && folderName && name.trim()), apply, create, onClose }),
    }, h('div', { style: { display: 'flex', flex: 1, gap: 16, overflowY: 'auto', minHeight: 300 } },
        h(FormulaFields, { c, t, draft, activeSide, problem, substrateFirst, setSubstrateFirst, patch }),
        h(FormulaResults, { c, t, source: design, recipe })));
}
