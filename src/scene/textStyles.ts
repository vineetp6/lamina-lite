import type { Patch } from '../history/commands';
import type { History } from '../history/history';
import { newId } from './ids';
import type { SceneStore } from './store';
import { resolveFrameStyle } from './text';
import type { Document, Id, Node, TextFrame, TextStyle } from './types';

// Document Text Styles (Req 25.3, 25.4). React-free. Every mutation is one History Command.
// Frames link by `styleId`; the renderer resolves the style on each draw, so edits propagate live.

/** Default Text Styles. `lineHeight` is a multiplier of `size`. */
export function defaultTextStyles(): TextStyle[] {
  const mk = (name: string, weight: number, size: number, lineHeight: number): TextStyle => ({
    id: newId('ts'), name, family: 'sans-serif', weight, size, lineHeight, letterSpacing: 0, align: 'left',
  });
  return [mk('Heading', 700, 32, 1.2), mk('Subheading', 600, 20, 1.3), mk('Body', 400, 14, 1.5), mk('Caption', 400, 11, 1.3)];
}

export function findTextStyle(doc: Document, id: Id): TextStyle | undefined {
  return doc.textStyles.find((s) => s.id === id);
}

/** Creates a Text Style as one Command. Returns its id. */
export function createTextStyle(
  history: History, store: SceneStore, name: string, props: Partial<Omit<TextStyle, 'id' | 'name'>> = {},
): Id {
  const base = defaultTextStyles()[2]!;
  const style: TextStyle = { ...base, ...props, id: newId('ts'), name };
  history.run('Create text style', [{ op: 'doc', field: 'textStyles', value: [...store.document.textStyles, style] }]);
  return style.id;
}

/** Edits a Text Style as one Command. Returns false if it is missing or nothing changed. */
export function editTextStyle(
  history: History, store: SceneStore, id: Id, changes: Partial<Omit<TextStyle, 'id'>>,
): boolean {
  const doc = store.document;
  const cur = findTextStyle(doc, id);
  if (!cur) return false;
  const next: TextStyle = { ...cur, ...changes, id };
  if (JSON.stringify(next) === JSON.stringify(cur)) return false;
  history.run('Edit text style', [{ op: 'doc', field: 'textStyles', value: doc.textStyles.map((s) => (s.id === id ? next : s)) }]);
  return true;
}

/** Links text frames to a style (or unlinks with null) as one Command. Overrides are kept. */
export function applyTextStyle(history: History, store: SceneStore, frameIds: readonly Id[], styleId: Id | null): boolean {
  if (styleId !== null && !findTextStyle(store.document, styleId)) return false;
  const patches: Patch[] = [];
  for (const id of frameIds) {
    const n = store.get(id);
    if (n && 'type' in n && n.type === 'text' && n.styleId !== styleId) patches.push({ op: 'update', id, set: { styleId } });
  }
  if (!patches.length) return false;
  history.run('Apply text style', patches);
  return true;
}

function walk(nodes: readonly Node[], visit: (n: Node) => void): void {
  for (const n of nodes) {
    visit(n);
    if ('children' in n) walk(n.children, visit);
  }
}

/**
 * Deletes a Text Style as one Command. Linked frames are unlinked and keep their resolved look
 * as overrides. A frame in a locked Layer rejects the edit (LockedError) and nothing changes.
 */
export function deleteTextStyle(history: History, store: SceneStore, id: Id): boolean {
  const doc = store.document;
  if (!findTextStyle(doc, id)) return false;
  const patches: Patch[] = [];
  walk(doc.layers, (n) => {
    if (!('type' in n) || n.type !== 'text' || (n as TextFrame).styleId !== id) return;
    patches.push({ op: 'update', id: n.id, set: { styleId: null, overrides: resolveFrameStyle(n as TextFrame, doc) } });
  });
  patches.push({ op: 'doc', field: 'textStyles', value: doc.textStyles.filter((s) => s.id !== id) });
  history.run('Delete text style', patches);
  return true;
}
