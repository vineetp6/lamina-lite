import type { History } from '../history/history';
import { SceneError, type SceneStore } from './store';
import type { Document, GroupObj, Id, Matrix, Page } from './types';

// Master Elements (Req 24). A Master is a top-level Group with `master: true`. It is stored
// once, on its original Page, and drawn on every other Page at the same Page-relative position.

export interface ResolvedMaster {
  group: GroupObj;
  layerId: Id;
  /** Translation from the Master's original Page to the target Page. */
  transform: Matrix;
}

function requireTopLevelGroup(store: SceneStore, id: Id): GroupObj {
  const node = store.get(id);
  if (!node || !('type' in node) || node.type !== 'group') throw new SceneError(`Node ${id} is not a Group`);
  const parent = store.parentOf(id);
  if (parent === null || !store.document.layers.some((l) => l.id === parent)) {
    throw new SceneError('Only top-level Groups can be Master Elements');
  }
  return node;
}

function setMaster(history: History, store: SceneStore, id: Id, master: boolean, label: string): void {
  const group = requireTopLevelGroup(store, id);
  if (group.master === master) return;
  history.run(label, [{ op: 'update', id, set: { master } }]);
}

/** Marks a top-level Group as a Master Element (one History Command). */
export function markMaster(history: History, store: SceneStore, id: Id): void {
  setMaster(history, store, id, true, 'Mark master');
}

/** Clears the Master mark; the Group stays on its original Page only (Req 24.4). */
export function clearMaster(history: History, store: SceneStore, id: Id): void {
  setMaster(history, store, id, false, 'Clear master');
}

/**
 * Masters to draw on `page` in addition to its own content: every Master Group from another
 * Page, offset by the difference between the two Pages' origins. Masters whose original Page
 * is `page` are excluded (they already draw as normal content).
 */
export function resolveMasters(doc: Document, page: Page): ResolvedMaster[] {
  const out: ResolvedMaster[] = [];
  for (const layer of doc.layers) {
    for (const node of layer.children) {
      if (!('type' in node) || node.type !== 'group' || !node.master || node.pageId === page.id) continue;
      const origin = doc.pages.find((p) => p.id === node.pageId);
      if (!origin) continue;
      out.push({ group: node, layerId: layer.id, transform: [1, 0, 0, 1, page.x - origin.x, page.y - origin.y] });
    }
  }
  return out;
}
