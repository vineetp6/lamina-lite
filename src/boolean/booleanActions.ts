import type { History } from '../history/history';
import type { Patch } from '../history/commands';
import type { SceneStore } from '../scene/store';
import type { Id, Layer, Node } from '../scene/types';
import { booleanOp, type BooleanOp, type BooleanOperand } from './booleanEngine';

export const EMPTY_RESULT_MESSAGE = 'The result of the Boolean operation is empty. The shapes were removed.';

const LABELS: Record<BooleanOp, string> = {
  union: 'Union', subtract: 'Subtract', intersect: 'Intersect', exclude: 'Exclude',
};
export const BOOLEAN_OPS: readonly BooleanOp[] = ['union', 'subtract', 'intersect', 'exclude'];

export type BooleanActionResult =
  | { status: 'applied'; resultIds: Id[] }
  | { status: 'empty'; message: string }
  | { status: 'disabled'; message: string };

const isShape = (n: Node | undefined): n is BooleanOperand =>
  !!n && 'type' in n && (n.type === 'path' || n.type === 'rect' || n.type === 'ellipse' || n.type === 'polygon' || n.type === 'line');

/** Selected ids that are Paths or Primitives, in Document (back-to-front) order. */
function operandIds(store: SceneStore, ids: readonly Id[]): Id[] {
  const wanted = new Set(ids);
  const out: Id[] = [];
  const walk = (children: readonly Node[]) => {
    for (const n of children) {
      if (wanted.has(n.id) && isShape(n)) out.push(n.id);
      if ('children' in n) walk(n.children);
    }
  };
  walk(store.document.layers);
  return out;
}

function layerOf(store: SceneStore, id: Id): Layer {
  let cur: Id = id;
  for (;;) {
    const parent = store.parentOf(cur);
    if (parent === null) return store.get(cur) as Layer;
    cur = parent;
  }
}

/** Boolean menu items are enabled only with two or more shapes selected (Req 15.4). */
export function isBooleanEnabled(store: SceneStore, selection: readonly Id[]): boolean {
  return operandIds(store, selection).length >= 2;
}

/**
 * Applies a Boolean operation to the selection as ONE Command: the operands are removed and the
 * result Paths added where the front-most operand was, so undo restores the operands (Req 15.2).
 * An empty result removes the operands and returns a message (Req 15.3).
 */
export function applyBooleanAction(
  history: History, store: SceneStore, selection: readonly Id[], op: BooleanOp,
): BooleanActionResult {
  const ids = operandIds(store, selection);
  if (ids.length < 2) return { status: 'disabled', message: 'Select at least two shapes.' };
  if (ids.some((id) => layerOf(store, id).locked)) return { status: 'disabled', message: 'A selected shape is on a locked layer.' };

  const operands = ids.map((id) => store.get(id) as BooleanOperand);
  const results = booleanOp(op, operands);

  const front = ids[ids.length - 1]!;
  const parentId = store.parentOf(front);
  const siblings = store.childrenOf(parentId);
  const removedBefore = ids.filter((id) => store.parentOf(id) === parentId && siblings.indexOf(store.get(id)!) < siblings.indexOf(store.get(front)!)).length;
  const index = siblings.indexOf(store.get(front)!) - removedBefore;

  const patches: Patch[] = ids.map((id) => ({ op: 'remove', id }));
  if (results) results.forEach((node, i) => patches.push({ op: 'add', node, parentId, index: index + i }));
  history.run(LABELS[op], patches);

  return results
    ? { status: 'applied', resultIds: results.map((r) => r.id) }
    : { status: 'empty', message: EMPTY_RESULT_MESSAGE };
}

/** Menu action descriptors for the UI: label, enabled state and the callback. */
export function booleanMenuActions(history: History, store: SceneStore, getSelection: () => readonly Id[]) {
  return BOOLEAN_OPS.map((op) => ({
    op,
    label: LABELS[op],
    enabled: () => isBooleanEnabled(store, getSelection()),
    run: () => applyBooleanAction(history, store, getSelection(), op),
  }));
}
