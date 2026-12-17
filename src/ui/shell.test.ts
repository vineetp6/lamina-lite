import { describe, expect, it } from 'vitest';
import { createPrimitive } from '../tools/primitives';
import { inDesktopShell } from '../platform/io';
import { groupSelection, ungroup } from './groupActions';
import { deletePatches, hitMarquee, hitTopmost, movePatches, nodeBounds, pageAt, snapshotForMove } from './sceneQueries';
import { newSession } from './session';
import type { GroupObj, PathObj } from '../scene/types';

function setup() {
  const s = newSession();
  const layer = s.store.document.layers[0]!;
  const page = s.store.document.pages[0]!;
  const a = createPrimitive('rect', 10, 10, 100, 50, { pageId: page.id });
  const b = createPrimitive('ellipse', 200, 200, 40, 40, { pageId: page.id });
  s.history.run('add', [
    { op: 'add', node: a, parentId: layer.id, index: 0 },
    { op: 'add', node: b, parentId: layer.id, index: 1 },
  ]);
  return { ...s, layer, page, a, b };
}

describe('scene queries', () => {
  it('computes world bounds and hit-tests the topmost object', () => {
    const { store, a, b } = setup();
    expect(nodeBounds(store, a.id)).toEqual({ x: 10, y: 10, w: 100, h: 50 });
    expect(hitTopmost(store, { x: 50, y: 30 })).toBe(a.id);
    expect(hitTopmost(store, { x: 220, y: 220 })).toBe(b.id);
    expect(hitTopmost(store, { x: 500, y: 500 })).toBeNull();
    expect(hitMarquee(store, { x: 0, y: 0, w: 150, h: 150 })).toEqual([a.id]);
  });

  it('skips locked layers when hit-testing', () => {
    const { store, history, layer, a } = setup();
    history.run('lock', [{ op: 'update', id: layer.id, set: { locked: true } }]);
    expect(hitTopmost(store, { x: 50, y: 30 })).toBeNull();
    expect(deletePatches(store, [a.id])).toEqual([]);
  });

  it('moves objects as one undoable command, paths by their anchors', () => {
    const { store, history, layer, page, a } = setup();
    const path: PathObj = {
      id: 'p1', type: 'path', pageId: page.id, transform: [1, 0, 0, 1, 0, 0], opacity: 1, blend: 'normal', closed: false,
      style: { fill: null, stroke: null },
      anchors: [{ p: { x: 0, y: 0 }, in: { x: 0, y: 0 }, out: { x: 0, y: 0 }, type: 'corner', independent: false }],
    };
    history.run('add path', [{ op: 'add', node: path, parentId: layer.id, index: 2 }]);
    const snap = snapshotForMove(store, [a.id, 'p1']);
    history.begin('Move');
    history.apply(movePatches(snap, 5, 5));
    history.apply(movePatches(snap, 20, -10)); // absolute from the snapshot, not cumulative
    history.commit();
    expect(nodeBounds(store, a.id)).toEqual({ x: 30, y: 0, w: 100, h: 50 });
    const moved = store.get('p1') as PathObj;
    expect(moved.transform).toEqual([1, 0, 0, 1, 0, 0]);
    expect(moved.anchors[0]!.p).toEqual({ x: 20, y: -10 });
    history.undo();
    expect(nodeBounds(store, a.id)).toEqual({ x: 10, y: 10, w: 100, h: 50 });
  });

  it('finds the page under a point, else the nearest page', () => {
    const { store, page } = setup();
    expect(pageAt(store.document, { x: 5, y: 5 })?.id).toBe(page.id);
    expect(pageAt(store.document, { x: -5000, y: 0 })?.id).toBe(page.id);
  });
});

describe('group actions', () => {
  it('groups and ungroups with one command each', () => {
    const { store, history, layer, a, b } = setup();
    const g = groupSelection(history, store, [a.id, b.id])!;
    expect(store.childrenOf(layer.id).map((n) => n.id)).toEqual([g]);
    expect((store.get(g) as GroupObj).children.map((n) => n.id)).toEqual([a.id, b.id]);
    expect(nodeBounds(store, g)).toEqual({ x: 10, y: 10, w: 230, h: 230 });
    const ids = ungroup(history, store, g);
    expect(ids).toEqual([a.id, b.id]);
    expect(store.childrenOf(layer.id).map((n) => n.id)).toEqual([a.id, b.id]);
    history.undo();
    history.undo();
    expect(store.childrenOf(layer.id).map((n) => n.id)).toEqual([a.id, b.id]);
    expect(store.checkConsistency()).toEqual([]);
  });

  it('refuses to group fewer than two objects', () => {
    const { store, history, a } = setup();
    expect(groupSelection(history, store, [a.id])).toBeNull();
  });
});

describe('observable history', () => {
  it('notifies live during a drag and commit afterwards', () => {
    const { history, a } = setup();
    const events: string[] = [];
    const off = history.subscribe((k) => events.push(k));
    history.begin('x');
    history.apply([{ op: 'update', id: a.id, set: { opacity: 0.5 } }]);
    history.commit();
    history.undo();
    off();
    history.redo();
    expect(events).toEqual(['live', 'commit', 'commit']);
  });
});

describe('platform adapter', () => {
  it('reports browser mode outside Tauri', () => {
    expect(inDesktopShell()).toBe(false);
  });
});
