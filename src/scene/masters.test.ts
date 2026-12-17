import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { exportSvg } from '../export/svg';
import { identity } from './matrix';
import { SceneStore } from './store';
import { addPage } from './pages';
import { clearMaster, markMaster, resolveMasters } from './masters';
import type { Document, GroupObj, Page, PrimitiveObj } from './types';

const page = (id: string, x: number): Page => ({
  id, name: id, x, y: 0, w: 100, h: 100, grid: { margins: { t: 0, r: 0, b: 0, l: 0 }, columns: 1, gutter: 0 },
});
const rect = (id: string, pageId: string): PrimitiveObj => ({
  id, pageId, transform: identity(), opacity: 1, blend: 'normal', type: 'rect', w: 5, h: 5,
  style: { fill: { kind: 'solid', color: '#f00' }, stroke: null },
});
const group = (id: string, pageId: string, children: (PrimitiveObj | GroupObj)[]): GroupObj => ({
  id, pageId, transform: [1, 0, 0, 1, 10, 20], opacity: 1, blend: 'normal', type: 'group', master: false, children,
});

function setup() {
  const inner = group('inner', 'A', [rect('r2', 'A')]);
  const doc: Document = {
    version: 1, id: 'd', pages: [page('A', 0), page('B', 140)], swatches: [], textStyles: [], assets: {},
    layers: [{ id: 'L', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal',
      children: [group('g', 'A', [rect('r1', 'A'), inner]), rect('b1', 'B')] }],
  };
  const store = new SceneStore(doc);
  return { store, history: new History(store), doc };
}

describe('masters', () => {
  it('marks and clears via History, with undo', () => {
    const { store, history } = setup();
    markMaster(history, store, 'g');
    expect((store.get('g') as GroupObj).master).toBe(true);
    history.undo();
    expect((store.get('g') as GroupObj).master).toBe(false);
  });

  it('rejects non-groups and nested groups', () => {
    const { store, history } = setup();
    expect(() => markMaster(history, store, 'b1')).toThrow();
    expect(() => markMaster(history, store, 'inner')).toThrow();
  });

  it('resolves masters on other pages with a page-relative offset, including new pages', () => {
    const { store, history, doc } = setup();
    markMaster(history, store, 'g');
    expect(resolveMasters(doc, doc.pages[0]!)).toEqual([]);
    const onB = resolveMasters(doc, doc.pages[1]!);
    expect(onB).toHaveLength(1);
    expect(onB[0]!.group.id).toBe('g');
    expect(onB[0]!.transform).toEqual([1, 0, 0, 1, 140, 0]);
    const id = addPage(history, store);
    const onNew = resolveMasters(doc, doc.pages.find((p) => p.id === id)!);
    expect(onNew[0]!.transform[4]).toBe(doc.pages.find((p) => p.id === id)!.x);
  });

  it('keeps the group on its original page only after clearing', () => {
    const { store, history, doc } = setup();
    markMaster(history, store, 'g');
    clearMaster(history, store, 'g');
    expect(resolveMasters(doc, doc.pages[1]!)).toEqual([]);
    expect((store.get('g') as GroupObj).pageId).toBe('A');
  });

  it('exports masters once on their own page and shifted on other pages', () => {
    const { store, history, doc } = setup();
    markMaster(history, store, 'g');
    const a = exportSvg(doc, { page: doc.pages[0]! });
    expect(a.match(/<path/g)).toHaveLength(2);
    expect(a).not.toContain('translate(');
    const b = exportSvg(doc, { page: doc.pages[1]! });
    expect(b).toContain('translate(140 0)');
    expect(b.match(/<path/g)).toHaveLength(3);
  });
});
