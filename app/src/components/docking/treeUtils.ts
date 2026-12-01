// Pure layout tree manipulation — no React, no side effects.
//
// Tree node shapes:
//   { type: 'split', id, direction: 'h'|'v', sizes: [num...], children: [Node...] }
//   { type: 'tabs',  id, activeTab: number,  tabs: [{ id, title, toolId }]        }

export type DockTab = { id: string; title: string; toolId: string };
export type DockDirection = 'h' | 'v';
export type DockSide = 'start' | 'end';
export type DockGroup = { type: 'tabs'; id: string; activeTab: number; tabs: DockTab[]; children?: undefined };
export type DockSplit = { type: 'split'; id: string; direction: DockDirection; sizes: number[]; children: DockNode[] };
export type DockNode = DockGroup | DockSplit;
type Tree = DockNode | null | undefined;

let _seq = 1;
export const uid = () => 'n' + (_seq++);

let _tabSeq = 1;
export const newTabId = () => 't' + (_tabSeq++);

// Re-key a restored layout tree so every node/tab id is freshly drawn from THIS
// session's counters (H7). A saved layout carries ids from the session that
// created it ('n1','t3','p101'…), but the module-level seq counters reset to
// their initial value on each launch — so without re-keying, the next
// newly-created node or tab reuses an id already present in the restored tree.
// That makes addTab/setSizes/setActiveTab mutate BOTH matching nodes and yields
// duplicate React keys. Re-keying with the live generators also advances the
// counters past every id now in the tree, so future ids can't collide either.
export function rekeyTree<Node extends Tree>(node: Node, tabId: (tab: DockTab) => string = newTabId): Node {
  if (!node) return node;
  if (node.type === 'tabs') {
    return { ...node, id: uid(), tabs: (node.tabs || []).map(t => ({ ...t, id: tabId(t) })) } as Node;
  }
  if (node.type === 'split') {
    return { ...node, id: uid(), children: (node.children || []).map(child => rekeyTree(child, tabId)) } as Node;
  }
  return { ...(node as DockNode), id: uid() } as Node;
}

export function makeGroup(tabs: DockTab[] = [], activeTab = 0): DockGroup {
  return { type: 'tabs', id: uid(), tabs, activeTab };
}

export function makeSplit(direction: DockDirection, children: DockNode[]): DockSplit {
  const sizes = children.map(() => 100 / children.length);
  return { type: 'split', id: uid(), direction, children, sizes };
}

// Walk every node, returning a new tree. fn receives the node BEFORE recursing children.
function walk(tree: Tree, fn: (node: DockNode) => DockNode | null): DockNode | null {
  if (!tree) return null;
  const mapped = fn(tree);
  if (!mapped) return null;
  if (mapped.children) {
    return { ...mapped, children: mapped.children.map(c => walk(c, fn)).filter((child): child is DockNode => Boolean(child)) };
  }
  return mapped;
}

// Give the tabs of `tree` the ids the same tools already hold in `open`, so a
// layout preset or a restore keeps the controls of every tool it leaves open: a
// tab id names one open copy of a tool, and the session stores key on it. Each
// id is handed out once; a tool the layout adds keeps the id it was built with.
export function adoptTabIds(tree: Tree, open: readonly DockTab[]) {
  const spare = new Map<string, string[]>();
  for (const tab of open) {
    if (!spare.has(tab.toolId)) spare.set(tab.toolId, []);
    spare.get(tab.toolId)!.push(tab.id);
  }
  const adopt = (tab: DockTab) => ({ ...tab, id: (spare.get(tab.toolId) || []).shift() || tab.id });
  return walk(tree, n => (n.type === 'tabs' ? { ...n, tabs: n.tabs.map(adopt) } : n));
}

