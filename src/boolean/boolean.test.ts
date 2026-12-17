import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { SceneStore } from '../scene/store';
import type { Document, Layer, PathObj, PrimitiveObj } from '../scene/types';
import { createPrimitive } from '../tools/primitives';
import { applyBooleanAction, isBooleanEnabled } from './booleanActions';
import { booleanOp, flattenOperand, polygonArea } from './booleanEngine';

const rect = (id: string, x: number, y: number, w: number, h: number): PrimitiveObj =>
  createPrimitive('rect', x, y, w, h, { id, pageId: 'p' });
const ellipse = (id: string, x: number, y: number, w: number, h: number): PrimitiveObj =>
  createPrimitive('ellipse', x, y, w, h, { id, pageId: 'p' });

const area = (paths: PathObj[] | null): number =>
  (paths ?? []).reduce((s, p) => s + Math.abs(polygonArea(flattenOperand(p)!)), 0);

const setup = (...nodes: PrimitiveObj[]) => {
  const layer: Layer = { id: 'L', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal', children: [] };
  const doc: Document = { version: 1, id: 'd', pages: [], layers: [layer], swatches: [], textStyles: [], assets: {} };
  const store = new SceneStore(doc);
  for (const n of nodes) store.add(n, 'L');
  return { store, history: new History(store), layer };
};

describe('booleanOp', () => {
  const a = rect('a', 0, 0, 10, 10);
  const b = rect('b', 5, 5, 10, 10);

  it('computes union, subtract, intersect and exclude areas', () => {
    expect(area(booleanOp('union', [a, b]))).toBeCloseTo(175, 1);
    expect(area(booleanOp('subtract', [a, b]))).toBeCloseTo(75, 1);
    expect(area(booleanOp('intersect', [a, b]))).toBeCloseTo(25, 1);
    expect(area(booleanOp('exclude', [a, b]))).toBeCloseTo(150, 1);
  });

  it('returns null for an empty result', () => {
    expect(booleanOp('intersect', [a, rect('c', 50, 50, 5, 5)])).toBeNull();
    expect(booleanOp('subtract', [a, rect('d', -1, -1, 20, 20)])).toBeNull();
  });

  it('respects operand transforms and handles curves', () => {
    const e = ellipse('e', 0, 0, 20, 20);
    const result = booleanOp('union', [e, rect('r', 100, 0, 10, 10)])!;
    expect(result).toHaveLength(2);
    const circle = result.find((p) => p.anchors.length < 10 && area([p]) > 300)!;
    expect(Math.abs(area([circle]) - Math.PI * 100)).toBeLessThan(3);
    expect(circle.anchors.length).toBeLessThanOrEqual(8);
  });
});

describe('boolean actions', () => {
  it('is disabled with fewer than two shapes', () => {
    const { store, history } = setup(rect('a', 0, 0, 10, 10), rect('b', 5, 5, 10, 10));
    expect(isBooleanEnabled(store, ['a'])).toBe(false);
    expect(isBooleanEnabled(store, ['a', 'b'])).toBe(true);
    expect(applyBooleanAction(history, store, ['a'], 'union').status).toBe('disabled');
    expect(history.undoCommands).toHaveLength(0);
  });

  it('applies as one Command and undo restores operands', () => {
    const { store, history, layer } = setup(rect('a', 0, 0, 10, 10), rect('b', 5, 5, 10, 10));
    const before = structuredClone(layer.children);
    const res = applyBooleanAction(history, store, ['a', 'b'], 'union');
    expect(res.status).toBe('applied');
    expect(layer.children).toHaveLength(1);
    expect(layer.children[0]!.id).not.toBe('a');
    expect(history.undoCommands).toHaveLength(1);
    history.undo();
    expect(layer.children).toEqual(before);
    history.redo();
    expect(layer.children).toHaveLength(1);
  });

  it('removes operands and reports a message on an empty result', () => {
    const { store, history, layer } = setup(rect('a', 0, 0, 10, 10), rect('b', 50, 50, 5, 5));
    const res = applyBooleanAction(history, store, ['a', 'b'], 'intersect');
    expect(res.status).toBe('empty');
    expect(res.status === 'empty' && res.message.length).toBeGreaterThan(0);
    expect(layer.children).toHaveLength(0);
    expect(history.undoCommands).toHaveLength(1);
    history.undo();
    expect(layer.children).toHaveLength(2);
  });

  it('rejects operands on a locked layer', () => {
    const { store, history, layer } = setup(rect('a', 0, 0, 10, 10), rect('b', 5, 5, 10, 10));
    layer.locked = true;
    expect(applyBooleanAction(history, store, ['a', 'b'], 'union').status).toBe('disabled');
    expect(layer.children).toHaveLength(2);
  });
});

