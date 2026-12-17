import type { Patch } from '../history/commands';
import { isLocked } from '../scene/lock';
import { SceneError, type SceneStore } from '../scene/store';
import type { Id, Layer, Node } from '../scene/types';

export type DropPosition = 'before' | 'after' | 'inside';

export interface LayerRow {
  id: Id;
  name: string;
  kind: 'layer' | Exclude<Node, Layer>['type'];
  depth: number;
  parentId: Id | null;
  /** Index in the parent's `children` (draw order, last is on top). */
  index: number;
  hasChildren: boolean;
  isContainer: boolean;
  expanded: boolean;
  visible: boolean;
  locked: boolean;
  /** Locked itself or through an ancestor Layer. */
  effectivelyLocked: boolean;
  /** Hidden itself or through an ancestor Layer. */
  effectivelyHidden: boolean;
  opacity: number;
}

const isLayer = (n: Node): n is Layer => !('type' in n);
const isContainer = (n: Node): boolean => isLayer(n) || n.type === 'group';

function displayName(n: Node): string {
  if (isLayer(n)) return n.name;
  if (n.type === 'text' && n.text) return n.text.slice(0, 24);
  return `${n.type[0]!.toUpperCase()}${n.type.slice(1)} ${n.id}`;
}

/**
 * Flattens the scene into tree rows, front-most first (reverse draw order), so the
 * top of the panel is the top of the stack. Collapsed containers hide their children.
 * Only ids in `collapsed` are collapsed; everything else is expanded.
 */
export function buildRows(store: SceneStore, collapsed: ReadonlySet<Id> = new Set()): LayerRow[] {
  const rows: LayerRow[] = [];
  const walk = (children: readonly Node[], parentId: Id | null, depth: number, hidden: boolean, locked: boolean) => {
    for (let i = children.length - 1; i >= 0; i--) {
      const n = children[i]!;
      const layer = isLayer(n);
      const nodeHidden = layer ? !n.visible : false;
      const nodeLocked = layer ? n.locked : false;
      const container = isContainer(n);
      const kids = container ? (n as Layer).children : [];
      const isOpen = container && !collapsed.has(n.id);
      rows.push({
        id: n.id,
        name: displayName(n),
        kind: layer ? 'layer' : n.type,
        depth,
        parentId,
        index: i,
        hasChildren: kids.length > 0,
        isContainer: container,
        expanded: isOpen,
        visible: layer ? n.visible : true,
        locked: nodeLocked,
        effectivelyLocked: locked || nodeLocked,
        effectivelyHidden: hidden || nodeHidden,
        opacity: n.opacity,
      });
      if (isOpen) walk(kids, n.id, depth + 1, hidden || nodeHidden, locked || nodeLocked);
    }
  };
  walk(store.document.layers, null, 0, false, false);
  return rows;
}

/** Clamps to [0, 1]; non-finite input becomes 1. */
export function clampOpacity(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.min(1, Math.max(0, v));
}

function requireNode(store: SceneStore, id: Id): Node {
  const n = store.get(id);
  if (!n) throw new SceneError(`Node ${id} not found`);
  return n;
}

/** Patches that flip a Layer's visibility (Req 5.2). Visibility applies to Layers only. */
export function toggleVisibilityPatches(store: SceneStore, id: Id): Patch[] {
  const n = requireNode(store, id);
  if (!isLayer(n)) throw new SceneError('Only Layers have visibility');
  return [{ op: 'update', id, set: { visible: !n.visible } }];
}

/** Patches that flip a Layer's lock. Always allowed, so a locked Layer can be unlocked. */
export function toggleLockPatches(store: SceneStore, id: Id): Patch[] {
  const n = requireNode(store, id);
  if (!isLayer(n)) throw new SceneError('Only Layers can be locked');
  return [{ op: 'update', id, set: { locked: !n.locked } }];
}

/** Patches that set opacity, clamped to [0, 1] (Req 5.4). */
export function setOpacityPatches(store: SceneStore, id: Id, opacity: number): Patch[] {
  requireNode(store, id);
  return [{ op: 'update', id, set: { opacity: clampOpacity(opacity) } }];
}

/** True if `ancestorId` is `id` or contains it. */
function isSelfOrDescendant(store: SceneStore, ancestorId: Id, id: Id | null): boolean {
  let cur = id;
  while (cur !== null) {
    if (cur === ancestorId) return true;
    cur = store.parentOf(cur);
  }
  return false;
}

/**
 * Patches that move `id` under `newParentId` so it ends at `newIndex` among the new
 * siblings (draw order). Same parent uses a single reorder; a new parent uses
 * remove + add. Throws SceneError for invalid targets (Layers must stay top-level,
 * no moving into itself or a non-container).
 */
export function movePatches(store: SceneStore, id: Id, newParentId: Id | null, newIndex: number): Patch[] {
  const node = requireNode(store, id);
  if ((newParentId === null) !== isLayer(node)) {
    throw new SceneError(newParentId === null ? 'Only Layers can be top-level' : 'Layers cannot be nested');
  }
  if (newParentId !== null) {
    const target = requireNode(store, newParentId);
    if (!isContainer(target)) throw new SceneError(`Node ${newParentId} cannot have children`);
    if (isSelfOrDescendant(store, id, newParentId)) throw new SceneError('Cannot move a node into itself');
  }
  const oldParent = store.parentOf(id);
  if (oldParent === newParentId) {
    const max = store.childrenOf(newParentId).length - 1;
    const idx = Math.min(Math.max(0, newIndex), max);
    return idx === store.childrenOf(newParentId).indexOf(node) ? [] : [{ op: 'reorder', id, index: idx }];
  }
  const max = store.childrenOf(newParentId).length;
  const idx = Math.min(Math.max(0, newIndex), max);
  return [
    { op: 'remove', id },
    { op: 'add', node: structuredClone(node), parentId: newParentId, index: idx },
  ];
}

export interface DropTarget { parentId: Id | null; index: number }

/**
 * Resolves a drop in the panel into a destination. The panel shows front-most first,
 * so 'before' (visually above) means a higher draw index than the hovered row.
 * Returns null when the drop is not allowed.
 */
export function resolveDrop(store: SceneStore, dragId: Id, overId: Id, position: DropPosition): DropTarget | null {
  const drag = store.get(dragId);
  const over = store.get(overId);
  if (!drag || !over || dragId === overId) return null;
  if (isSelfOrDescendant(store, dragId, overId)) return null;

  let parentId: Id | null;
  let index: number;
  if (position === 'inside') {
    if (!isContainer(over)) return null;
    parentId = overId;
    index = (over as Layer).children.length; // on top
  } else {
    parentId = store.parentOf(overId);
    const siblings = store.childrenOf(parentId);
    const overIdx = siblings.indexOf(over);
    index = position === 'before' ? overIdx + 1 : overIdx;
    // Removing the dragged node from the same list shifts later indices down by one.
    if (store.parentOf(dragId) === parentId && siblings.indexOf(drag) < index) index -= 1;
  }
  if ((parentId === null) !== isLayer(drag)) return null;
  // Locked destinations reject the drop (editing inside a locked Layer is not allowed).
  if (parentId !== null && isLocked(store, parentId)) return null;
  if (isLocked(store, dragId)) return null;
  return { parentId, index };
}
