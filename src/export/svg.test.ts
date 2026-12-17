import { describe, expect, it } from 'vitest';
import type { Anchor, Document, Layer, Page, PathObj, PrimitiveObj, Style } from '../scene/types';
import { exportSvg, formatNumber, parsePathData, pathData } from './svg';

const corner = (x: number, y: number): Anchor => ({
  p: { x, y }, in: { x, y }, out: { x, y }, type: 'corner', independent: false,
});
const solid = (color: string) => ({ kind: 'solid' as const, color });
const style = (over: Partial<Style> = {}): Style => ({ fill: solid('#f00'), stroke: null, ...over });

const path = (id: string, over: Partial<PathObj> = {}): PathObj => ({
  id, pageId: 'p1', transform: [1, 0, 0, 1, 0, 0], opacity: 1, blend: 'normal',
  type: 'path', anchors: [corner(0, 0), corner(10, 0), corner(10, 10)], closed: true, style: style(), ...over,
});

const layer = (children: Layer['children']): Layer => ({
  id: 'L1', name: 'L1', visible: true, locked: false, opacity: 1, blend: 'normal', children,
});
const page: Page = {
  id: 'p1', name: 'P', x: 5, y: 6, w: 100, h: 50,
  grid: { margins: { t: 0, r: 0, b: 0, l: 0 }, columns: 1, gutter: 0 },
};
const docOf = (layers: Layer[], swatches: Document['swatches'] = []): Document => ({
  version: 1, id: 'd', pages: [page], layers, swatches, textStyles: [], assets: {},
});

describe('formatNumber / pathData', () => {
  it('rounds to 2 decimals and strips trailing zeros', () => {
    expect(formatNumber(1.5)).toBe('1.5');
    expect(formatNumber(2)).toBe('2');
    expect(formatNumber(1.006)).toBe('1.01');
    expect(formatNumber(-0.001)).toBe('0');
  });

  it('emits minified absolute M/C/Z only', () => {
    const d = pathData([corner(0, 0), corner(10, 0), corner(10, 10)], true);
    expect(d).toBe('M0 0C0 0 10 0 10 0C10 0 10 10 10 10C10 10 0 0 0 0Z');
    expect(d).not.toMatch(/[a-bd-yA-BD-LN-Y]/);
  });
});

describe('parsePathData', () => {
  it('round-trips anchors and handles within 0.01', () => {
    const anchors: Anchor[] = [
      { p: { x: 1.234, y: 2 }, in: { x: 0, y: 1 }, out: { x: 2.5, y: 3.333 }, type: 'smooth', independent: false },
      { p: { x: 20, y: -4.5 }, in: { x: 15, y: -5 }, out: { x: 25, y: -4 }, type: 'smooth', independent: false },
      { p: { x: 8, y: 9 }, in: { x: 7, y: 9 }, out: { x: 9, y: 9 }, type: 'smooth', independent: false },
    ];
    for (const closed of [false, true]) {
      const parsed = parsePathData(pathData(anchors, closed));
      expect(parsed.closed).toBe(closed);
      expect(parsed.anchors).toHaveLength(3);
      parsed.anchors.forEach((a, i) => {
        const o = anchors[i]!;
        for (const k of ['p', 'in', 'out'] as const) {
          // Open-path end handles are not part of the geometry and are not emitted.
          if (!closed && ((i === 0 && k === 'in') || (i === 2 && k === 'out'))) continue;
          expect(Math.abs(a[k].x - o[k].x)).toBeLessThanOrEqual(0.01);
          expect(Math.abs(a[k].y - o[k].y)).toBeLessThanOrEqual(0.01);
        }
      });
    }
  });
});

