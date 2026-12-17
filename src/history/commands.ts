import { SceneError, type SceneStore } from '../scene/store';
import type { Document, Id, Node } from '../scene/types';
import { newId } from '../scene/ids';

/** Document-level collections that can be replaced wholesale by a patch. */
export type DocField = 'pages' | 'swatches' | 'textStyles' | 'assets';
const DOC_FIELDS: readonly DocField[] = ['pages', 'swatches', 'textStyles', 'assets'];

/** A JSON-serializable delta over the Document. */
export type Patch =
  | { op: 'add'; node: Node; parentId: Id | null; index: number }
  | { op: 'remove'; id: Id }
  | { op: 'reorder'; id: Id; index: number }
  /** Shallow-merges `set` into a node and deletes the keys in `unset`. */
  | { op: 'update'; id: Id; set: Record<string, unknown>; unset?: string[] }
  /** Replaces a Document-level collection. */
  | { op: 'doc'; field: DocField; value: unknown };

export interface Command {
  id: string;
  label: string;
  do: Patch[];
  undo: Patch[];
}

const clone = <T>(v: T): T => structuredClone(v);

export function makeCommand(label: string, doPatches: Patch[], undoPatches: Patch[]): Command {
  return { id: newId('cmd'), label, do: doPatches, undo: undoPatches };
}

/**
 * Applies one patch to the store and returns the patch that reverses it.
 * Throws SceneError (store unchanged by this patch) if it references a missing node.
 */
export function applyPatch(store: SceneStore, patch: Patch): Patch {
  switch (patch.op) {
    case 'add': {
      store.add(clone(patch.node), patch.parentId, patch.index);
      return { op: 'remove', id: patch.node.id };
    }
    case 'remove': {
      const node = store.get(patch.id);
      if (!node) throw new SceneError(`Node ${patch.id} not found`);
      const parentId = store.parentOf(patch.id);
      const index = store.childrenOf(parentId).indexOf(node);
      const snapshot = clone(node);
      store.remove(patch.id);
      return { op: 'add', node: snapshot, parentId, index };
    }
    case 'reorder': {
      const node = store.get(patch.id);
      if (!node) throw new SceneError(`Node ${patch.id} not found`);
      const index = store.childrenOf(store.parentOf(patch.id)).indexOf(node);
      store.reorder(patch.id, patch.index);
      return { op: 'reorder', id: patch.id, index };
    }
    case 'update': {
      const node = store.get(patch.id) as unknown as Record<string, unknown> | undefined;
      if (!node) throw new SceneError(`Node ${patch.id} not found`);
      const unset = patch.unset ?? [];
      const keys = [...Object.keys(patch.set), ...unset];
      for (const k of keys) {
        if (k === 'id' || k === 'type' || k === 'children') throw new SceneError(`Field "${k}" cannot be updated`);
      }
      const oldSet: Record<string, unknown> = {};
      const oldUnset: string[] = [];
      for (const k of keys) {
        if (k in node) oldSet[k] = clone(node[k]);
        else oldUnset.push(k);
      }
      store.update(patch.id, clone(patch.set));
      for (const k of unset) delete node[k];
      return { op: 'update', id: patch.id, set: oldSet, ...(oldUnset.length ? { unset: oldUnset } : {}) };
    }
    case 'doc': {
      if (!DOC_FIELDS.includes(patch.field)) throw new SceneError(`Unknown document field ${patch.field}`);
      const doc = store.document as unknown as Record<string, unknown>;
      const old = doc[patch.field];
      doc[patch.field] = clone(patch.value);
      return { op: 'doc', field: patch.field, value: clone(old) };
    }
  }
}

/**
 * Applies patches in order. If any patch fails, already-applied patches are reverted
 * and the error is rethrown, so the store is left unchanged. Returns the inverse
 * patches in the order they must be applied to undo the whole batch.
 */
export function applyPatches(store: SceneStore, patches: readonly Patch[]): Patch[] {
  const inverses: Patch[] = [];
  try {
    for (const p of patches) inverses.push(applyPatch(store, p));
  } catch (err) {
    for (let i = inverses.length - 1; i >= 0; i--) applyPatch(store, inverses[i]!);
    throw err;
  }
  return inverses.reverse();
}

export type { Document };
