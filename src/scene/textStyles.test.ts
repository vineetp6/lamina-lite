import { describe, expect, it } from 'vitest';
import { History } from '../history/history';
import { createDocument } from './document';
import { SceneStore } from './store';
import { resolveFrameStyle } from './text';
import { applyTextStyle, createTextStyle, defaultTextStyles, deleteTextStyle, editTextStyle } from './textStyles';
import { createPointText } from '../tools/text';
import type { TextFrame } from './types';

function setup(locked = false) {
  const doc = createDocument();
  doc.layers.push({ id: 'L', name: 'L', visible: true, locked: false, opacity: 1, blend: 'normal', children: [] });
  const store = new SceneStore(doc);
  const history = new History(store);
  history.run('add', [
    { op: 'add', node: createPointText(0, 0, { pageId: 'p1', id: 't1', overrides: { size: 50 } }), parentId: 'L', index: 0 },
    { op: 'add', node: createPointText(0, 0, { pageId: 'p2', id: 't2' }), parentId: 'L', index: 1 },
  ]);
  if (locked) doc.layers[0]!.locked = true;
  return { doc, store, history };
}
const frame = (s: SceneStore, id: string) => s.get(id) as TextFrame;

describe('text styles', () => {
  it('new Documents include Heading, Subheading, Body, Caption with multiplier line heights', () => {
    const styles = createDocument().textStyles;
    expect(styles.map((s) => s.name)).toEqual(['Heading', 'Subheading', 'Body', 'Caption']);
    expect(defaultTextStyles().every((s) => s.lineHeight > 0 && s.lineHeight < 4)).toBe(true);
  });

  it('resolves linked style with overrides on top, and edits propagate to every linked frame', () => {
    const { doc, store, history } = setup();
    const id = createTextStyle(history, store, 'Mine', { size: 20, weight: 700 });
    applyTextStyle(history, store, ['t1', 't2'], id);
    expect(resolveFrameStyle(frame(store, 't1'), doc)).toMatchObject({ size: 50, weight: 700 });
    expect(resolveFrameStyle(frame(store, 't2'), doc)).toMatchObject({ size: 20, weight: 700 });
    editTextStyle(history, store, id, { size: 30, weight: 300 });
    expect(resolveFrameStyle(frame(store, 't1'), doc)).toMatchObject({ size: 50, weight: 300 });
    expect(resolveFrameStyle(frame(store, 't2'), doc)).toMatchObject({ size: 30, weight: 300 });
    history.undo();
    expect(resolveFrameStyle(frame(store, 't2'), doc).size).toBe(20);
  });

  it('delete unlinks frames keeping their resolved look, undoably', () => {
    const { doc, store, history } = setup();
    const id = createTextStyle(history, store, 'Mine', { size: 20, weight: 700 });
    applyTextStyle(history, store, ['t1', 't2'], id);
    const before = resolveFrameStyle(frame(store, 't2'), doc);
    expect(deleteTextStyle(history, store, id)).toBe(true);
    expect(doc.textStyles.some((s) => s.id === id)).toBe(false);
    expect(frame(store, 't2').styleId).toBeNull();
    expect(resolveFrameStyle(frame(store, 't2'), doc)).toEqual(before);
    history.undo();
    expect(frame(store, 't2').styleId).toBe(id);
    expect(doc.textStyles.some((s) => s.id === id)).toBe(true);
  });

  it('rejects applying a missing style and a missing link falls back to defaults', () => {
    const { doc, store, history } = setup();
    expect(applyTextStyle(history, store, ['t2'], 'nope')).toBe(false);
    expect(resolveFrameStyle({ styleId: 'nope', overrides: {} }, doc).size).toBe(16);
  });
});
