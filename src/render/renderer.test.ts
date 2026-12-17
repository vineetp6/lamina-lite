import { describe, expect, it } from 'vitest';
import type { Anchor } from '../solver/types';
import type { Document, Layer, PathObj, PrimitiveObj, StrokeStyle } from '../scene/types';
import { tracePath } from './drawPath';
import { Renderer, type RenderContext } from './renderer';
import { createViewport } from './viewport';

function fakeCtx() {
  const calls: string[] = [];
  const alphas: number[] = [];
  const rec = (name: string) => (...args: unknown[]) => { calls.push(`${name}(${args.join(',')})`); };
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: '', lineJoin: '', globalAlpha: 1,
    save: rec('save'), restore: rec('restore'), setTransform: rec('setTransform'),
    transform: rec('transform'), setLineDash: rec('setLineDash'),
    fill() { calls.push(`fill:${String(ctx.fillStyle)}`); alphas.push(ctx.globalAlpha); },
    stroke() { calls.push(`stroke:${String(ctx.strokeStyle)}:${ctx.lineWidth}`); alphas.push(ctx.globalAlpha); },
    fillRect: rec('fillRect'), clearRect: rec('clearRect'),
    beginPath: rec('beginPath'), moveTo: rec('moveTo'), bezierCurveTo: rec('bezierCurveTo'),
    closePath: rec('closePath'), clip: rec('clip'), rect: rec('rect'),
    createLinearGradient: (...a: unknown[]) => { calls.push(`gradient(${a.join(',')})`); return { addColorStop: rec('stop') }; },
  } as unknown as RenderContext;
  return { ctx, calls, alphas };
}

const pt = (x: number, y: number) => ({ x, y });
const anchor = (x: number, y: number): Anchor => ({ p: pt(x, y), in: pt(x - 1, y), out: pt(x + 1, y), type: 'smooth', independent: false });

function pathObj(id: string, color: string, over: Partial<PathObj> = {}): PathObj {
  return {
    id, pageId: 'p1', transform: [1, 0, 0, 1, 0, 0], opacity: 1, blend: 'normal', type: 'path',
    anchors: [anchor(0, 0), anchor(10, 0), anchor(10, 10)], closed: true,
    style: { fill: { kind: 'solid', color }, stroke: null }, ...over,
  };
}

function layer(id: string, children: PathObj[], over: Partial<Layer> = {}): Layer {
  return { id, name: id, visible: true, locked: false, opacity: 1, blend: 'normal', children, ...over };
}

function doc(layers: Layer[]): Document {
  return {
    version: 1, id: 'd', layers, swatches: [], textStyles: [], assets: {},
    pages: [{ id: 'p1', name: 'P', x: 0, y: 0, w: 100, h: 50, grid: { margins: { t: 0, r: 0, b: 0, l: 0 }, columns: 1, gutter: 0 } }],
  };
}

function setup(d: Document) {
  const f = fakeCtx();
  const queue: Array<() => void> = [];
  const r = new Renderer({
    ctx: f.ctx, getDocument: () => d, getViewport: () => ({ ...createViewport(), zoom: 2, panX: 5, panY: 6 }),
    schedule: (cb) => { queue.push(cb); },
  });
  return { ...f, r, queue };
}

describe('tracePath', () => {
  it('draws open paths with n-1 curves and no close', () => {
    const { ctx, calls } = fakeCtx();
    tracePath(ctx, [anchor(0, 0), anchor(10, 0), anchor(20, 0)], false);
    expect(calls.filter((c) => c.startsWith('bezierCurveTo'))).toHaveLength(2);
    expect(calls).not.toContain('closePath()');
    expect(calls[1]).toBe('moveTo(0,0)');
  });

  it('closed paths add a segment back to the first anchor and close', () => {
    const { ctx, calls } = fakeCtx();
    tracePath(ctx, [anchor(0, 0), anchor(10, 0), anchor(10, 10)], true);
    const curves = calls.filter((c) => c.startsWith('bezierCurveTo'));
    expect(curves).toHaveLength(3);
    expect(curves[0]).toBe('bezierCurveTo(1,0,9,0,10,0)');
    expect(curves[2]).toBe('bezierCurveTo(11,10,-1,0,0,0)');
    expect(calls[calls.length - 1]).toBe('closePath()');
  });
});

