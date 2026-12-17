import type { Patch } from '../history/commands';
import type { History } from '../history/history';
import { newId } from './ids';
import { SceneError, type SceneStore } from './store';
import type { Id, Layer, Matrix, Node, Page } from './types';

type Obj = Exclude<Node, Layer>;

// Multi-page management (Req 22). React-free. Every operation is one History Command.
// Pages sit side by side on the Workspace. Content moves with its Page. Edits that need
// to move content inside a locked Layer are rejected by History with a LockedError.

export const PAGE_GAP = 40;
export const DEFAULT_PAGE_SIZE = { w: 800, h: 600 };

/** Thrown when a page operation is invalid (unknown page, bad size, deleting the last Page). */
export class PageError extends SceneError {
  constructor(message: string) {
    super(message);
    this.name = 'PageError';
  }
}

function requirePage(pages: readonly Page[], id: Id): number {
  const i = pages.findIndex((p) => p.id === id);
  if (i < 0) throw new PageError(`Page ${id} not found`);
  return i;
}

function assertSize(w: number, h: number): void {
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    throw new PageError('Page size must be positive and finite');
  }
}

/** Top-level nodes (children of Layers) that belong to a Page. Groups carry their children. */
function pageContent(store: SceneStore, pageId: Id): { layer: Layer; node: Obj }[] {
  const out: { layer: Layer; node: Obj }[] = [];
  for (const layer of store.document.layers) {
    for (const node of layer.children) if ('pageId' in node && node.pageId === pageId) out.push({ layer, node });
  }
  return out;
}

function translated(m: Matrix, dx: number, dy: number): Matrix {
  return [m[0], m[1], m[2], m[3], m[4] + dx, m[5] + dy];
}

/** Update patches that translate a Page's content. */
function moveContent(store: SceneStore, pageId: Id, dx: number, dy: number): Patch[] {
  if (dx === 0 && dy === 0) return [];
  return pageContent(store, pageId).map(({ node }) => ({
    op: 'update' as const, id: node.id, set: { transform: translated(node.transform, dx, dy) },
  }));
}

/** Pushes pages right, in array order, so each starts at least PAGE_GAP after the previous one. */
function pushApart(pages: Page[]): void {
  for (let i = 1; i < pages.length; i++) {
    const prev = pages[i - 1]!;
    const min = prev.x + prev.w + PAGE_GAP;
    if (pages[i]!.x < min) pages[i]!.x = min;
  }
}

/** Patches that move content of every page whose position differs between `before` and `after`. */
function relocationPatches(store: SceneStore, before: readonly Page[], after: readonly Page[]): Patch[] {
  const patches: Patch[] = [];
  for (const next of after) {
    const old = before.find((p) => p.id === next.id);
    if (old) patches.push(...moveContent(store, next.id, next.x - old.x, next.y - old.y));
  }
  return patches;
}

function commit(history: History, store: SceneStore, label: string, before: Page[], after: Page[], extra: Patch[] = [], tail: Patch[] = []): void {
  history.run(label, [
    ...extra,
    ...relocationPatches(store, before, after),
    { op: 'doc', field: 'pages', value: after },
    ...tail,
  ]);
}

/** Adds a Page at the right end of the Workspace. Returns its id. */
export function addPage(history: History, store: SceneStore, opts: { name?: string; w?: number; h?: number } = {}): Id {
  const before = store.document.pages;
  const w = opts.w ?? DEFAULT_PAGE_SIZE.w;
  const h = opts.h ?? DEFAULT_PAGE_SIZE.h;
  assertSize(w, h);
  const right = before.reduce((m, p) => Math.max(m, p.x + p.w), -PAGE_GAP);
  const page: Page = {
    id: newId('pg'), name: opts.name ?? `Page ${before.length + 1}`,
    x: before.length ? right + PAGE_GAP : 0, y: before.length ? Math.min(...before.map((p) => p.y)) : 0,
    w, h, grid: { margins: { t: 0, r: 0, b: 0, l: 0 }, columns: 1, gutter: 0 },
  };
  history.run('Add page', [{ op: 'doc', field: 'pages', value: [...structuredClone(before), page] }]);
  return page.id;
}