// Depth-first search returning the first node matching pred, or null.
function findFirst<Node extends DockNode>(tree: Tree, pred: (node: DockNode) => node is Node): Node | null;
function findFirst(tree: Tree, pred: (node: DockNode) => boolean): DockNode | null;
function findFirst(tree: Tree, pred: (node: DockNode) => boolean): DockNode | null {
  if (!tree) return null;
  if (pred(tree)) return tree;
  if (tree.children) for (const c of tree.children) { const r = findFirst(c, pred); if (r) return r; }
  return null;
}

export const findNode = (tree: Tree, id: string) => findFirst(tree, n => n.id === id);

export const findFirstGroup = (tree: Tree) => findFirst(tree, (n): n is DockGroup => n.type === 'tabs');

export const groupForTab = (tree: Tree, tabId: string) =>
  findFirst(tree, (n): n is DockGroup => n.type === 'tabs' && n.tabs.some(t => t.id === tabId));

// Every tab in the tree, including the tabs of groups that are not showing. A
// tab is one open copy of its tool: its id is what a session store keys the
// window's controls on, and its toolId is what the tool list reports.
export function tabsIn(tree: Tree): DockTab[] {
  if (!tree) return [];
  if (tree.type === 'tabs') return [...tree.tabs];
  return (tree.children || []).flatMap(child => tabsIn(child));
}

export function setActiveTab(tree: Tree, groupId: string, idx: number) {
  return walk(tree, n => n.id === groupId && n.type === 'tabs' ? { ...n, activeTab: idx } : n);
}

export function setSizes(tree: Tree, nodeId: string, newSizes: number[]) {
  return walk(tree, n => n.id === nodeId && n.type === 'split' ? { ...n, sizes: newSizes } : n);
}

export function resizeAdjacentSizes(sizes: number[], dividerIdx: number, deltaPct: number, minSize = 5) {
  const next = [...sizes];
  const pairTotal = sizes[dividerIdx]! + sizes[dividerIdx + 1]!;
  const effectiveMin = Math.min(minSize, pairTotal / 2);
  const first = Math.max(
    effectiveMin,
    Math.min(pairTotal - effectiveMin, sizes[dividerIdx]! + deltaPct),
  );
  next[dividerIdx] = first;
  next[dividerIdx + 1] = pairTotal - first;
  return next;
}

export function addTab(tree: Tree, groupId: string, tab: DockTab) {
  return walk(tree, n => {
    if (n.id !== groupId || n.type !== 'tabs') return n;
    return { ...n, tabs: [...n.tabs, tab], activeTab: n.tabs.length };
  });
}

// Returns [newTree, removedTab | null]
export function removeTab(tree: Tree, tabId: string): [Tree, DockTab | null] {
  const group = groupForTab(tree, tabId);
  if (!group) return [tree, null];
  const idx = group.tabs.findIndex(t => t.id === tabId);
  const tab = group.tabs[idx]!;
  const newTabs = group.tabs.filter(t => t.id !== tabId);
  // Closing a tab to the LEFT of the active one shifts the active tab's index
  // down by one — decrement so the SAME tab stays selected (the old code only
  // clamped to the new length, so removing a left neighbour silently jumped the
  // selection to the next tab).
  let activeTab = group.activeTab;
  if (idx < activeTab) activeTab -= 1;
  activeTab = Math.min(activeTab, Math.max(0, newTabs.length - 1));
  const newGroup = { ...group, tabs: newTabs, activeTab };
  const newTree = walk(tree, n => n.id === group.id ? newGroup : n);
  return [newTree, tab];
}

