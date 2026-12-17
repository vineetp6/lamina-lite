import { SceneError, type SceneStore } from './store';
import type { Id, Layer } from './types';
import type { Patch } from '../history/commands';

/** Thrown when an edit targets a node inside a locked Layer (Req 5.3). */
export class LockedError extends SceneError {
  constructor(id: Id) {
    super(`Node ${id} is locked`);
    this.name = 'LockedError';
  }
}

/** Layer fields that stay editable on a locked Layer, so it can be unlocked, shown or renamed. */
const LAYER_META_KEYS = new Set(['locked', 'visible', 'name']);

/** True if the node, or any ancestor Layer, is locked. Missing ids are not locked. */
export function isLocked(store: SceneStore, id: Id | null): boolean {
  let cur: Id | null = id;
  while (cur !== null && store.has(cur)) {
    const node = store.get(cur)!;
    if (!('type' in node) && (node as Layer).locked) return true;
    cur = store.parentOf(cur);
  }
  return false;
}

/** A node can be selected only when it is not inside a locked Layer. */
export function canSelect(store: SceneStore, id: Id): boolean {
  return store.has(id) && !isLocked(store, id);
}

/** Drops locked (and missing) ids from a selection. */
export function filterSelectable(store: SceneStore, ids: readonly Id[]): Id[] {
  return ids.filter((id) => canSelect(store, id));
}

/** Throws LockedError if the node is inside a locked Layer. */
export function assertEditable(store: SceneStore, id: Id | null): void {
  if (id !== null && isLocked(store, id)) throw new LockedError(id);
}

/**
 * Edit-entry guard: throws LockedError if any patch targets a node inside a locked Layer.
 * Adds are checked against their parent. Updates limited to `locked`, `visible` and
 * `name` on a Layer pass, so a locked Layer can be unlocked. Document-level patches pass.
 * Nothing is applied here, so a rejection leaves the Scene Graph unchanged.
 */
export function assertPatchesEditable(store: SceneStore, patches: readonly Patch[]): void {
  for (const p of patches) {
    switch (p.op) {
      case 'add':
        assertEditable(store, p.parentId);
        break;
      case 'remove':
      case 'reorder':
        assertEditable(store, p.id);
        break;
      case 'update': {
        const node = store.get(p.id);
        const keys = [...Object.keys(p.set), ...(p.unset ?? [])];
        const metaOnly =
          node !== undefined && !('type' in node) && keys.every((k) => LAYER_META_KEYS.has(k));
        if (!metaOnly) assertEditable(store, p.id);
        break;
      }
      case 'doc':
        break;
    }
  }
}
