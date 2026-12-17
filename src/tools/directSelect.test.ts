import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { drawHandlesOverlay, type OverlayContext } from '../render/handlesOverlay';
import { SceneStore } from '../scene/store';
import type { Anchor, Document, Layer, PathObj } from '../scene/types';
import { DirectSelectTool } from './directSelect';

const pt = (x: number, y: number) => ({ x, y });
const smooth = (x: number, y: number): Anchor => ({ p: pt(x, y), in: pt(x - 10, y), out: pt(x + 10, y), type: 'smooth', independent: false });

function setup(transform: PathObj['transform'] = [1, 0, 0, 1, 0, 0], locked = false) {
  const path: PathObj = {
    id: 'P1', pageId: 'pg', transform, opacity: 1, blend: 'normal', type: 'path',
    anchors: [smooth(0, 0), smooth(100, 0), smooth(200, 0)], closed: false,
    style: { fill: null, stroke: null },
  };
  const layer: Layer = { id: 'L1', name: 'L1', visible: true, locked, opacity: 1, blend: 'normal', children: [path] };
  const doc: Document = { version: 1, id: 'd', pages: [], layers: [layer], swatches: [], textStyles: [], assets: {} };
  const store = new SceneStore(doc);
  const history = new History(store);
  const tool = new DirectSelectTool(store, history);
  return { store, history, tool, path };
}
const anchors = (s: SceneStore) => (s.get('P1') as PathObj).anchors;

describe('DirectSelectTool', () => {
  it('selects a path by clicking on its curve and clears on empty space', () => {
    const { tool } = setup();
    tool.pointerDown(pt(50, 1));
    expect(tool.selectedPathId).toBe('P1');
    tool.pointerDown(pt(50, 300));
    expect(tool.selectedPathId).toBeNull();
  });

  it('does not select paths on locked layers', () => {
    const { tool } = setup(undefined, true);
    expect(tool.select('P1')).toBe(false);
    tool.pointerDown(pt(50, 0));
    expect(tool.selectedPathId).toBeNull();
  });

  it('hit tests handles before anchors', () => {
    const { tool } = setup();
    tool.select('P1');
    expect(tool.hitTest(pt(110, 0))).toEqual({ kind: 'handle', index: 1, which: 'out' });
    expect(tool.hitTest(pt(100, 2))).toEqual({ kind: 'anchor', index: 1 });
    expect(tool.hitTest(pt(50, 50))).toBeNull();
  });

  it('mirrors the opposite handle by default and marks the anchor independent', () => {
    const { tool, store } = setup();
    tool.select('P1');
    tool.pointerDown(pt(110, 0));
    tool.pointerMove(pt(100, 30));
    tool.pointerUp();
    const a = anchors(store)[1]!;
    expect(a.out).toEqual(pt(100, 30));
    expect(a.in.x).toBeCloseTo(100);
    expect(a.in.y).toBeCloseTo(-10, 5); // opposite side, original length kept
    expect(a.independent).toBe(true);
  });

  it('moves only the dragged handle when a modifier is held', () => {
    const { tool, store } = setup();
    tool.select('P1');
    tool.pointerDown(pt(110, 0), { alt: true });
    tool.pointerMove(pt(100, 30), { alt: true });
    tool.pointerUp(undefined, { alt: true });
    const a = anchors(store)[1]!;
    expect(a.out).toEqual(pt(100, 30));
    expect(a.in).toEqual(pt(90, 0));
    expect(a.independent).toBe(true);
  });

  it('records a handle drag as one Command and undo restores the path', () => {
    const { tool, store, history } = setup();
    const before = structuredClone(anchors(store));
    tool.select('P1');
    tool.pointerDown(pt(110, 0));
    for (let i = 1; i <= 5; i++) tool.pointerMove(pt(110, i * 5));
    tool.pointerUp();
    expect(history.undoCommands).toHaveLength(1);
    history.undo();
    expect(anchors(store)).toEqual(before);
  });

  it('drags an anchor together with its handles', () => {
    const { tool, store, history } = setup();
    tool.select('P1');
    tool.pointerDown(pt(100, 0));
    tool.pointerMove(pt(105, 20));
    tool.pointerUp();
    const a = anchors(store)[1]!;
    expect(a.p).toEqual(pt(105, 20));
    expect(a.in).toEqual(pt(95, 20));
    expect(a.out).toEqual(pt(115, 20));
    expect(history.undoCommands).toHaveLength(1);
  });

  it('works in the path local space when the path has a transform', () => {
    const { tool, store } = setup([1, 0, 0, 1, 500, 0]);
    tool.select('P1');
    tool.pointerDown(pt(600, 0));
    tool.pointerMove(pt(600, 10));
    tool.pointerUp();
    expect(anchors(store)[1]!.p).toEqual(pt(100, 10));
  });

  it('cancel restores the path and records nothing; a click without movement records nothing', () => {
    const { tool, store, history } = setup();
    tool.select('P1');
    tool.pointerDown(pt(100, 0));
    tool.pointerMove(pt(150, 50));
    tool.cancel();
    expect(anchors(store)[1]!.p).toEqual(pt(100, 0));
    tool.pointerDown(pt(100, 0));
    tool.pointerUp();
    expect(history.undoCommands).toHaveLength(0);
  });
});

describe('drawHandlesOverlay', () => {
  it('draws anchors and non-zero handles, skipping corner handles', () => {
    const calls: string[] = [];
    const ctx = {
      strokeStyle: '', fillStyle: '', lineWidth: 1,
      save: () => calls.push('save'), restore: () => calls.push('restore'),
      transform: () => calls.push('transform'), beginPath: () => {}, moveTo: () => calls.push('moveTo'),
      lineTo: () => calls.push('lineTo'), arc: () => calls.push('arc'), rect: () => calls.push('rect'),
      fill: () => {}, stroke: () => {},
    } as unknown as OverlayContext;
    const corner: Anchor = { p: pt(0, 0), in: pt(0, 0), out: pt(0, 0), type: 'corner', independent: false };
    drawHandlesOverlay(ctx, [corner, smooth(50, 0)], [1, 0, 0, 1, 0, 0], { zoom: 2 });
    expect(calls.filter((c) => c === 'rect')).toHaveLength(2);
    expect(calls.filter((c) => c === 'arc')).toHaveLength(2);
    expect(calls[0]).toBe('save');
    expect(calls.at(-1)).toBe('restore');
  });
});
