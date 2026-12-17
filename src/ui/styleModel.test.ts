import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { identity } from '../scene/matrix';
import { SceneStore } from '../scene/store';
import type { Document, PrimitiveObj } from '../scene/types';
import { defaultGradient, parseDash, setFill, setStrokePaint, setStrokeProps, styleOf } from './styleModel';

function setup() {
  const node: PrimitiveObj = {
    id: 'a', pageId: 'p', transform: identity(), opacity: 1, blend: 'normal', type: 'rect', w: 5, h: 5,
    style: { fill: { kind: 'solid', color: '#111111' }, stroke: null },
  };
  const doc: Document = {
    version: 1, id: 'd', pages: [], swatches: [], textStyles: [], assets: {},
    layers: [{ id: 'L', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal', children: [node] }],
  };
  const store = new SceneStore(doc);
  return { store, history: new History(store) };
}

describe('styleModel', () => {
  it('sets a gradient fill as one undoable command', () => {
    const { store, history } = setup();
    expect(setFill(history, store, ['a'], defaultGradient())).toBe(true);
    expect(styleOf(store, 'a')!.fill?.kind).toBe('linear');
    history.undo();
    expect(styleOf(store, 'a')!.fill).toEqual({ kind: 'solid', color: '#111111' });
  });

  it('creates a default stroke when editing props, and clamps width and dash', () => {
    const { store, history } = setup();
    setStrokeProps(history, store, ['a'], { width: -3, dash: [0, 0], align: 'inside', cap: 'round', join: 'bevel' });
    expect(styleOf(store, 'a')!.stroke).toMatchObject({ width: 0, dash: [], align: 'inside', cap: 'round', join: 'bevel' });
    setStrokePaint(history, store, ['a'], { kind: 'solid', color: '#f00' });
    expect(styleOf(store, 'a')!.stroke!.paint).toEqual({ kind: 'solid', color: '#f00' });
    setStrokePaint(history, store, ['a'], null);
    expect(styleOf(store, 'a')!.stroke).toBeNull();
  });

  it('sorts gradient stops and ignores nodes without style', () => {
    const { store, history } = setup();
    setFill(history, store, ['a'], { kind: 'linear', from: { x: 0, y: 0 }, to: { x: 1, y: 0 }, stops: [{ offset: 2, color: '#fff' }, { offset: 0.2, color: '#000' }] });
    expect((styleOf(store, 'a')!.fill as { stops: { offset: number }[] }).stops.map((s) => s.offset)).toEqual([0.2, 1]);
    expect(setFill(history, store, ['L'], null)).toBe(false);
  });

  it('parses dash text', () => {
    expect(parseDash('4, 2  1')).toEqual([4, 2, 1]);
    expect(parseDash('abc')).toEqual([]);
  });
});
