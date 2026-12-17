import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { identity } from '../scene/matrix';
import { SceneStore } from '../scene/store';
import type { Anchor, Document, PathObj } from '../scene/types';
import { simplifySelectedPaths } from './pathActions';

const corner = (x: number, y: number): Anchor => ({ p: { x, y }, in: { x, y }, out: { x, y }, type: 'corner', independent: false });

function path(id: string): PathObj {
  // Many nearly collinear points: simplification should drop anchors.
  const anchors = Array.from({ length: 20 }, (_, i) => corner(i * 10, i % 2 ? 0.1 : 0));
  return {
    id, pageId: 'p', transform: identity(), opacity: 1, blend: 'normal', type: 'path', anchors, closed: false,
    style: { fill: null, stroke: null },
  };
}

function setup() {
  const doc: Document = {
    version: 1, id: 'd', pages: [], swatches: [], textStyles: [], assets: {},
    layers: [
      { id: 'L', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal', children: [path('a'), path('b')] },
      { id: 'K', name: 'K', visible: true, locked: true, opacity: 1, blend: 'normal', children: [path('c')] },
    ],
  };
  const store = new SceneStore(doc);
  return { store, history: new History(store) };
}
const count = (s: SceneStore, id: string) => (s.get(id) as PathObj).anchors.length;

describe('simplifySelectedPaths', () => {
  it('simplifies selected unlocked paths as one undoable command, skipping locked ones', () => {
    const { store, history } = setup();
    expect(simplifySelectedPaths(history, store, ['a', 'b', 'c', 'L'], 2)).toBe(2);
    expect(count(store, 'a')).toBeLessThan(20);
    expect(count(store, 'b')).toBeLessThan(20);
    expect(count(store, 'c')).toBe(20);
    expect(history.undoCommands.length).toBe(1);
    history.undo();
    expect(count(store, 'a')).toBe(20);
    expect(count(store, 'b')).toBe(20);
  });

  it('records nothing for invalid tolerance or empty selection', () => {
    const { store, history } = setup();
    expect(simplifySelectedPaths(history, store, ['a'], 0)).toBe(0);
    expect(simplifySelectedPaths(history, store, [], 2)).toBe(0);
    expect(history.undoCommands.length).toBe(0);
  });
});

