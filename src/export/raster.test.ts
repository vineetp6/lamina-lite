import { describe, expect, it } from 'vitest';
import type { Document, Layer, PathObj } from '../scene/types';
import type { RenderContext } from '../render/renderer';
import {
  ExportError, exportRaster, rasterSize, type CanvasEncoder, type CanvasFactory, type ExportCanvas,
} from './raster';

function setup() {
  const calls: string[] = [];
  const created: Array<{ w: number; h: number }> = [];
  const rec = (name: string) => (...args: unknown[]) => { calls.push(`${name}(${args.join(',')})`); };
  const ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: '', lineJoin: '', globalAlpha: 1, globalCompositeOperation: '',
    save: rec('save'), restore: rec('restore'), setTransform: rec('setTransform'),
    transform: rec('transform'), setLineDash: rec('setLineDash'),
    fill() { calls.push(`fill:${String(ctx.fillStyle)}`); },
    stroke: rec('stroke'),
    fillRect(...a: unknown[]) { calls.push(`fillRect:${String(ctx.fillStyle)}(${a.join(',')})`); },
    clearRect: rec('clearRect'),
    beginPath: rec('beginPath'), moveTo: rec('moveTo'), bezierCurveTo: rec('bezierCurveTo'),
    closePath: rec('closePath'), clip: rec('clip'), rect: rec('rect'),
    createLinearGradient: () => ({ addColorStop: rec('stop') }),
  } as unknown as RenderContext;
  const createCanvas: CanvasFactory = (width, height) => {
    created.push({ w: width, h: height });
    return { width, height, getContext: () => ctx } as ExportCanvas;
  };
  const encode: CanvasEncoder = async (c, mime, q) => new TextEncoder().encode(`${c.width}x${c.height}|${mime}|${q}`);
  return { calls, created, createCanvas, encode };
}

const page = { id: 'p1', name: 'P', x: 10, y: 20, w: 100, h: 50, grid: { margins: { t: 5, r: 5, b: 5, l: 5 }, columns: 3, gutter: 4 } };
const pt = (x: number, y: number) => ({ x, y });
const anchor = (x: number, y: number) => ({ p: pt(x, y), in: pt(x, y), out: pt(x, y), type: 'corner' as const, independent: false });
const path = (id: string, color: string): PathObj => ({
  id, pageId: 'p1', transform: [1, 0, 0, 1, 0, 0], opacity: 1, blend: 'normal', type: 'path',
  anchors: [anchor(0, 0), anchor(10, 0), anchor(10, 10)], closed: true, style: { fill: { kind: 'solid', color }, stroke: null },
});
const layer: Layer = { id: 'l1', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal', children: [path('a', '#111111'), path('b', '#222222')] };
const doc: Document = { version: 1, id: 'd', pages: [page], layers: [layer], swatches: [], textStyles: [], assets: {} };

describe('exportRaster', () => {
  it('2x pixel dimensions are exactly twice 1x', async () => {
    const s = setup();
    await exportRaster(doc, { format: 'png', scale: 1, page, ...s });
    await exportRaster(doc, { format: 'png', scale: 2, page, ...s });
    expect(s.created).toEqual([{ w: 100, h: 50 }, { w: 200, h: 100 }]);
  });

  it('rounds fractional sizes', () => {
    expect(rasterSize(10.4, 10.6, 1)).toEqual({ width: 10, height: 11 });
    expect(rasterSize(10.5, 3.25, 2)).toEqual({ width: 21, height: 7 });
  });

  it('maps the page rect to the canvas via the renderer viewport', async () => {
    const s = setup();
    await exportRaster(doc, { format: 'png', scale: 2, page, ...s });
    expect(s.calls).toContain('setTransform(2,0,0,2,-20,-40)');
    expect(s.calls).toContain('fill:#111111');
    // grid guides are not exported
    expect(s.calls.filter((c) => c.startsWith('fillRect')).length).toBe(1);
  });

  it('fills JPG white and encodes with the JPEG mime type', async () => {
    const s = setup();
    const out = await exportRaster(doc, { format: 'jpg', scale: 1, page, ...s }) as Uint8Array;
    expect(s.calls[0]).toBe('setTransform(1,0,0,1,0,0)');
    expect(s.calls[1]).toBe('fillRect:#ffffff(0,0,100,50)');
    expect(new TextDecoder().decode(out)).toBe('100x50|image/jpeg|0.92');
  });

  it('keeps PNG and WebP transparent', async () => {
    const s = setup();
    const out = await exportRaster(doc, { format: 'webp', scale: 1, page, ...s }) as Uint8Array;
    expect(s.calls.some((c) => c.startsWith('fillRect:#ffffff'))).toBe(false);
    expect(new TextDecoder().decode(out)).toContain('image/webp');
  });

  it('exports only the selected nodes', async () => {
    const s = setup();
    await exportRaster(doc, { format: 'png', scale: 1, page, nodeIds: ['b'], ...s });
    expect(s.calls).toContain('fill:#222222');
    expect(s.calls).not.toContain('fill:#111111');
  });

  it('throws ExportError before allocating a canvas when a dimension is too large', async () => {
    const s = setup();
    await expect(exportRaster(doc, { format: 'png', scale: 2, page, limits: { maxDimension: 150 }, ...s }))
      .rejects.toBeInstanceOf(ExportError);
    expect(s.created).toHaveLength(0);
  });

  it('throws ExportError when the area limit is exceeded', async () => {
    const s = setup();
    await expect(exportRaster(doc, { format: 'png', scale: 1, page, limits: { maxArea: 4999 }, ...s }))
      .rejects.toBeInstanceOf(ExportError);
    expect(s.created).toHaveLength(0);
  });

  it('allows a size exactly at the limit', async () => {
    const s = setup();
    await exportRaster(doc, { format: 'png', scale: 1, page, limits: { maxDimension: 100, maxArea: 5000 }, ...s });
    expect(s.created).toHaveLength(1);
  });
});
