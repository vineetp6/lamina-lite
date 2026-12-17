import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { SceneStore } from '../scene/store';
import type { Anchor, Document, Layer, PathObj, PrimitiveObj, Vec2 } from '../scene/types';
import { evalSegment } from '../solver/bezier';
import {
  KAPPA, PrimitiveTool, clampCornerRadius, convertPrimitiveToPath, convertToPath, createPrimitive,
  createPrimitiveFromDrag, primitiveAnchors, setCornerRadius, type PrimitiveKind,
} from './primitives';

const setup = () => {
  const layer: Layer = { id: 'L1', name: 'L1', visible: true, locked: false, opacity: 1, blend: 'normal', children: [] };
  const doc: Document = { version: 1, id: 'd', pages: [], layers: [layer], swatches: [], textStyles: [], assets: {} };
  const store = new SceneStore(doc);
  return { store, history: new History(store), layer };
};
const opts = { pageId: 'p' };

function sample(path: PathObj, perSeg = 50): Vec2[] {
  const pts: Vec2[] = [];
  const a = path.anchors;
  const n = path.closed ? a.length : a.length - 1;
  for (let i = 0; i < n; i++) {
    const p = a[i]!, q = a[(i + 1) % a.length]!;
    for (let j = 0; j <= perSeg; j++) pts.push(evalSegment({ p0: p.p, c1: p.out, c2: q.in, p3: q.p }, j / perSeg));
  }
  return pts;
}

describe('createPrimitive', () => {
  it('clamps corner radius to [0, half the shorter side]', () => {
    expect(clampCornerRadius(100, 40, 20)).toBe(10);
    expect(clampCornerRadius(-5, 40, 20)).toBe(0);
    expect(clampCornerRadius(4, 40, 20)).toBe(4);
    expect(clampCornerRadius(NaN, 40, 20)).toBe(0);
    expect(createPrimitive('rect', 0, 0, 40, 20, { ...opts, cornerRadius: 99 }).cornerRadius).toBe(10);
  });

  it('builds each kind with the right fields', () => {
    expect(createPrimitive('polygon', 0, 0, 10, 10, { ...opts, sides: 6 }).sides).toBe(6);
    expect(createPrimitive('polygon', 0, 0, 10, 10, { ...opts, sides: 1 }).sides).toBe(3);
    expect(createPrimitive('ellipse', 0, 0, 10, 10, opts).cornerRadius).toBeUndefined();
    expect(createPrimitive('line', 0, 0, 10, 10, opts).style.stroke).not.toBeNull();
  });

  it('normalizes a drag in any direction', () => {
    const r = createPrimitiveFromDrag('rect', { x: 50, y: 40 }, { x: 10, y: 20 }, opts);
    expect([r.w, r.h, r.transform[4], r.transform[5]]).toEqual([40, 20, 10, 20]);
    const l = createPrimitiveFromDrag('line', { x: 50, y: 40 }, { x: 10, y: 20 }, opts);
    expect([l.w, l.h, l.transform[4], l.transform[5]]).toEqual([-40, -20, 50, 40]);
  });
});

describe('convertToPath', () => {
  it('rectangle without radius is a closed 4-corner path', () => {
    const p = convertToPath(createPrimitive('rect', 5, 6, 30, 20, opts));
    expect(p.closed).toBe(true);
    expect(p.anchors.map((a) => a.p)).toEqual([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 20 }, { x: 0, y: 20 }]);
    expect(p.transform[4]).toBe(5);
  });

  it('ellipse uses kappa handles and stays on the ellipse', () => {
    const prim = createPrimitive('ellipse', 0, 0, 20, 10, opts);
    const path = convertToPath(prim);
    expect(path.anchors).toHaveLength(4);
    expect(path.anchors[0]!.out.x - path.anchors[0]!.p.x).toBeCloseTo(10 * KAPPA, 9);
    for (const q of sample(path)) {
      const v = ((q.x - 10) / 10) ** 2 + ((q.y - 5) / 5) ** 2;
      expect(Math.abs(Math.sqrt(v) - 1)).toBeLessThan(1e-3);
    }
  });

  it('rounded rectangle corners follow a circular arc', () => {
    const path = convertToPath(createPrimitive('rect', 0, 0, 40, 30, { ...opts, cornerRadius: 8 }));
    expect(path.anchors).toHaveLength(8);
    for (const q of sample(path)) {
      // Inside the bounding box, and in the top-left corner region, on the arc about (8, 8).
      expect(q.x).toBeGreaterThanOrEqual(-1e-9);
      expect(q.y).toBeGreaterThanOrEqual(-1e-9);
      if (q.x < 8 && q.y < 8) expect(Math.abs(Math.hypot(q.x - 8, q.y - 8) - 8)).toBeLessThan(0.01);
    }
  });

  it('fully rounded rectangle (radius = half the short side) is finite and closed', () => {
    const path = convertToPath(createPrimitive('rect', 0, 0, 40, 20, { ...opts, cornerRadius: 1000 }));
    for (const a of path.anchors) for (const v of [a.p, a.in, a.out]) expect(Number.isFinite(v.x + v.y)).toBe(true);
    expect(path.closed).toBe(true);
  });

  it('line is an open two-anchor path', () => {
    const path = convertToPath(createPrimitive('line', 0, 0, 10, -5, opts));
    expect(path.closed).toBe(false);
    expect(path.anchors.map((a: Anchor) => a.p)).toEqual([{ x: 0, y: 0 }, { x: 10, y: -5 }]);
  });

  it('polygon has `sides` vertices on the inscribed ellipse, first at the top', () => {
    const { anchors } = primitiveAnchors(createPrimitive('polygon', 0, 0, 20, 20, { ...opts, sides: 6 }));
    expect(anchors).toHaveLength(6);
    expect(anchors[0]!.p.x).toBeCloseTo(10);
    expect(anchors[0]!.p.y).toBeCloseTo(0);
    for (const a of anchors) expect(Math.hypot(a.p.x - 10, a.p.y - 10)).toBeCloseTo(10);
  });

  it('keeps style, id and placement; replaces the primitive in place via one Command', () => {
    const { store, history, layer } = setup();
    history.run('a', [{ op: 'add', node: createPrimitive('rect', 0, 0, 5, 5, { ...opts, id: 'a' }), parentId: 'L1', index: 0 }]);
    history.run('b', [{ op: 'add', node: createPrimitive('ellipse', 0, 0, 5, 5, { ...opts, id: 'b' }), parentId: 'L1', index: 1 }]);
    const before = history.undoCommands.length;
    convertPrimitiveToPath(history, store, 'a');
    expect(history.undoCommands.length).toBe(before + 1);
    expect(layer.children.map((c) => [c.id, (c as PrimitiveObj).type])).toEqual([['a', 'path'], ['b', 'ellipse']]);
    history.undo();
    expect((store.get('a') as PrimitiveObj).type).toBe('rect');
    expect(store.checkConsistency()).toEqual([]);
  });
});