describe('exportSvg', () => {
  it('exports a page with viewBox, fill and transform', () => {
    const p = path('a', { transform: [1, 0, 0, 1, 7, 8] });
    const svg = exportSvg(docOf([layer([p])]), { page });
    expect(svg).toContain('viewBox="5 6 100 50"');
    expect(svg).toContain('<path d="M0 0');
    expect(svg).toContain('fill="#f00"');
    expect(svg).toContain('transform="matrix(1 0 0 1 7 8)"');
  });

  it('only includes nodes on the page and skips hidden layers', () => {
    const other = path('b', { pageId: 'p2' });
    const hidden = { ...layer([path('c')]), visible: false };
    const svg = exportSvg(docOf([layer([path('a'), other]), hidden]), { page });
    expect(svg.match(/<path /g)).toHaveLength(1);
  });

  it('writes strokes with width, dash, cap and join', () => {
    const s: Style = {
      fill: null,
      stroke: { paint: solid('#000'), width: 3, align: 'center', dash: [4, 2], cap: 'round', join: 'bevel' },
    };
    const svg = exportSvg(docOf([layer([path('a', { style: s })])]), { page });
    expect(svg).toContain('fill="none"');
    expect(svg).toContain('stroke="#000" stroke-width="3" stroke-dasharray="4 2" stroke-linecap="round" stroke-linejoin="bevel"');
  });

  it('emits inside alignment as a clipPath with doubled width', () => {
    const s: Style = {
      fill: null,
      stroke: { paint: solid('#000'), width: 3, align: 'inside', dash: [], cap: 'butt', join: 'miter' },
    };
    const svg = exportSvg(docOf([layer([path('a', { style: s })])]), { page });
    expect(svg).toContain('<clipPath id="c1">');
    expect(svg).toContain('stroke-width="6"');
    expect(svg).toContain('clip-path="url(#c1)"');
  });

  it('emits outside alignment as a mask', () => {
    const s: Style = {
      fill: null,
      stroke: { paint: solid('#000'), width: 2, align: 'outside', dash: [], cap: 'butt', join: 'miter' },
    };
    const svg = exportSvg(docOf([layer([path('a', { style: s })])]), { page });
    expect(svg).toContain('<mask id="m1"');
    expect(svg).toContain('mask="url(#m1)"');
  });

  it('falls back to centered stroke on open paths', () => {
    const s: Style = {
      fill: null,
      stroke: { paint: solid('#000'), width: 2, align: 'inside', dash: [], cap: 'butt', join: 'miter' },
    };
    const svg = exportSvg(docOf([layer([path('a', { closed: false, style: s })])]), { page });
    expect(svg).not.toContain('clipPath');
    expect(svg).toContain('stroke-width="2"');
  });

  it('writes linear gradients in defs and resolves swatches', () => {
    const grad = { kind: 'linear' as const, from: { x: 0, y: 0 }, to: { x: 10, y: 0 },
      stops: [{ offset: 0, color: '#000' }, { offset: 1, color: '#fff' }] };
    const doc = docOf(
      [layer([
        path('a', { style: style({ fill: { kind: 'swatch', swatchId: 's1' } }) }),
        path('b', { style: style({ fill: { kind: 'swatch', swatchId: 's2' } }) }),
      ])],
      [{ id: 's1', name: 'g', paint: grad }, { id: 's2', name: 'c', paint: solid('#0f0') }],
    );
    const svg = exportSvg(doc, { page });
    expect(svg).toContain('<defs><linearGradient id="g1"');
    expect(svg).toContain('<stop offset="1" stop-color="#fff"/>');
    expect(svg).toContain('fill="url(#g1)"');
    expect(svg).toContain('fill="#0f0"');
    expect(svg).not.toContain('swatch');
  });

  it('converts primitives to paths', () => {
    const rect: PrimitiveObj = {
      id: 'r', pageId: 'p1', transform: [1, 0, 0, 1, 0, 0], opacity: 1, blend: 'normal',
      type: 'rect', w: 20, h: 10, style: style(),
    };
    const svg = exportSvg(docOf([layer([rect])]), { page });
    expect(svg).toContain('<path d="M0 0C0 0 20 0 20 0');
    expect(svg).not.toContain('<rect');
  });

  it('exports only selected nodes with computed bounds', () => {
    const a = path('a');
    const b = path('b', { transform: [1, 0, 0, 1, 100, 100] });
    const svg = exportSvg(docOf([layer([a, b])]), { nodeIds: ['b'] });
    expect(svg.match(/<path /g)).toHaveLength(1);
    expect(svg).toContain('viewBox="100 100 10 10"');
  });

  it('exports only selected layers', () => {
    const l2 = { ...layer([path('z')]), id: 'L2' };
    const svg = exportSvg(docOf([layer([path('a')]), l2]), { layerIds: ['L2'] });
    expect(svg.match(/<path /g)).toHaveLength(1);
  });
});