/** Deep-clones a node with fresh ids; records old to new ids in `map`. */
function cloneNode(node: Node, pageId: Id, dx: number, dy: number, map: Map<Id, Id>, top: boolean): Node {
  const copy = structuredClone(node) as Node;
  const walk = (n: Node, isTop: boolean) => {
    const id = newId('n');
    map.set(n.id, id);
    n.id = id;
    if ('pageId' in n) {
      n.pageId = pageId;
      if (isTop) n.transform = translated(n.transform, dx, dy);
    }
    if ('children' in n) for (const c of n.children) walk(c, false);
  };
  walk(copy, top);
  return copy;
}

/** Inserts a copy (with new ids for all content) right after `id`. Returns the new Page id. */
export function duplicatePage(history: History, store: SceneStore, id: Id): Id {
  const before = structuredClone(store.document.pages);
  const at = requirePage(before, id);
  const src = before[at]!;
  const copy: Page = {
    ...structuredClone(src), id: newId('pg'), name: `${src.name} copy`, x: src.x + src.w + PAGE_GAP,
  };
  const after = structuredClone(before);
  after.splice(at + 1, 0, copy);
  pushApart(after);
  const placed = after[at + 1]!;

  const map = new Map<Id, Id>();
  const adds: Patch[] = [];
  for (const { layer, node } of pageContent(store, id)) {
    const clone = cloneNode(node, placed.id, placed.x - src.x, placed.y - src.y, map, true);
    adds.push({ op: 'add', node: clone, parentId: layer.id, index: layer.children.length + adds.filter((a) => a.op === 'add' && a.parentId === layer.id).length });
  }
  // Keep clip frame references pointing inside the copy.
  for (const a of adds) {
    if (a.op !== 'add') continue;
    const fix = (n: Node) => {
      if ('type' in n && n.type === 'image' && n.clipFrameId && map.has(n.clipFrameId)) n.clipFrameId = map.get(n.clipFrameId)!;
      if ('children' in n) n.children.forEach(fix);
    };
    fix(a.node);
  }
  commit(history, store, 'Duplicate page', before, after, [], adds);
  return placed.id;
}

/** Moves a Page to `newIndex` and re-lays pages out left to right. Content moves with each Page. */
export function reorderPage(history: History, store: SceneStore, id: Id, newIndex: number): void {
  const before = structuredClone(store.document.pages);
  const at = requirePage(before, id);
  if (!Number.isInteger(newIndex) || newIndex < 0 || newIndex >= before.length) {
    throw new PageError(`Index ${newIndex} out of range`);
  }
  if (newIndex === at) return;
  const after = structuredClone(before);
  const [moved] = after.splice(at, 1);
  after.splice(newIndex, 0, moved!);
  let x = Math.min(...before.map((p) => p.x));
  for (const p of after) {
    p.x = x;
    x += p.w + PAGE_GAP;
  }
  commit(history, store, 'Reorder page', before, after);
}

/** Resizes a Page (its top-left stays put) and pushes later Pages right if they would overlap. */
export function resizePage(history: History, store: SceneStore, id: Id, w: number, h: number): void {
  assertSize(w, h);
  const before = structuredClone(store.document.pages);
  const at = requirePage(before, id);
  const after = structuredClone(before);
  after[at]!.w = w;
  after[at]!.h = h;
  pushApart(after);
  commit(history, store, 'Resize page', before, after);
}

/** Deletes a Page and its content. Throws PageError if it is the only Page (Req 22.3). */
export function deletePage(history: History, store: SceneStore, id: Id): void {
  const before = store.document.pages;
  const at = requirePage(before, id);
  if (before.length <= 1) throw new PageError('Cannot delete the only Page');
  const removals: Patch[] = pageContent(store, id).map(({ node }) => ({ op: 'remove' as const, id: node.id }));
  const after = structuredClone(before);
  after.splice(at, 1);
  history.run('Delete page', [...removals, { op: 'doc', field: 'pages', value: after }]);
}
