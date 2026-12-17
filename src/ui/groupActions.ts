/** Group / ungroup top-level objects, so headers and footers can be marked as Master Elements. */
import type { History } from '../history/history';
import type { Patch } from '../history/commands';
import { identity, multiply } from '../scene/matrix';
import { newId } from '../scene/ids';
import { isLocked } from '../scene/lock';
import type { SceneStore } from '../scene/store';
import type { GroupObj, Id, Node } from '../scene/types';

/**
 * Groups the selected direct children of one Layer into a new Group (one Command).
 * Returns the new group id, or null if fewer than two eligible objects share a Layer.
 */
export function groupSelection(history: History, store: SceneStore, selection: readonly Id[]): Id | null {
  const ids = selection.filter((id) => store.has(id) && !isLocked(store, id));
  if (ids.length < 2) return null;
  const layerId = store.parentOf(ids[0]!);
  if (layerId === null) return null;
  const layer = store.get(layerId)!;
  if ('type' in layer) return null; // only direct children of a Layer
  if (ids.some((id) => store.parentOf(id) !== layerId)) return null;

  const siblings = store.childrenOf(layerId);
  const ordered = siblings.filter((n) => ids.includes(n.id));
  const insertAt = siblings.findIndex((n) => n.id === ordered[ordered.length - 1]!.id) - (ordered.length - 1);
  const first = ordered[0] as Exclude<Node, { locked: boolean }>;
  const group: GroupObj = {
    id: newId('grp'), type: 'group', pageId: first.pageId, transform: identity(), opacity: 1, blend: 'normal',
    master: false, children: structuredClone(ordered),
  };
  const patches: Patch[] = [
    ...ordered.map((n) => ({ op: 'remove', id: n.id }) as Patch),
    { op: 'add', node: group, parentId: layerId, index: Math.max(0, insertAt) },
  ];
  history.run('Group', patches);
  return group.id;
}

/** Moves a Group's children back into its parent, baking the group transform (one Command). */
export function ungroup(history: History, store: SceneStore, groupId: Id): Id[] {
  const g = store.get(groupId);
  if (!g || !('type' in g) || g.type !== 'group' || isLocked(store, groupId)) return [];
  const parentId = store.parentOf(groupId);
  const index = store.childrenOf(parentId).findIndex((n) => n.id === groupId);
  const children = g.children.map((c) => {
    const copy = structuredClone(c) as Exclude<Node, { locked: boolean }>;
    copy.transform = multiply(g.transform, copy.transform);
    return copy;
  });
  history.run('Ungroup', [
    { op: 'remove', id: groupId },
    ...children.map((c, i) => ({ op: 'add', node: c, parentId, index: index + i }) as Patch),
  ]);
  return children.map((c) => c.id);
}
