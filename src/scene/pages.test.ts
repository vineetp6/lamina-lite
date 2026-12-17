import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { identity } from './matrix';
import { SceneStore } from './store';
import type { Document, ImageObj, Page, PrimitiveObj } from './types';
import { PAGE_GAP, PageError, addPage, deletePage, duplicatePage, reorderPage, resizePage } from './pages';

const page = (id: string, x: number, w = 100): Page => ({
  id, name: id, x, y: 0, w, h: 100, grid: { margins: { t: 0, r: 0, b: 0, l: 0 }, columns: 1, gutter: 0 },
});
const rect = (id: string, pageId: string): PrimitiveObj => ({
  id, pageId, transform: identity(), opacity: 1, blend: 'normal', type: 'rect', w: 5, h: 5,
  style: { fill: null, stroke: null },
});

function setup() {
  const img: ImageObj = {
    id: 'img', pageId: 'A', transform: identity(), opacity: 1, blend: 'normal', type: 'image', assetId: 'h',
    crop: null, imageTransform: identity(), clipFrameId: 'a1', adjust: { brightness: 1, contrast: 1, saturation: 1, blur: 0 },
  };
  const doc: Document = {
    version: 1, id: 'd', pages: [page('A', 0), page('B', 140)], swatches: [], textStyles: [], assets: {},
    layers: [{ id: 'L', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal',
      children: [rect('a1', 'A'), img, rect('b1', 'B')] }],
  };
  const store = new SceneStore(doc);
  return { store, history: new History(store), doc };
}
const disjoint = (pages: Page[]) =>
  pages.every((p, i) => pages.every((q, j) => i === j || p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y));
const tx = (s: SceneStore, id: string) => (s.get(id) as PrimitiveObj).transform[4];

describe('pages', () => {
  it('adds a page to the right without overlap, and undoes', () => {
    const { store, history, doc } = setup();
    const id = addPage(history, store);
    expect(doc.pages.at(-1)!.id).toBe(id);
    expect(doc.pages.at(-1)!.x).toBe(240 + PAGE_GAP);
    expect(disjoint(doc.pages)).toBe(true);
    history.undo();
    expect(doc.pages).toHaveLength(2);
  });

  it('duplicates a page with new ids, moved content, and pushes later pages', () => {
    const { store, history, doc } = setup();
    const id = duplicatePage(history, store, 'A');
    expect(doc.pages.map((p) => p.id)).toEqual(['A', id, 'B']);
    expect(disjoint(doc.pages)).toBe(true);
    const copy = doc.pages[1]!;
    const copies = doc.layers[0]!.children.filter((n) => 'pageId' in n && n.pageId === id);
    expect(copies).toHaveLength(2);
    expect(copies.every((n) => !['a1', 'img'].includes(n.id))).toBe(true);
    expect(tx(store, copies[0]!.id)).toBe(copy.x);
    expect((copies[1] as ImageObj).clipFrameId).toBe(copies[0]!.id);
    expect(tx(store, 'b1')).toBe(doc.pages[2]!.x - 140);
    expect(store.checkConsistency()).toEqual([]);
    history.undo();
    expect(doc.pages.map((p) => p.id)).toEqual(['A', 'B']);
    expect(tx(store, 'b1')).toBe(0);
    expect(doc.layers[0]!.children).toHaveLength(3);
  });

  it('resize pushes later pages and their content', () => {
    const { store, history, doc } = setup();
    resizePage(history, store, 'A', 300, 100);
    expect(doc.pages[1]!.x).toBe(300 + PAGE_GAP);
    expect(tx(store, 'b1')).toBe(300 + PAGE_GAP - 140);
    expect(disjoint(doc.pages)).toBe(true);
    expect(() => resizePage(history, store, 'A', 0, 10)).toThrow(PageError);
  });

  it('reorders pages left to right with content', () => {
    const { store, history, doc } = setup();
    reorderPage(history, store, 'B', 0);
    expect(doc.pages.map((p) => [p.id, p.x])).toEqual([['B', 0], ['A', 100 + PAGE_GAP]]);
    expect(tx(store, 'b1')).toBe(-140);
    expect(tx(store, 'a1')).toBe(100 + PAGE_GAP);
  });

  it('deletes a page with its content and rejects deleting the last page', () => {
    const { store, history, doc } = setup();
    deletePage(history, store, 'A');
    expect(doc.pages.map((p) => p.id)).toEqual(['B']);
    expect(store.has('a1')).toBe(false);
    expect(() => deletePage(history, store, 'B')).toThrow(PageError);
    expect(doc.pages).toHaveLength(1);
    history.undo();
    expect(store.has('a1')).toBe(true);
    expect(doc.pages).toHaveLength(2);
  });
});
