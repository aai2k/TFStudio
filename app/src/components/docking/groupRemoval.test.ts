import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { renderNode } from "./DockingLayout.js";
import {
  cleanup as prune,
  makeGroup,
  makeSplit,
  moveToGroup,
  newTabId,
  removeTab,
  splitGroup,
  tabsIn,
} from "./treeUtils.js";
import { getLocale } from "../../constants/locales/index.js";
import { colorPalettes } from "../../constants/colorPalettes.js";
import type { DockNode, DockSplit } from "./treeUtils.js";

type Layout = DockNode | null;

const noop = () => {};
const ctx = {
  c: {
    ...colorPalettes["Dark Gray"]!,
    bg: "#1e1e1e", panel: "#252526", text: "#e0e0e0", textDim: "#9a9a9a", border: "#3c3c3c",
    accent: "#0a84ff", accentText: "#ffffff", error: "#f14c4c", warning: "#e0a030",
    success: "#3fb950", inputBg: "#2a2a2a", hover: "#2f2f2f", selection: "#0a84ff33",
  },
  theme: "dark", t: getLocale("en"), locale: "en", ribbonStyle: "colorful",
  setTree: noop, setInputDialog: noop, onCreateDesign: noop,
  dragActive: false, dragSrcGroupId: null, dragInsertRef: { current: null },
  dropTargetRef: { current: null }, forcedZone: null,
  handleTabClick: noop, handleTabClose: noop, handleTabDragStart: noop, handleGroupFocus: noop,
  hasActiveDesign: true, missingMaterialIds: [], onReplaceMaterials: noop,
};

// A tool the registry does not know draws a plain div with its id: a node of its own, whose
// identity says whether the window was mounted again.
const toolOf = (name: string) => `dock-test-${name}`;
const tab = (name: string) => ({ id: newTabId(), title: `Tab ${name}`, toolId: toolOf(name) });
const group = (...names: string[]) => makeGroup(names.map(tab));

const closeTab = (layout: Layout, name: string): Layout =>
  prune(removeTab(layout, tabsIn(layout).find(entry => entry.toolId === toolOf(name))!.id)[0]);

afterEach(cleanup);

/** The layout drawn as DockingLayout draws it, and a way to draw another in its place. */
function mount(first: Layout) {
  const view = render(renderNode(first, ctx));
  const windowOf = (name: string): HTMLElement | null => {
    const found = [...view.container.querySelectorAll("div")].filter(
      (div) => div.children.length === 0 && div.textContent === toolOf(name),
    );
    expect(found.length, `${name} is drawn once`).toBeLessThanOrEqual(1);
    return found[0] ?? null;
  };
  return { view, windowOf, draw: (layout: Layout) => view.rerender(renderNode(layout, ctx)) };
}

