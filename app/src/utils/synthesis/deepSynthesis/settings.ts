// What a Deep Synthesis run starts from: a 20 nm floor and a cap of 40 layers, the conditions the
// method was measured under in the synthesis lab. The window moves its floor to the strictest MNT row
// of the merit function when there is one.

// JS: src/utils/synthesis/deepSynthesis/settings.js
export const DEEP_RUN_DEFAULTS = Object.freeze({ dMin: 20, maxLayers: 40 });
