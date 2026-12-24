import { applyLayers } from './layerActions.js';
import { parseLayers, readClipboardText, writeClipboardText, type ClipboardLayer } from './layerClipboard.js';
import { ownerWindow } from '../../../ui/ownerWindow.js';
import { copiedCellText, isCellColumn, pastedEdits, withEdits } from './layerCells.js';
import { pastedMaterialId } from './pastedMaterial.js';
import type { RefObject } from 'react';
import type { Range } from '../../../ui/grid/gridModel.js';
declare const React: typeof import('react');
type Layers = Parameters<typeof withEdits>[0];
type Clip = ClipboardLayer[];
type Props = { layers: Layers; displayedLayers: Layers; design: Parameters<typeof applyLayers>[0]; updateDesign: Parameters<typeof applyLayers>[1];
    side: string; refLambda: number; materialName: (id: string) => string; selection: { selectedId: string | null; activeColumn: string; range: Range | null };
    containerRef: RefObject<HTMLElement | null>; clipboardRef: RefObject<Clip>; cellTextRef: RefObject<string>;
    copyLayers: () => void; pasteAt: (index: number, layers: Clip) => void };

// A clipboard read may outlive its destination or a newer paste. Only a
// denied browser read (null) can fall back to the last in-app copy.
function useClipboardRead({ design, side, selection, containerRef, clipboardRef, cellTextRef }: Props) {
    const { selectedId, activeColumn, range } = selection;
    const pending = React.useRef(0);
    React.useLayoutEffect(() => () => { pending.current++; }, [design, side, selectedId, activeColumn, range]);

    return async () => {
        const request = ++pending.current;
        const win = ownerWindow(containerRef.current);
        const target = win.document.activeElement;
        const text = await readClipboardText(win);
        if (pending.current !== request || win.document.activeElement !== target) return;
        if (text === null) return { copied: clipboardRef.current, text: cellTextRef.current };
        return { copied: parseLayers(text), text };
    };
}

/**
 * Ctrl+C and Ctrl+V on the layer table.
 *
 * With a row number focused or no selection they copy and paste whole layers.
 * With a cell focused (layerCells.js) Ctrl+C copies the selected cells as text, and
 * Ctrl+V lays pasted text over them as material names and thicknesses in one
 * design update, so one Ctrl+Z takes a paste back. Layers copied as layers and
 * pasted on cells go in as layers below the focused row, rectangle or not:
 * laid over cells, their lock column would land in a thickness column as a
 * thickness of 0 or 1.
 *
 *   selection     { selectedId, activeColumn, range }
 *   clipboardRef  the in-app copy of layers, and `cellTextRef` that of cells:
 *                 a browser can refuse a page the clipboard, and the table's
 *                 own last copy is pasted then. A copy of either empties the
 *                 other, so the one pasted is the one copied last.
 *   pasteAt(displayIndex, layers)  inserts copied layers at a table row
 */
export function useCellClipboard(props: Props) {
    const { layers, displayedLayers, design, updateDesign, side, refLambda, materialName,
        selection, containerRef, clipboardRef, cellTextRef, copyLayers, pasteAt } = props;
    const read = useClipboardRead(props);
    const { selectedId, activeColumn, range } = selection;
    const onCells = !!selectedId && isCellColumn(activeColumn);
    const focus = { id: selectedId!, column: activeColumn };
    const view = {
        refLambda, designMaterials: design.materials as Parameters<typeof copiedCellText>[2]['designMaterials'], materialName,
        materialFor: (text: string) => pastedMaterialId(design, text),
    };

    const copy = () => {
        if (!onCells) { copyLayers(); return; }
        const text = copiedCellText(displayedLayers, { range, focus }, view);
        if (!text) return;
        clipboardRef.current = [];
        cellTextRef.current = text;
        void writeClipboardText(text, ownerWindow(containerRef.current));
    };

    const paste = async () => {
        const result = await read();
        if (!result) return;
        const { copied, text } = result;
        if (copied.length) {
            const index = selectedId
                ? displayedLayers.findIndex(layer => layer.id === selectedId) + 1
                : displayedLayers.length;
            pasteAt(index, copied);
        } else if (onCells && text) {
            const next = withEdits(layers, pastedEdits(displayedLayers, text, { ...view, range, focus }));
            if (next) applyLayers(design, updateDesign, side, next);
        }
    };

    return { copy, paste };
}
