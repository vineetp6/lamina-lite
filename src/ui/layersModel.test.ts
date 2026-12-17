import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { identity } from '../scene/matrix';
import { LockedError, canSelect, filterSelectable, isLocked } from '../scene/lock';
import { SceneStore } from '../scene/store';
import type { Document, Layer, PrimitiveObj, GroupObj } from '../scene/types';
import {
  buildRows, clampOpacity, movePatches, resolveDrop, setOpacityPatches,
  toggleLockPatches, toggleVisibilityPatches,
} from './layersModel';

const rect = (id: string): PrimitiveObj => ({
  id, pageId: 'p', transform: identity(), opacity: 1, blend: 'normal', type: 'rect', w: 1, h: 1,
  style: { fill: null, stroke: null },
});
const group = (id: string, children: PrimitiveObj[] = []): GroupObj => ({
  id, pageId: 'p', transform: identity(), opacity: 1, blend: 'normal', type: 'group', children, master: false,
});
const layer = (id: string, children: Layer['children'] = [], locked = false): Layer => ({
  id, name: id, visible: true, locked, opacity: 1, blend: 'normal', children,
});

function setup() {
  const doc: Document = {
    version: 1, id: 'd', pages: [], swatches: [], textStyles: [], assets: {},
    layers: [
      layer('L1', [rect('a'), group('g', [rect('c')]), rect('b')]),
      layer('L2', [rect('x')], true),
    ],
  };
  const store = new SceneStore(doc);
  return { store, history: new History(store) };
}
const order = (s: SceneStore, p: string | null) => s.childrenOf(p).map((n) => n.id);

describe('buildRows', () => {
  it('lists front-most first with depth, and hides collapsed children', () => {
    const { store } = setup();
    expect(buildRows(store).map((r) => [r.id, r.depth])).toEqual([
      ['L2', 0], ['x', 1], ['L1', 0], ['b', 1], ['g', 1], ['c', 2], ['a', 1],
    ]);
    expect(buildRows(store, new Set(['g', 'L2'])).map((r) => r.id)).toEqual(['L2', 'L1', 'b', 'g', 'a']);
  });

  it('marks descendants of locked or hidden layers', () => {
    const { store, history } = setup();
    history.run('hide', toggleVisibilityPatches(store, 'L1'));
    const rows = new Map(buildRows(store).map((r) => [r.id, r]));
    expect(rows.get('x')!.effectivelyLocked).toBe(true);
    expect(rows.get('a')!.effectivelyLocked).toBe(false);
    expect(rows.get('c')!.effectivelyHidden).toBe(true);
  });
});

describe('layer property commands', () => {
  it('toggles visibility, lock and clamps opacity, all undoable', () => {
    const { store, history } = setup();
    history.run('v', toggleVisibilityPatches(store, 'L1'));
    expect((store.get('L1') as Layer).visible).toBe(false);
    history.run('o', setOpacityPatches(store, 'L1', 1.7));
    expect((store.get('L1') as Layer).opacity).toBe(1);
    history.run('o', setOpacityPatches(store, 'L1', 0.4));
    expect((store.get('L1') as Layer).opacity).toBe(0.4);
    history.undo(); history.undo(); history.undo();
    expect((store.get('L1') as Layer).visible).toBe(true);
    expect(clampOpacity(-3)).toBe(0);
    expect(clampOpacity(NaN)).toBe(1);
  });

  it('allows unlocking a locked layer', () => {
    const { store, history } = setup();
    history.run('unlock', toggleLockPatches(store, 'L2'));
    expect((store.get('L2') as Layer).locked).toBe(false);
    expect(isLocked(store, 'x')).toBe(false);
  });
});