describe('setCornerRadius', () => {
  it('stores a clamped radius and is undoable', () => {
    const { store, history } = setup();
    history.run('a', [{ op: 'add', node: createPrimitive('rect', 0, 0, 40, 20, { ...opts, id: 'a' }), parentId: 'L1', index: 0 }]);
    expect(setCornerRadius(history, store, 'a', 50)).toBe(10);
    expect((store.get('a') as PrimitiveObj).cornerRadius).toBe(10);
    history.undo();
    expect((store.get('a') as PrimitiveObj).cornerRadius).toBe(0);
  });
});

describe('PrimitiveTool', () => {
  const tool = (kind: PrimitiveKind, extra = {}) => {
    const s = setup();
    return { ...s, tool: new PrimitiveTool(s.history, s.store, { kind, parentId: 'L1', pageId: 'p', ...extra }) };
  };

  it('coalesces a whole drag into one undoable Command', () => {
    const { tool: t, history, layer } = tool('rect');
    t.down({ x: 10, y: 10 });
    t.move({ x: 20, y: 15 });
    t.move({ x: 50, y: 40 });
    const node = t.up({ x: 60, y: 50 });
    expect(history.undoCommands).toHaveLength(1);
    expect(layer.children).toHaveLength(1);
    expect([node!.w, node!.h, node!.transform[4], node!.transform[5]]).toEqual([50, 40, 10, 10]);
    history.undo();
    expect(layer.children).toHaveLength(0);
    history.redo();
    expect((layer.children[0] as PrimitiveObj).w).toBe(50);
  });

  it('records nothing for a click or a zero-area drag', () => {
    const { tool: t, history, layer } = tool('ellipse');
    t.down({ x: 5, y: 5 });
    expect(t.up()).toBeNull();
    t.down({ x: 5, y: 5 });
    t.move({ x: 25, y: 5 });
    expect(t.up({ x: 25, y: 5 })).toBeNull();
    expect(history.undoCommands).toHaveLength(0);
    expect(layer.children).toHaveLength(0);
    expect(history.inTransaction).toBe(false);
  });

  it('supports negative-direction lines, Shift constraint and cancel', () => {
    const { tool: t, history, layer } = tool('line');
    t.down({ x: 10, y: 10 });
    const line = t.up({ x: 0, y: 4 });
    expect([line!.w, line!.h]).toEqual([-10, -6]);

    const sq = tool('rect');
    sq.tool.down({ x: 0, y: 0 });
    sq.tool.move({ x: 30, y: 10 }, { shift: true });
    expect([sq.tool.current!.w, sq.tool.current!.h]).toEqual([30, 30]);
    sq.tool.cancel();
    expect(sq.layer.children).toHaveLength(0);
    expect(sq.history.undoCommands).toHaveLength(0);
    expect(history.undoCommands).toHaveLength(1);
    expect(layer.children).toHaveLength(1);
  });

  it('re-clamps corner radius while resizing', () => {
    const { tool: t } = tool('rect', { cornerRadius: 30 });
    t.down({ x: 0, y: 0 });
    t.move({ x: 100, y: 100 });
    expect(t.current!.cornerRadius).toBe(30);
    t.move({ x: 40, y: 20 });
    expect(t.current!.cornerRadius).toBe(10);
    t.up();
  });

});
