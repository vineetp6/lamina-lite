import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { drawPenOverlay, type PenOverlayContext } from '../render/penOverlay';
import { SceneStore } from '../scene/store';
import type { Document, Layer, PathObj } from '../scene/types';
import { evalSegment } from '../solver/bezier';
import { QuickPenTool } from './quickPen';

const setup = () => {
  const layer: Layer = { id: 'L1', name: 'L1', visible: true, locked: false, opacity: 1, blend: 'normal', children: [] };
  const doc: Document = { version: 1, id: 'd', pages: [], layers: [layer], swatches: [], textStyles: [], assets: {} };
  const store = new SceneStore(doc);
  const history = new History(store);
  const tool = new QuickPenTool(store, history, { layerId: 'L1', pageId: 'p' });
  const paths = () => layer.children.filter((n): n is PathObj => 'type' in n && n.type === 'path');
  return { store, history, tool, layer, paths };
};

/** Draws an open path through (0,0), (100,0), (100,100) and returns its id. */
function drawOpen(t: ReturnType<typeof setup>) {
  t.tool.click({ x: 0, y: 0 });
  t.tool.click({ x: 100, y: 0 });
  t.tool.click({ x: 100, y: 100 });
  t.tool.keyDown('Enter');
  return t.paths()[0]!;
}

describe('QuickPenTool drawing', () => {
  it('appends smooth anchors on empty clicks and shows a rubber-band preview', () => {
    const { tool } = setup();
    tool.click({ x: 0, y: 0 });
    tool.click({ x: 50, y: 0 });
    expect(tool.state.mode).toBe('drawing');
    expect(tool.state.anchors).toHaveLength(2);
    expect(tool.state.anchors.every((a) => a.type === 'smooth')).toBe(true);
    tool.pointerMove({ x: 80, y: 40 });
    expect(tool.state.previewSegments.length).toBeGreaterThan(0);
    expect(tool.state.previewSegments.at(-1)!.p3).toEqual({ x: 80, y: 40 });
  });

  it('commits one Command per session on Enter, as an open path', () => {
    const t = setup();
    const path = drawOpen(t);
    expect(path.anchors).toHaveLength(3);
    expect(path.closed).toBe(false);
    expect(t.history.undoCommands).toHaveLength(1);
    expect(t.tool.state.mode).toBe('editing');
    t.history.undo();
    expect(t.paths()).toHaveLength(0);
  });

  it('commits on Escape and discards single-anchor sessions', () => {
    const t = setup();
    t.tool.click({ x: 0, y: 0 });
    t.tool.keyDown('Escape');
    expect(t.history.undoCommands).toHaveLength(0);
    expect(t.tool.state.mode).toBe('idle');
    t.tool.click({ x: 0, y: 0 });
    t.tool.click({ x: 10, y: 0 });
    t.tool.keyDown('Escape');
    expect(t.paths()).toHaveLength(1);
  });

  it('closes smooth when clicking the first anchor', () => {
    const t = setup();
    t.tool.click({ x: 0, y: 0 });
    t.tool.click({ x: 100, y: 0 });
    t.tool.click({ x: 100, y: 100 });
    t.tool.click({ x: 0, y: 0 });
    const p = t.paths()[0]!;
    expect(p.closed).toBe(true);
    expect(p.anchors[0]!.type).toBe('smooth');
    expect(t.history.undoCommands).toHaveLength(1);
  });

  it('closes as a corner on double-click of the first anchor, still one Command', () => {
    const t = setup();
    t.tool.click({ x: 0, y: 0 });
    t.tool.click({ x: 100, y: 0 });
    t.tool.click({ x: 100, y: 100 });
    const at = { x: 0, y: 0 };
    t.tool.click(at);
    t.tool.click(at);
    t.tool.doubleClick(at);
    const p = t.paths()[0]!;
    expect(p.closed).toBe(true);
    expect(p.anchors[0]!.type).toBe('corner');
    expect(t.paths()).toHaveLength(1);
    expect(t.history.undoCommands).toHaveLength(1);
  });

  it('double-click and Alt-click toggle corner/smooth while drawing', () => {
    const { tool } = setup();
    tool.click({ x: 0, y: 0 });
    tool.click({ x: 50, y: 0 });
    tool.click({ x: 100, y: 50 });
    tool.doubleClick({ x: 50, y: 0 });
    expect(tool.state.anchors[1]!.type).toBe('corner');
    tool.click({ x: 50, y: 0 }, { alt: true });
    expect(tool.state.anchors[1]!.type).toBe('smooth');
  });

  it('resumes drawing from an open endpoint (also the first one)', () => {
    const t = setup();
    drawOpen(t);
    t.tool.click({ x: 100, y: 100 });
    expect(t.tool.state.mode).toBe('drawing');
    t.tool.click({ x: 200, y: 100 });
    t.tool.keyDown('Enter');
    expect(t.paths()[0]!.anchors).toHaveLength(4);
    expect(t.history.undoCommands).toHaveLength(2);

    t.tool.click({ x: 0, y: 0 });
    expect(t.tool.state.mode).toBe('drawing');
    t.tool.click({ x: -50, y: 0 });
    t.tool.keyDown('Enter');
    const a = t.paths()[0]!.anchors;
    expect(a).toHaveLength(5);
    expect(a.at(-1)!.p).toEqual({ x: -50, y: 0 });
  });

  it('flags handles while Ctrl/Cmd is held', () => {
    const { tool } = setup();
    tool.keyDown('Control');
    expect(tool.state.showHandles).toBe(true);
    tool.keyUp('Control');
    expect(tool.state.showHandles).toBe(false);
    tool.pointerMove({ x: 0, y: 0 }, { meta: true });
    expect(tool.state.showHandles).toBe(true);
  });
});