describe('reordering', () => {
  it('reorders within a parent (draw order updated, Req 5.5)', () => {
    const { store, history } = setup();
    history.run('move', movePatches(store, 'a', 'L1', 2));
    expect(order(store, 'L1')).toEqual(['g', 'b', 'a']);
    history.undo();
    expect(order(store, 'L1')).toEqual(['a', 'g', 'b']);
  });

  it('reparents into a group and keeps the store consistent through undo', () => {
    const { store, history } = setup();
    history.run('move', movePatches(store, 'a', 'g', 0));
    expect(order(store, 'g')).toEqual(['a', 'c']);
    expect(store.parentOf('a')).toBe('g');
    expect(store.checkConsistency()).toEqual([]);
    history.undo();
    expect(order(store, 'L1')).toEqual(['a', 'g', 'b']);
    expect(store.checkConsistency()).toEqual([]);
  });

  it('rejects invalid moves', () => {
    const { store } = setup();
    expect(() => movePatches(store, 'g', 'g', 0)).toThrow();
    expect(() => movePatches(store, 'a', null, 0)).toThrow();
    expect(() => movePatches(store, 'L1', 'L2', 0)).toThrow();
    expect(() => movePatches(store, 'a', 'b', 0)).toThrow();
  });

  it('resolves drop targets in front-first display order', () => {
    const { store } = setup();
    // 'before' b (visually above) = just above b in draw order.
    expect(resolveDrop(store, 'a', 'b', 'before')).toEqual({ parentId: 'L1', index: 2 });
    expect(resolveDrop(store, 'b', 'a', 'after')).toEqual({ parentId: 'L1', index: 0 });
    expect(resolveDrop(store, 'a', 'g', 'inside')).toEqual({ parentId: 'g', index: 1 });
    expect(resolveDrop(store, 'g', 'c', 'before')).toBeNull();
    expect(resolveDrop(store, 'a', 'b', 'inside')).toBeNull();
    expect(resolveDrop(store, 'a', 'L2', 'inside')).toBeNull(); // locked destination
    expect(resolveDrop(store, 'L1', 'a', 'before')).toBeNull(); // layer into non-top-level
    expect(resolveDrop(store, 'L1', 'L2', 'before')).toEqual({ parentId: null, index: 1 });
    expect(resolveDrop(store, 'L2', 'L1', 'before')).toBeNull(); // dragged layer is locked
  });
});

describe('locking (Req 5.3)', () => {
  it('reports locked state for layers and descendants and rejects selection', () => {
    const { store } = setup();
    expect(isLocked(store, 'L2')).toBe(true);
    expect(isLocked(store, 'x')).toBe(true);
    expect(isLocked(store, 'a')).toBe(false);
    expect(isLocked(store, 'missing')).toBe(false);
    expect(canSelect(store, 'x')).toBe(false);
    expect(filterSelectable(store, ['a', 'x', 'nope', 'c'])).toEqual(['a', 'c']);
  });

  it('rejects edits inside a locked layer and leaves the scene unchanged', () => {
    const { store, history } = setup();
    const before = JSON.stringify(store.document);
    const bad = [
      { op: 'update' as const, id: 'x', set: { w: 5 } },
      { op: 'remove' as const, id: 'x' },
      { op: 'add' as const, node: rect('n'), parentId: 'L2', index: 0 },
      { op: 'update' as const, id: 'L2', set: { opacity: 0.5 } },
      { op: 'remove' as const, id: 'L2' },
    ];
    for (const p of bad) expect(() => history.run('bad', [p])).toThrow(LockedError);
    // Batch with one locked target is rejected as a whole.
    expect(() => history.run('mix', [{ op: 'update', id: 'a', set: { w: 9 } }, bad[0]!])).toThrow(LockedError);
    expect(JSON.stringify(store.document)).toBe(before);
    expect(history.undoCommands).toHaveLength(0);
  });

  it('allows edits again after unlocking', () => {
    const { store, history } = setup();
    history.run('unlock', toggleLockPatches(store, 'L2'));
    expect(() => history.run('ok', [{ op: 'update', id: 'x', set: { w: 5 } }])).not.toThrow();
  });
});