// Remove empty groups and splits that hold nothing. A split keeps its place when
// all but one of its children are gone: the child that is left stays a child of
// the same split, under the same keys, so React keeps the tools in it mounted. A
// split replaced by its only child changes the element type at that place, and
// everything below it would mount again: a running refinement ends when the
// group beside it is closed or torn off. The split with one child draws no
// divider and gives the child the whole area. When siblings remain, preserve
// their relative proportions and normalize them back to 100%.
export function cleanup(tree: Tree): DockNode | null {
  if (!tree) return null;
  if (tree.type === 'tabs') return tree.tabs.length === 0 ? null : tree;
  if (tree.type !== 'split') return tree;
  const cleaned = tree.children.map(cleanup);
  const children = cleaned.filter((child): child is DockNode => Boolean(child));
  if (children.length === 0) return null;
  const keptSizes = cleaned.reduce<number[]>((out, child, index) => {
    if (child) out.push(Number(tree.sizes?.[index]));
    return out;
  }, []);
  const total = keptSizes.reduce((sum, size) => sum + size, 0);
  const validSizes = keptSizes.every(size => Number.isFinite(size) && size >= 0) && total > 0;
  const sizes = validSizes
    ? keptSizes.map(size => size * 100 / total)
    : children.map(() => 100 / children.length);
  return { ...tree, children, sizes };
}

// Split groupId, insert a new tab group on 'side' ('start'|'end') along 'direction' ('h'|'v').
//
// The `replaced` flag is critical: walk() recurses into the returned node's children,
// which includes the original `n`. Without the flag, fn would match `n` again on the
// next recursion and produce an infinite chain of splits.
//
// A split that holds only the target group (what closing its sibling left) takes
// the new group in beside it and turns to `direction`, instead of getting another
// split below it. The group then keeps its place in the tree and its tools stay
// mounted, and splitting and closing over and over does not nest the layout one
// level deeper each time.
export function splitGroup(tree: Tree, targetGroupId: string, direction: DockDirection, side: DockSide, tab: DockTab) {
  const newGroup = makeGroup([tab]);
  let replaced = false;
  return walk(tree, n => {
    if (replaced) return n;
    const only = n.type === 'split' && n.children.length === 1 ? n.children[0] : null;
    if (only && only.id === targetGroupId && only.type === 'tabs') {
      replaced = true;
      const children = side === 'start' ? [newGroup, only] : [only, newGroup];
      return { ...(n as DockSplit), direction, children, sizes: children.map(() => 100 / children.length) };
    }
    if (n.id === targetGroupId && n.type === 'tabs') {
      replaced = true;
      const children = side === 'start' ? [newGroup, n] : [n, newGroup];
      return makeSplit(direction, children);
    }
    return n;
  });
}

// Detach a tab, prune the vacated tree, then hand it to `place` for reinsertion.
// If the target group survived the prune, `place(cleanTree, tab)` positions the
// tab; otherwise the target was itself the dragged tab, so it lands in the first
// remaining group (or a fresh group when the tree is now empty).
function relocateTab(tree: Tree, tabId: string, targetGroupId: string, place: (tree: DockNode, tab: DockTab) => DockNode | null) {
  const [detached, tab] = removeTab(tree, tabId);
  if (!tab) return tree;
  const pruned = cleanup(detached);
  if (!pruned) return makeGroup([tab]);
  if (findNode(pruned, targetGroupId)) return place(pruned, tab);
  const first = findFirstGroup(pruned);
  return first ? addTab(pruned, first.id, tab) : makeGroup([tab]);
}

// Move tab to an existing group (center drop).
export function moveToGroup(tree: Tree, tabId: string, targetGroupId: string) {
  return relocateTab(tree, tabId, targetGroupId, (t, tab) => addTab(t, targetGroupId, tab));
}

// Move tab to split an existing group (edge drop).
export function moveToSplit(tree: Tree, tabId: string, targetGroupId: string, direction: DockDirection, side: DockSide) {
  return relocateTab(tree, tabId, targetGroupId, (t, tab) => splitGroup(t, targetGroupId, direction, side, tab));
}

// Reorder tabs within a group (drag tab to a different position in the same group).
export function reorderTab(tree: Tree, groupId: string, fromIdx: number, toIdx: number) {
  return walk(tree, n => {
    if (n.id !== groupId || n.type !== 'tabs') return n;
    const tabs = [...n.tabs];
    const [moved] = tabs.splice(fromIdx, 1);
    tabs.splice(toIdx, 0, moved!);
    return { ...n, tabs, activeTab: toIdx };
  });
}
