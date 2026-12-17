import { describe, expect, it } from 'vitest';
import { SceneError, SceneStore } from '../scene/store';
import { identity } from '../scene/matrix';
import type { Document, Layer, PrimitiveObj } from '../scene/types';
import { History } from './history';
import type { Patch } from './commands';

const rect = (id: string): PrimitiveObj => ({
  id, pageId: 'p', transform: identity(), opacity: 1, blend: 'normal', type: 'rect', w: 1, h: 1,
  style: { fill: null, stroke: null },
});
const layer: Layer = { id: 'L1', name: 'L1', visible: true, locked: false, opacity: 1, blend: 'normal', children: [] };
const setup = () => {
  const doc: Document = { version: 1, id: 'd', pages: [], layers: [structuredClone(layer)], swatches: [], textStyles: [], assets: {} };
  const store = new SceneStore(doc);
  return { store, history: new History(store), snap: () => JSON.stringify(doc) };
};
const add = (id: string): Patch => ({ op: 'add', node: rect(id), parentId: 'L1', index: 0 });

describe('History', () => {
  it('undoes and redoes add, update, reorder and remove', () => {
    const { store, history, snap } = setup();
    const s0 = snap();
    history.run('add a', [add('a')]);
    history.run('add b', [add('b')]);
    const s2 = snap();
    history.run('edit', [{ op: 'update', id: 'a', set: { w: 9, cornerRadius: 2 } }]);
    history.run('reorder', [{ op: 'reorder', id: 'a', index: 0 }]);
    history.run('remove', [{ op: 'remove', id: 'b' }]);
    const s5 = snap();
    for (let i = 0; i < 3; i++) expect(history.undo()).toBe(true);
    expect(snap()).not.toBe(s5);
    expect((store.get('a') as PrimitiveObj).cornerRadius).toBeUndefined();
    expect(snap()).toBe(s2);
    history.undo(); history.undo();
    expect(snap()).toBe(s0);
    expect(history.undo()).toBe(false);
    while (history.redo());
    expect(snap()).toBe(s5);
    expect(store.checkConsistency()).toEqual([]);
  });

  it('supports unset and document-level patches', () => {
    const { store, history, snap } = setup();
    history.run('add', [add('a')]);
    history.run('radius', [{ op: 'update', id: 'a', set: { cornerRadius: 3 } }]);
    const before = snap();
    history.run('unset', [
      { op: 'update', id: 'a', set: {}, unset: ['cornerRadius'] },
      { op: 'doc', field: 'swatches', value: [{ id: 's', name: 's', paint: { kind: 'solid', color: '#fff' } }] },
    ]);
    expect(store.document.swatches).toHaveLength(1);
    history.undo();
    expect(snap()).toBe(before);
  });

  it('clears redo when a new Command is recorded', () => {
    const { history } = setup();
    history.run('a', [add('a')]);
    history.undo();
    expect(history.canRedo).toBe(true);
    history.run('b', [add('b')]);
    expect(history.canRedo).toBe(false);
    expect(history.redo()).toBe(false);
  });

  it('keeps only the 50 most recent Commands', () => {
    const { store, history } = setup();
    for (let i = 0; i < 60; i++) history.run(`add ${i}`, [add(`n${i}`)]);
    expect(history.undoCommands).toHaveLength(50);
    expect(history.undoCommands[0]?.label).toBe('add 10');
    let n = 0;
    while (history.undo()) n++;
    expect(n).toBe(50);
    expect(store.childrenOf('L1')).toHaveLength(10);
  });

  it('rejects a Command on a missing node, leaving store and stacks unchanged', () => {
    const { history, snap } = setup();
    history.run('a', [add('a')]);
    const before = snap();
    expect(() => history.run('bad', [add('b'), { op: 'update', id: 'nope', set: { w: 1 } }])).toThrow(SceneError);
    expect(snap()).toBe(before);
    expect(history.undoCommands).toHaveLength(1);
  });

  it('coalesces a drag into one Command', () => {
    const { store, history } = setup();
    history.run('add', [add('a')]);
    history.begin('move');
    for (let x = 1; x <= 20; x++) history.apply([{ op: 'update', id: 'a', set: { transform: [1, 0, 0, 1, x, 0] } }]);
    expect((store.get('a') as PrimitiveObj).transform[4]).toBe(20);
    expect(history.undoCommands).toHaveLength(1);
    const cmd = history.commit();
    expect(cmd?.label).toBe('move');
    expect(history.undoCommands).toHaveLength(2);
    history.undo();
    expect((store.get('a') as PrimitiveObj).transform).toEqual(identity());
    history.redo();
    expect((store.get('a') as PrimitiveObj).transform[4]).toBe(20);
  });

  it('cancels a transaction and ignores empty ones', () => {
    const { history, snap } = setup();
    const before = snap();
    history.begin('x');
    history.apply([add('a')]);
    history.cancel();
    expect(snap()).toBe(before);
    history.begin('empty');
    expect(history.commit()).toBeNull();
    expect(history.undoCommands).toHaveLength(0);
  });

  it('stores JSON-serializable patches independent of live nodes', () => {
    const { store, history } = setup();
    const cmd = history.run('add', [add('a')]);
    (store.get('a') as PrimitiveObj).w = 99;
    expect(JSON.parse(JSON.stringify(cmd))).toEqual(cmd);
    history.undo();
    history.redo();
    expect((store.get('a') as PrimitiveObj).w).toBe(1);
  });
});
