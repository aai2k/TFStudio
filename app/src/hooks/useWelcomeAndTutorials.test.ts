import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { lessonIsPossible, useWelcomeAndTutorials } from "./useWelcomeAndTutorials.js";
import en from "../constants/locales/en.js";
import { buildTutorials } from "../utils/samples/tutorials.js";
import { WINDOW_REGISTRY } from "../components/docking/windowRegistry.js";

type Lesson = { key: string; steps: { tool?: string; selector?: unknown }[] };

it("keeps the active tool and step when the same lesson is selected again", () => {
  const applyPreset = vi.fn();
  const { result, unmount } = renderHook(() => useWelcomeAndTutorials({
    locale: "en", t: en, applyPreset, openTool: vi.fn(), addItem: vi.fn(), addItemFromDesign: vi.fn(),
  }));
  act(() => result.current.startLesson("admittance"));
  const lesson = result.current.activeTutorial;
  expect(lesson?.key).toBe("admittance");
  act(() => result.current.openTutorials());
  act(() => result.current.startLesson("admittance"));
  expect(result.current.showTutorials).toBe(false);
  expect(result.current.activeTutorial).toBe(lesson);
  expect(applyPreset).toHaveBeenCalledOnce();
  act(() => result.current.startLesson("color"));
  expect(result.current.activeTutorial?.key).toBe("color");
  expect(applyPreset).toHaveBeenCalledTimes(2);
  unmount();
});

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
