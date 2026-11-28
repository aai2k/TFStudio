// The codes of the parts of the method a run uses, which the window turns into its status line:
// the refinement's model (newton or gaussNewton), then halfWave, comb and pairs when each is on.
// The run reports the parts (`parts`: refine { model, why }, halfWave, comb and pairs { on, why }).

// JS: src/utils/synthesis/deepSynthesis/capabilities.js
export function statusParts(parts: { refine: { model: string }; halfWave: { on: boolean }; comb: { on: boolean }; pairs: { on: boolean } }) {
    return [parts.refine.model, ...(['halfWave', 'comb', 'pairs'] as const).filter(key => parts[key].on)];
}
