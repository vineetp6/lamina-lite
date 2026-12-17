import { describe, expect, it } from 'vitest';
import { SceneError, SceneStore } from './store';
import { identity } from './matrix';
import type { Document, GroupObj, Layer, PrimitiveObj } from './types';

const layer = (id: string, children: Layer['children'] = []): Layer => ({
  id, name: id, visible: true, locked: false, opacity: 1, blend: 'normal', children,
});
const group = (id: string, children: GroupObj['children'] = []): GroupObj => ({
  id, pageId: 'p', transform: identity(), opacity: 1, blend: 'normal', type: 'group', children, master: false,
});
const rect = (id: string): PrimitiveObj => ({
  id, pageId: 'p', transform: identity(), opacity: 1, blend: 'normal', type: 'rect', w: 1, h: 1,
  style: { fill: null, stroke: null },
});
const makeStore = () => {
  const doc: Document = { version: 1, id: 'd', pages: [], layers: [layer('L1')], swatches: [], textStyles: [], assets: {} };
  return new SceneStore(doc);
};

describe('SceneStore', () => {
  it('adds nodes and tracks parents', () => {
    const s = makeStore();
    s.add(group('g', [rect('r1')]), 'L1');
    s.add(rect('r2'), 'g', 0);
    expect(s.parentOf('r1')).toBe('g');
    expect(s.parentOf('g')).toBe('L1');
    expect(s.parentOf('L1')).toBeNull();
    expect(s.childrenOf('g').map((n) => n.id)).toEqual(['r2', 'r1']);
    expect(s.checkConsistency()).toEqual([]);
  });

  it('removes a subtree and its index entries', () => {
    const s = makeStore();
    s.add(group('g', [rect('r1')]), 'L1');
    s.remove('g');
    expect(s.has('g')).toBe(false);
    expect(s.has('r1')).toBe(false);
    expect(s.childrenOf('L1')).toHaveLength(0);
    expect(s.checkConsistency()).toEqual([]);
  });

  it('reorders siblings', () => {
    const s = makeStore();
    ['a', 'b', 'c'].forEach((id) => s.add(rect(id), 'L1'));
    s.reorder('a', 2);
    expect(s.childrenOf('L1').map((n) => n.id)).toEqual(['b', 'c', 'a']);
    expect(s.checkConsistency()).toEqual([]);
  });

  it('updates fields but protects id, type and children', () => {
    const s = makeStore();
    s.add(rect('r'), 'L1');
    s.update('r', { opacity: 0.5 });
    expect(s.get('r')).toMatchObject({ opacity: 0.5 });
    expect(() => s.update('r', { id: 'x' })).toThrow(SceneError);
    expect(() => s.update('L1', { children: [] })).toThrow(SceneError);
  });

  it('rejects operations on missing ids', () => {
    const s = makeStore();
    expect(() => s.remove('nope')).toThrow(SceneError);
    expect(() => s.reorder('nope', 0)).toThrow(SceneError);
    expect(() => s.update('nope', {})).toThrow(SceneError);
    expect(() => s.parentOf('nope')).toThrow(SceneError);
    expect(() => s.add(rect('r'), 'nope')).toThrow(SceneError);
  });

  it('rejects invalid structure and leaves the store unchanged', () => {
    const s = makeStore();
    s.add(rect('r'), 'L1');
    expect(() => s.add(rect('r'), 'L1')).toThrow(SceneError); // duplicate id
    expect(() => s.add(rect('x'), 'r')).toThrow(SceneError); // leaf parent
    expect(() => s.add(rect('x'), null)).toThrow(SceneError); // non-layer at root
    expect(() => s.add(layer('L2'), 'L1')).toThrow(SceneError); // nested layer
    expect(() => s.add(rect('x'), 'L1', 5)).toThrow(SceneError); // bad index
    expect(() => s.reorder('r', 1)).toThrow(SceneError);
    expect(s.has('x')).toBe(false);
    expect(s.checkConsistency()).toEqual([]);
  });

  it('adds and reorders top-level layers', () => {
    const s = makeStore();
    s.add(layer('L2'), null);
    s.reorder('L2', 0);
    expect(s.document.layers.map((l) => l.id)).toEqual(['L2', 'L1']);
    expect(s.checkConsistency()).toEqual([]);
  });
});