describe('QuickPenTool editing', () => {
  it('highlights a segment within 6 screen px, scaled by zoom', () => {
    const t = setup();
    drawOpen(t);
    const [a0, a1] = t.paths()[0]!.anchors;
    const mid = evalSegment({ p0: a0!.p, c1: a0!.out, c2: a1!.in, p3: a1!.p }, 0.5);
    t.tool.pointerMove({ x: mid.x, y: mid.y + 5 });
    expect(t.tool.state.highlight?.segIndex).toBe(0);
    t.tool.pointerMove({ x: mid.x, y: mid.y + 40 });
    expect(t.tool.state.highlight).toBeNull();

    let zoom = 4;
    const t2 = setup();
    const tool2 = new QuickPenTool(t2.store, t2.history, { layerId: 'L1', pageId: 'p', getZoom: () => zoom });
    tool2.click({ x: 0, y: 0 });
    tool2.click({ x: 100, y: 0 });
    tool2.keyDown('Enter');
    tool2.pointerMove({ x: 50, y: 3 }); // 12 screen px away
    expect(tool2.state.highlight).toBeNull();
    zoom = 1;
    tool2.pointerMove({ x: 50, y: 3 });
    expect(tool2.state.highlight).not.toBeNull();
  });

  it('sculpts a segment with one Command per drag and keeps end anchors', () => {
    const t = setup();
    const path = drawOpen(t);
    const before = structuredClone(path.anchors);
    const count = t.history.undoCommands.length;
    t.tool.pointerDown({ x: 50, y: 0 });
    t.tool.pointerMove({ x: 50, y: -10 });
    t.tool.pointerMove({ x: 50, y: -20 });
    t.tool.pointerMove({ x: 50, y: -30 });
    t.tool.pointerUp({ x: 50, y: -30 });
    expect(t.history.undoCommands).toHaveLength(count + 1);
    const after = t.paths()[0]!.anchors;
    expect(after).toHaveLength(3);
    expect(after[0]!.p).toEqual(before[0]!.p);
    expect(after[1]!.p).toEqual(before[1]!.p);
    expect(after[0]!.out).not.toEqual(before[0]!.out);
    t.history.undo();
    expect(t.paths()[0]!.anchors).toEqual(before);
  });

  it('inserts an anchor when a segment is clicked without dragging', () => {
    const t = setup();
    drawOpen(t);
    t.tool.click({ x: 50, y: 0 });
    expect(t.paths()[0]!.anchors).toHaveLength(4);
    expect(t.tool.state.selectedAnchor).toBe(1);
  });

  it('toggles node type on double-click and Alt-click while editing', () => {
    const t = setup();
    drawOpen(t);
    t.tool.doubleClick({ x: 100, y: 0 });
    expect(t.paths()[0]!.anchors[1]!.type).toBe('corner');
    t.tool.click({ x: 100, y: 0 }, { alt: true });
    expect(t.paths()[0]!.anchors[1]!.type).toBe('smooth');
  });

  it('healing-deletes the selected anchor with Delete/Backspace', () => {
    const t = setup();
    drawOpen(t);
    t.tool.click({ x: 100, y: 0 });
    t.tool.keyDown('Backspace');
    expect(t.paths()[0]!.anchors).toHaveLength(2);
    expect(t.paths()[0]!.anchors.map((a) => a.p)).toEqual([{ x: 0, y: 0 }, { x: 100, y: 100 }]);
  });

  it('deletes the path when fewer than two anchors would remain', () => {
    const t = setup();
    t.tool.click({ x: 0, y: 0 });
    t.tool.click({ x: 100, y: 0 });
    t.tool.click({ x: 0, y: 0 }); // closes a two-anchor path
    expect(t.paths()[0]!.closed).toBe(true);
    const count = t.history.undoCommands.length;
    t.tool.click({ x: 100, y: 0 });
    expect(t.tool.state.selectedAnchor).toBe(1);
    t.tool.keyDown('Delete');
    expect(t.paths()).toHaveLength(0);
    expect(t.history.undoCommands).toHaveLength(count + 1);
    t.history.undo();
    expect(t.paths()).toHaveLength(1);
  });
});

describe('drawPenOverlay', () => {
  const fakeCtx = () => {
    const calls: string[] = [];
    const rec = (n: string) => () => { calls.push(n); };
    const ctx = {
      strokeStyle: '', fillStyle: '', lineWidth: 1,
      save: rec('save'), restore: rec('restore'), beginPath: rec('beginPath'), moveTo: rec('moveTo'),
      lineTo: rec('lineTo'), bezierCurveTo: rec('bezierCurveTo'), closePath: rec('closePath'),
      stroke: rec('stroke'), fillRect: rec('fillRect'), strokeRect: rec('strokeRect'),
      setLineDash: (d: number[]) => { calls.push(`dash:${d.length}`); },
    } as unknown as PenOverlayContext;
    return { ctx, calls };
  };

  it('draws nothing when idle', () => {
    const { tool } = setup();
    const { ctx, calls } = fakeCtx();
    drawPenOverlay(ctx, tool.state, 1);
    expect(calls).toHaveLength(0);
  });

  it('draws a dashed preview and anchors while drawing', () => {
    const { tool } = setup();
    tool.click({ x: 0, y: 0 });
    tool.click({ x: 50, y: 0 });
    tool.pointerMove({ x: 80, y: 40 });
    const { ctx, calls } = fakeCtx();
    drawPenOverlay(ctx, tool.state, 1);
    expect(calls).toContain('dash:2');
    expect(calls.filter((c) => c === 'fillRect')).toHaveLength(2);
    expect(calls).toContain('bezierCurveTo');
  });
});
