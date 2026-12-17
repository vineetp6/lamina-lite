import type { History } from '../history/history';
import type { Patch } from '../history/commands';
import { isLocked } from '../scene/lock';
import type { SceneStore } from '../scene/store';
import type { Id, PathObj } from '../scene/types';
import { simplify } from '../solver/simplify';

// Pure logic for the Path actions UI (Req 13.1).

export const DEFAULT_SIMPLIFY_TOLERANCE = 2;

/**
 * Simplifies every selected, unlocked path within `tolerance` as one History Command.
 * Returns the number of paths changed (0 if nothing changed; no Command is recorded).
 */
export function simplifySelectedPaths(
  history: History, store: SceneStore, selection: readonly Id[], tolerance: number,
): number {
  if (!(tolerance > 0) || !Number.isFinite(tolerance)) return 0;
  const patches: Patch[] = [];
  for (const id of selection) {
    const n = store.get(id);
    if (!n || !('type' in n) || n.type !== 'path' || isLocked(store, id)) continue;
    const path = n as PathObj;
    const anchors = simplify(structuredClone(path.anchors), path.closed, tolerance);
    if (JSON.stringify(anchors) === JSON.stringify(path.anchors)) continue;
    patches.push({ op: 'update', id, set: { anchors } });
  }
  if (!patches.length) return 0;
  history.run('Simplify path', patches);
  return patches.length;
}
