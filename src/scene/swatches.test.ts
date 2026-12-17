import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { identity } from './matrix';
import { SceneStore } from './store';
import type { Document, PrimitiveObj } from './types';
import { applySwatch, createSwatch, deleteSwatch, editSwatch, resolvePaint } from './swatches';

function setup() {
  const node: PrimitiveObj = {
    id: 'a', pageId: 'p', transform: identity(), opacity: 1, blend: 'normal', type: 'rect', w: 5, h: 5,
    style: { fill: null, stroke: null },
  };
  const doc: Document = {
    version: 1, id: 'd', pages: [], swatches: [], textStyles: [], assets: {},
    layers: [{ id: 'L', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal', children: [node] }],
  };
  const store = new SceneStore(doc);
  return { store, history: new History(store), doc };
}
const style = (s: SceneStore) => (s.get('a') as PrimitiveObj).style;

describe('swatches', () => {
  it('creates, applies as a reference, and propagates edits', () => {
    const { store, history, doc } = setup();
    const id = createSwatch(history, store, 'Red', { kind: 'solid', color: '#ff0000' })!;
    expect(applySwatch(history, store, ['a'], id, 'fill')).toBe(true);
    expect(applySwatch(history, store, ['a'], id, 'stroke')).toBe(true);
    expect(style(store).fill).toEqual({ kind: 'swatch', swatchId: id });
    expect(style(store).stroke!.paint).toEqual({ kind: 'swatch', swatchId: id });
    editSwatch(history, store, id, { paint: { kind: 'solid', color: '#00ff00' } });
    expect(resolvePaint(doc, style(store).fill)).toEqual({ kind: 'solid', color: '#00ff00' });
  });

  it('deletion unlinks references with the last value in one undoable command', () => {
    const { store, history, doc } = setup();
    const id = createSwatch(history, store, 'Blue', { kind: 'solid', color: '#0000ff' })!;
    applySwatch(history, store, ['a'], id, 'fill');
    applySwatch(history, store, ['a'], id, 'stroke');
    const before = history.undoCommands.length;
    expect(deleteSwatch(history, store, id)).toBe(true);
    expect(history.undoCommands.length).toBe(before + 1);
    expect(doc.swatches).toEqual([]);
    expect(style(store).fill).toEqual({ kind: 'solid', color: '#0000ff' });
    expect(style(store).stroke!.paint).toEqual({ kind: 'solid', color: '#0000ff' });
    history.undo();
    expect(doc.swatches).toHaveLength(1);
    expect(style(store).fill).toEqual({ kind: 'swatch', swatchId: id });
  });

  it('handles missing swatches, unstyled targets and self references', () => {
    const { store, history, doc } = setup();
    expect(applySwatch(history, store, ['a'], 'nope', 'fill')).toBe(false);
    expect(deleteSwatch(history, store, 'nope')).toBe(false);
    expect(resolvePaint(doc, { kind: 'swatch', swatchId: 'nope' })).toBeNull();
    const id = createSwatch(history, store, 'X', { kind: 'solid', color: '#111111' })!;
    expect(editSwatch(history, store, id, { paint: { kind: 'swatch', swatchId: id } })).toBe(false);
    expect(applySwatch(history, store, ['L'], id, 'fill')).toBe(false);
  });
});
