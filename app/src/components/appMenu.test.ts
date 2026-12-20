import { describe, expect, it } from "vitest";
import { appMenuItems } from "./Toolbar.js";
import { WINDOW_REGISTRY } from "./docking/windowRegistry.js";
import { getLocale } from "../constants/locales/index.js";

type Item = { action?: string; children?: Item[] };
const actions = (items: Item[]): string[] =>
  items.flatMap((item) => [...(item.action ? [item.action] : []), ...actions(item.children ?? [])]);

const DEVELOPMENT = ["reload", "toggle-devtools", "tool:deep-synthesis"];

describe("the development items of the app menu", () => {
  it("are offered where development is allowed, and each tool they name has a window", () => {
    const offered = actions(appMenuItems(getLocale("en"), true, false));
    expect(offered).not.toContain("tool:optimizer-benchmark");
    for (const action of DEVELOPMENT) expect(offered).toContain(action);
    for (const action of offered.filter((a) => a.startsWith("tool:"))) {
      const entry = Object.entries(WINDOW_REGISTRY).find(([id]) => id === action.slice(5))?.[1];
      expect(entry && "component" in entry && entry.component, action).toBeTruthy();
    }
  });

  it("are left out where it is not", () => {
    const offered = actions(appMenuItems(getLocale("en"), false, false));
    for (const action of DEVELOPMENT) expect(offered).not.toContain(action);
  });
});