describe("closing a dock group", () => {
  it("leaves the window in the group beside it mounted, whichever side goes", () => {
    const side = makeSplit("h", [group("a"), group("b")]);
    const { windowOf, draw } = mount(side);
    const left = windowOf("a");
    const right = windowOf("b");
    expect(left && right).toBeTruthy();

    draw(closeTab(side, "b"));
    expect(windowOf("b")).toBeNull();
    expect(windowOf("a")).toBe(left);

    // The left group going moves the right one to the first place, which used to mount it again.
    draw(side);
    const again = windowOf("b");
    draw(closeTab(side, "a"));
    expect(windowOf("a")).toBeNull();
    expect(windowOf("b")).toBe(again);
  });

  it("leaves the windows beside a nested split mounted", () => {
    const nested = makeSplit("h", [group("a"), makeSplit("v", [group("b"), group("c")])]);
    const { windowOf, draw } = mount(nested);
    const [a, b] = [windowOf("a"), windowOf("b")];

    const withoutC = closeTab(nested, "c");
    draw(withoutC);
    expect(windowOf("c")).toBeNull();
    expect(windowOf("a")).toBe(a);
    expect(windowOf("b")).toBe(b);

    draw(closeTab(withoutC, "a"));
    expect(windowOf("a")).toBeNull();
    expect(windowOf("b")).toBe(b);
  });

  it("keeps the middle and last groups mounted when the first of three goes", () => {
    const three = makeSplit("h", [group("a"), group("b"), group("c")]);
    const { windowOf, draw } = mount(three);
    const [b, c] = [windowOf("b"), windowOf("c")];
    draw(closeTab(three, "a"));
    expect(windowOf("b")).toBe(b);
    expect(windowOf("c")).toBe(c);
  });

  it("leaves the group in a split of its own that draws no divider and fills the area", () => {
    const side = makeSplit("h", [group("a"), group("b")]);
    const alone = closeTab(side, "b") as DockSplit;
    expect(alone.type).toBe("split");
    expect(alone.id).toBe(side.id);
    expect(alone.children).toHaveLength(1);
    expect(alone.sizes).toEqual([100]);

    const { view, windowOf } = mount(alone);
    expect(windowOf("a")).toBeTruthy();
    const split = view.container.firstElementChild as HTMLElement;
    expect(split.children).toHaveLength(1);
    expect((split.children[0] as HTMLElement).getAttribute("style")).toMatch(/width: calc\(100% [-+] 0px\)/);
  });

  it("still empties the layout when the last tab goes", () => {
    const side = makeSplit("h", [group("a"), group("b")]);
    expect(closeTab(closeTab(side, "b"), "a")).toBeNull();
    expect(prune(makeSplit("h", [makeGroup([]), makeGroup([])]))).toBeNull();
    const { view, draw } = mount(side);
    draw(null);
    expect(view.container.childElementCount).toBe(0);
  });
});

describe("splitting the group a closed neighbour left alone", () => {
  const alone = () => {
    const side = makeSplit("h", [group("a"), group("b")]);
    return closeTab(side, "b") as DockSplit;
  };

  it("joins the split it is in, turned to the new direction", () => {
    const layout = alone();
    const only = layout.children[0]!;
    for (const [direction, edge] of [["h", "end"], ["v", "start"], ["h", "start"]] as const) {
      const split = splitGroup(layout, only.id, direction, edge, tab("d")) as DockSplit;
      expect(split.id).toBe(layout.id);
      expect(split.direction).toBe(direction);
      expect(split.children).toHaveLength(2);
      expect(split.sizes).toEqual([50, 50]);
      expect(split.children[edge === "start" ? 1 : 0]!.id).toBe(only.id);
    }
  });

  it("keeps the group mounted, and splitting and closing again does not nest the layout", () => {
    const layout = alone();
    const { windowOf, draw } = mount(layout);
    const kept = windowOf("a");
    const depth = (node: DockNode): number =>
      node.type === "tabs" ? 0 : 1 + Math.max(...node.children.map(depth));

    let current = splitGroup(layout, layout.children[0]!.id, "v", "end", tab("d")) as DockSplit;
    draw(current);
    expect(windowOf("d")).toBeTruthy();
    expect(windowOf("a")).toBe(kept);
    for (let round = 0; round < 5; round++) {
      current = closeTab(current, "d") as DockSplit;
      current = splitGroup(current, current.children[0]!.id, round % 2 ? "h" : "v", "end", tab("d")) as DockSplit;
      draw(current);
      expect(windowOf("a")).toBe(kept);
    }
    expect(depth(current)).toBe(1);
  });

  it("makes a split for a lone group at the root, as before", () => {
    const lone = group("a");
    const split = splitGroup(lone, lone.id, "h", "end", tab("b")) as DockSplit;
    expect(split.type).toBe("split");
    expect(split.children).toHaveLength(2);
  });
});

describe("moving a tab into the group beside", () => {
  it("leaves the group that took it mounted", () => {
    const side = makeSplit("h", [group("a"), group("b")]);
    const { view, windowOf, draw } = mount(side);
    const pane = (view.container.firstElementChild as HTMLElement).children[0];
    const moved = moveToGroup(side, tabsIn(side)[1]!.id, side.children[0]!.id);
    expect(tabsIn(moved)).toHaveLength(2);
    draw(moved!);
    expect((view.container.firstElementChild as HTMLElement).children[0]).toBe(pane);
    expect(windowOf("b")).toBeTruthy();
  });
});
