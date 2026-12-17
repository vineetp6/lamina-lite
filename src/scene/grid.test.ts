import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { drawGridOverlay } from '../render/gridOverlay';
import { clampGrid, computeGuides, setPageColumns, setPageGrid, setPageGutter, setPageMargins } from './grid';
import { SceneStore } from './store';
import type { Document, Page } from './types';

const mkPage = (grid?: Partial<Page['grid']>): Page => ({
  id: 'A', name: 'A', x: 10, y: 20, w: 400, h: 300,
  grid: { margins: { t: 0, r: 0, b: 0, l: 0 }, columns: 1, gutter: 0, ...grid },
});
function setup() {
  const doc: Document = { version: 1, id: 'd', pages: [mkPage()], layers: [], swatches: [], textStyles: [], assets: {} };
  const store = new SceneStore(doc);
  return { store, history: new History(store) };
}

describe('computeGuides', () => {
  it('computes margin rect, columns and gutters', () => {
    const g = computeGuides(mkPage({ margins: { t: 10, r: 20, b: 30, l: 40 }, columns: 3, gutter: 10 }));
    expect(g.margin).toEqual({ x: 50, y: 30, w: 340, h: 260 });
    expect(g.columns).toHaveLength(3);
    expect(g.columns[0]).toEqual({ x: 50, y: 30, w: 106.66666666666667, h: 260 });
    expect(g.gutters).toHaveLength(2);
    expect(g.columnLines).toHaveLength(6);
    expect(g.gutterLines).toHaveLength(4);
    expect(g.columns[2]!.x + g.columns[2]!.w).toBeCloseTo(390);
  });
  it('has no gutters for a single column', () => {
    const g = computeGuides(mkPage({ gutter: 20 }));
    expect(g.gutters).toHaveLength(0);
    expect(g.columns).toHaveLength(1);
  });
});

describe('clampGrid', () => {
  it('clamps invalid values', () => {
    const c = clampGrid({ margins: { t: -5, r: NaN, b: 0, l: 0 }, columns: 0.4, gutter: -3 }, 100, 100);
    expect(c.margins).toEqual({ t: 0, r: 0, b: 0, l: 0 });
    expect(c.columns).toBe(1);
    expect(c.gutter).toBe(0);
  });
  it('keeps margins and gutters inside the page', () => {
    const c = clampGrid({ margins: { t: 0, r: 500, b: 0, l: 500 }, columns: 4, gutter: 1000 }, 100, 100);
    expect(c.margins.l + c.margins.r).toBeLessThan(100);
    const g = computeGuides({ ...mkPage(), w: 100, h: 100, grid: c });
    expect(g.columns.every((col) => col.w >= 1 - 1e-9)).toBe(true);
  });
  it('limits gutter so columns fit', () => {
    const c = clampGrid({ margins: { t: 0, r: 0, b: 0, l: 0 }, columns: 3, gutter: 1000 }, 400, 300);
    expect(c.gutter).toBeLessThanOrEqual((400 - 3) / 2);
  });
});

describe('setters', () => {
  it('update the page grid, clamp and undo', () => {
    const { store, history } = setup();
    setPageMargins(history, store, 'A', { l: 20 });
    setPageColumns(history, store, 'A', 4);
    setPageGutter(history, store, 'A', 10);
    expect(store.document.pages[0]!.grid).toEqual({ margins: { t: 0, r: 0, b: 0, l: 20 }, columns: 4, gutter: 10 });
    setPageGrid(history, store, 'A', { columns: -2, gutter: -1 });
    expect(store.document.pages[0]!.grid.columns).toBe(1);
    expect(store.document.pages[0]!.grid.gutter).toBe(0);
    history.undo();
    expect(store.document.pages[0]!.grid.columns).toBe(4);
  });
  it('rejects an unknown page', () => {
    const { store, history } = setup();
    expect(() => setPageColumns(history, store, 'zz', 2)).toThrow();
  });
});

describe('drawGridOverlay', () => {
  const fake = () => {
    const calls: number[][] = [];
    return {
      calls,
      ctx: { fillStyle: '', globalAlpha: 1, save() {}, restore() {}, fillRect: (...a: number[]) => { calls.push(a); } },
    };
  };
  it('draws nothing for a default grid', () => {
    const f = fake();
    drawGridOverlay(f.ctx, mkPage(), 1);
    expect(f.calls).toHaveLength(0);
  });
  it('draws bands, margin outline and column lines', () => {
    const f = fake();
    drawGridOverlay(f.ctx, mkPage({ margins: { t: 5, r: 5, b: 5, l: 5 }, columns: 2, gutter: 10 }), 2);
    expect(f.calls.length).toBe(2 + 4 + 4);
  });
});
