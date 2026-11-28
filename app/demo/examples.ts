import { makeDefaultDesign } from "../src/utils/io/newDesign.js";

type Film = [material: string, thicknessNm: number];
const repeat = (pair: Film[], count: number) => Array.from({ length: count }, () => pair).flat();

// Stacks and layer ordering from the legacy web demo.
const examples: [string, string, Film[]][] = [
  ["mgf2-ar", "Single-layer AR (MgF₂)", [["MgF2", 99.6]]],
  ["bbar-4", "Broadband AR (4-layer Ta₂O₅/SiO₂/MgF₂)",
    [["MgF2", 86.19], ["Ta2O5", 118.07], ["SiO2", 387.7], ["Ta2O5", 134.23]]],
  ["hr-qw", "High reflector QW stack (TiO₂/SiO₂)",
    [...repeat([["TiO2", 58.5], ["SiO2", 94.2]], 7), ["TiO2", 58.5]]],
  ["metal-ag", "Metal mirror (Ag)", [["Ag", 120], ["SiO2", 80]]],
  ["edge", "Edge filter QW stack", repeat([["Ta2O5", 64], ["SiO2", 94.2]], 10)],
];

export const exampleDesigns = examples.map(([key, name, films]) => ({
  ...makeDefaultDesign(name, `demo-${key}`),
  frontLayers: films.map(([material, thickness], i) => ({
    id: `demo-${key}-${i + 1}`, material, thickness, locked: false,
  })),
}));
