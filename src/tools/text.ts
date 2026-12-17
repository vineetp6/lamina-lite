import { History } from '../history/history';
import { newId } from '../scene/ids';
import { translation } from '../scene/matrix';
import type { SceneStore } from '../scene/store';
import type { Id, TextFrame, TextStyle } from '../scene/types';

export interface TextFrameOptions {
  id?: Id;
  pageId: Id;
  text?: string;
  styleId?: Id | null;
  overrides?: Partial<TextStyle>;
}

/** Builds a point text frame placed at (x, y). */
export function createPointText(x: number, y: number, opts: TextFrameOptions): TextFrame {
  return {
    id: opts.id ?? newId('text'), pageId: opts.pageId, transform: translation(x, y), opacity: 1, blend: 'normal',
    type: 'text', kind: 'point', text: opts.text ?? '', styleId: opts.styleId ?? null, overrides: { ...opts.overrides },
  };
}

/** Builds an area text frame of size (w, h) placed at (x, y). Sizes are clamped to >= 0. */
export function createAreaText(x: number, y: number, w: number, h: number, opts: TextFrameOptions): TextFrame {
  return {
    ...createPointText(x, y, opts),
    kind: 'area', w: Math.max(0, Math.abs(w)), h: Math.max(0, Math.abs(h)),
  };
}

export function addTextFrame(history: History, node: TextFrame, parentId: Id, index?: number, store?: SceneStore): void {
  const at = index ?? store?.childrenOf(parentId).length ?? 0;
  history.run(node.kind === 'area' ? 'Create Area Text' : 'Create Point Text', [{ op: 'add', node, parentId, index: at }]);
}

function getText(store: SceneStore, id: Id): TextFrame {
  const node = store.get(id);
  if (!node || !('type' in node) || node.type !== 'text') throw new Error(`Node ${id} is not a Text Frame`);
  return node;
}

export function setText(history: History, store: SceneStore, id: Id, text: string): void {
  getText(store, id);
  history.run('Edit text', [{ op: 'update', id, set: { text } }]);
}

/** Merges style overrides (family, weight, size, line height, letter spacing, alignment). */
export function setTextOverrides(history: History, store: SceneStore, id: Id, overrides: Partial<TextStyle>): void {
  const node = getText(store, id);
  const rest: Partial<TextStyle> = { ...overrides };
  delete rest.id;
  delete rest.name;
  history.run('Change text style', [{ op: 'update', id, set: { overrides: { ...node.overrides, ...rest } } }]);
}

/** Resizes an area frame. Point frames cannot be resized. */
export function resizeTextFrame(history: History, store: SceneStore, id: Id, w: number, h: number): void {
  const node = getText(store, id);
  if (node.kind !== 'area') throw new Error(`Node ${id} is a Point Text frame`);
  history.run('Resize text frame', [{ op: 'update', id, set: { w: Math.max(0, w), h: Math.max(0, h) } }]);
}