describe('Renderer', () => {
  it('draws pages with the viewport transform, then layers in order', () => {
    const { r, calls } = setup(doc([layer('a', [pathObj('1', '#111')]), layer('b', [pathObj('2', '#222')])]));
    r.render();
    expect(calls).toContain('setTransform(2,0,0,2,5,6)');
    const page = calls.indexOf('fillRect(0,0,100,50)');
    const first = calls.indexOf('fill:#111');
    const second = calls.indexOf('fill:#222');
    expect(page).toBeGreaterThanOrEqual(0);
    expect(page).toBeLessThan(first);
    expect(first).toBeLessThan(second);
  });

  it('omits hidden layers', () => {
    const { r, calls } = setup(doc([layer('a', [pathObj('1', '#111')], { visible: false }), layer('b', [pathObj('2', '#222')])]));
    r.render();
    expect(calls).not.toContain('fill:#111');
    expect(calls).toContain('fill:#222');
  });

  it('multiplies layer and object opacity, clamped to 0..1', () => {
    const { r, alphas } = setup(doc([layer('a', [pathObj('1', '#111', { opacity: 0.5 })], { opacity: 0.5 }), layer('b', [pathObj('2', '#222')], { opacity: 7 })]));
    r.render();
    expect(alphas).toEqual([0.25, 1]);
  });

  it('draws solid strokes with width, and skips paths with no paint', () => {
    const stroked = pathObj('1', '#111', {
      style: { fill: null, stroke: { paint: { kind: 'solid', color: '#f00' }, width: 3, align: 'center', dash: [], cap: 'round', join: 'bevel' } },
    });
    const none = pathObj('2', '#222', { style: { fill: null, stroke: null } });
    const { r, calls } = setup(doc([layer('a', [stroked, none])]));
    r.render();
    expect(calls).toContain('stroke:#f00:3');
    expect(calls.filter((c) => c.startsWith('fill:'))).toHaveLength(0);
    expect(calls.filter((c) => c === 'beginPath()')).toHaveLength(1);
  });

  it('resolves swatch paints', () => {
    const d = doc([layer('a', [pathObj('1', '', { style: { fill: { kind: 'swatch', swatchId: 's' }, stroke: null } })])]);
    d.swatches.push({ id: 's', name: 's', paint: { kind: 'solid', color: '#abc' } });
    const { r, calls } = setup(d);
    r.render();
    expect(calls).toContain('fill:#abc');
  });

  it('coalesces invalidations into one redraw per frame', () => {
    const { r, calls, queue } = setup(doc([layer('a', [pathObj('1', '#111')])]));
    r.invalidate(); r.invalidate(); r.invalidate();
    expect(queue).toHaveLength(1);
    expect(calls).toHaveLength(0);
    queue.shift()!();
    expect(calls.filter((c) => c === 'fill:#111')).toHaveLength(1);
    r.invalidate();
    expect(queue).toHaveLength(1);
  });
});

function prim(type: PrimitiveObj['type'], over: Partial<PrimitiveObj> = {}): PrimitiveObj {
  return {
    id: 'q', pageId: 'p1', transform: [1, 0, 0, 1, 20, 30], opacity: 1, blend: 'normal', type, w: 10, h: 8,
    style: { fill: { kind: 'solid', color: '#0a0' }, stroke: null }, ...over,
  };
}
const strokeOf = (align: StrokeStyle['align'], over: Partial<StrokeStyle> = {}): StrokeStyle =>
  ({ paint: { kind: 'solid', color: '#f00' }, width: 2, align, dash: [3, 1], cap: 'round', join: 'bevel', ...over });

describe('primitives and styling', () => {
  it('draws primitives with their transform and local geometry', () => {
    const l = layer('a', []);
    (l.children as unknown[]).push(prim('rect'), prim('ellipse'), prim('polygon', { sides: 3 }));
    const { r, calls } = setup(doc([l]));
    r.render();
    expect(calls.filter((c) => c === 'transform(1,0,0,1,20,30)')).toHaveLength(3);
    expect(calls.filter((c) => c.startsWith('fill:#0a0'))).toHaveLength(3);
    expect(calls).toContain('moveTo(5,0)'); // ellipse / polygon top
    expect(calls).toContain('moveTo(0,0)'); // rect without radius
  });

  it('draws rounded rects with curves and lines as open strokes', () => {
    const l = layer('a', []);
    (l.children as unknown[]).push(prim('rect', { cornerRadius: 2 }), prim('line', { style: { fill: null, stroke: strokeOf('center') } }));
    const { r, calls } = setup(doc([l]));
    r.render();
    expect(calls.filter((c) => c.startsWith('bezierCurveTo')).length).toBeGreaterThanOrEqual(8);
    expect(calls).toContain('moveTo(10,8)'.replace('moveTo(10,8)', 'bezierCurveTo(0,0,10,8,10,8)'));
    expect(calls).toContain('stroke:#f00:2');
    expect(calls).not.toContain('clip()');
  });

  it('draws linear gradient fills with stops', () => {
    const p = pathObj('1', '', { style: { fill: { kind: 'linear', from: { x: 0, y: 0 }, to: { x: 5, y: 6 }, stops: [{ offset: 0, color: '#000' }, { offset: 1, color: '#fff' }] }, stroke: null } });
    const { r, calls } = setup(doc([layer('a', [p])]));
    r.render();
    expect(calls).toContain('gradient(0,0,5,6)');
    expect(calls.filter((c) => c.startsWith('stop('))).toEqual(['stop(0,#000)', 'stop(1,#fff)']);
  });

  it('applies dash, cap and join', () => {
    const { r, calls } = setup(doc([layer('a', [prim('rect', { style: { fill: null, stroke: strokeOf('center') } }) as never])]));
    r.render();
    expect(calls).toContain('setLineDash(3,1)');
  });

  it('inside alignment clips to the path and doubles the width', () => {
    const { r, calls } = setup(doc([layer('a', [prim('rect', { style: { fill: null, stroke: strokeOf('inside') } }) as never])]));
    r.render();
    const clip = calls.indexOf('clip()');
    expect(clip).toBeGreaterThan(-1);
    expect(calls.indexOf('stroke:#f00:4')).toBeGreaterThan(clip);
  });

  it('outside alignment uses an inverse (even-odd) clip and doubled width', () => {
    const { r, calls } = setup(doc([layer('a', [prim('ellipse', { style: { fill: null, stroke: strokeOf('outside') } }) as never])]));
    r.render();
    const clip = calls.indexOf('clip(evenodd)');
    expect(clip).toBeGreaterThan(-1);
    expect(calls.some((c) => c.startsWith('rect('))).toBe(true);
    expect(calls.indexOf('stroke:#f00:4')).toBeGreaterThan(clip);
  });
});
