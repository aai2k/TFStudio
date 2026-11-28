import { describe, expect, it } from "vitest";
import { lessonIsPossible } from "./useWelcomeAndTutorials.js";
import { buildTutorials } from "../utils/samples/tutorials.js";
import { WINDOW_REGISTRY } from "../components/docking/windowRegistry.js";

type Lesson = { key: string; steps: { tool?: string; selector?: unknown }[] };

describe("which lessons this build can teach", () => {
  const lessons: Lesson[] = buildTutorials();

  it("keeps a lesson that only uses the Design Editor and Optical Evaluation", () => {
    const first = lessons.find((lesson) => lesson.key === "firstDesign")!;
    expect(lessonIsPossible(first)).toBe(true);
  });

  it("leaves out a lesson that opens a window the build does not have", () => {
    const registry = new Map<string, { help: string; component?: unknown }>(Object.entries(WINDOW_REGISTRY));
    const opensMissingWindow = lessons.find((lesson) =>
      lesson.steps.some((step) => step.tool && !registry.get(step.tool)?.component));
    if (opensMissingWindow) expect(lessonIsPossible(opensMissingWindow)).toBe(false);
  });

  it("leaves out a lesson that points at the button of a window the build does not have", () => {
    const stackFormula = {
      key: "formula",
      steps: [{ selector: ["[data-tour=\"ribbon-button-stack-formula\"]", "[data-tour=\"ribbon-tab-setup\"]"] }],
    };
    expect(lessonIsPossible(stackFormula)).toBe(true);
    expect(lessonIsPossible({ key: "unavailable", steps: [{ selector: '[data-tour="ribbon-button-unregistered-tool"]' }] })).toBe(false);
    expect(lessonIsPossible({ key: "plain", steps: [{}, { selector: "[data-tour=\"explorer\"]" }] })).toBe(true);
  });
});
