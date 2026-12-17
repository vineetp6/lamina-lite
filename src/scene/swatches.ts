import type { Patch } from '../history/commands';
import type { History } from '../history/history';
import { newId } from './ids';
import type { SceneStore } from './store';
import type { Document, Id, Node, Paint, StrokeStyle, Style, Swatch } from './types';

// Document Swatches (Req 17). React-free. Every mutation is one History Command.
// The renderer resolves swatch paints on each draw, so edits show on the next redraw.

const MAX_DEPTH = 8;

export function findSwatch(doc: Document, id: Id): Swatch | undefined {
  return doc.swatches.find((s) => s.id === id);
}

/**
 * Resolves a paint to a concrete (solid or linear) paint by following swatch links.
 * Returns null for null paints, missing swatches and reference cycles.
 */
export function resolvePaint(doc: Document, paint: Paint | null): Exclude<Paint, { kind: 'swatch' }> | null {
  let cur: Paint | null = paint;
  for (let depth = 0; cur && depth <= MAX_DEPTH; depth++) {
    if (cur.kind !== 'swatch') return cur;
    cur = findSwatch(doc, cur.swatchId)?.paint ?? null;
  }
  return null;
}

/** Concrete paint a swatch stores. Swatches never keep links to other swatches. */
function concrete(doc: Document, paint: Paint): Exclude<Paint, { kind: 'swatch' }> | null {
  return resolvePaint(doc, paint);
}

/** Creates a swatch as one Command. Returns its id, or null if the paint cannot be resolved. */
export function createSwatch(history: History, store: SceneStore, name: string, paint: Paint): Id | null {
  const resolved = concrete(store.document, paint);
  if (!resolved) return null;
  const swatch: Swatch = { id: newId('sw'), name, paint: structuredClone(resolved) };
  history.run('Create swatch', [{ op: 'doc', field: 'swatches', value: [...store.document.swatches, swatch] }]);
  return swatch.id;
}

/** Renames and/or changes the paint of a swatch as one Command. Returns false if nothing changed. */
export function editSwatch(
  history: History, store: SceneStore, id: Id, changes: { name?: string; paint?: Paint },
): boolean {
  const doc = store.document;
  const cur = findSwatch(doc, id);
  if (!cur) return false;
  const next: Swatch = { ...structuredClone(cur) };
  if (changes.name !== undefined) next.name = changes.name;
  if (changes.paint !== undefined) {
    const resolved = concrete(doc, changes.paint);
    if (!resolved || (changes.paint.kind === 'swatch' && changes.paint.swatchId === id)) return false;
    next.paint = structuredClone(resolved);
  }
  if (JSON.stringify(next) === JSON.stringify(cur)) return false;
  history.run('Edit swatch', [{ op: 'doc', field: 'swatches', value: doc.swatches.map((s) => (s.id === id ? next : s)) }]);
  return true;
}

/** Applies a swatch to the fill or stroke of the given nodes as one Command. Returns false if nothing changed. */
export function applySwatch(
  history: History, store: SceneStore, ids: readonly Id[], swatchId: Id, target: 'fill' | 'stroke',
): boolean {
  if (!findSwatch(store.document, swatchId)) return false;
  const link: Paint = { kind: 'swatch', swatchId };
  const patches: Patch[] = [];
  for (const id of ids) {
    const style = (store.get(id) as { style?: Style } | undefined)?.style;
    if (!style) continue;
    const next: Style = structuredClone(style);
    if (target === 'fill') next.fill = link;
    else next.stroke = { ...(next.stroke ?? DEFAULT_STROKE), paint: link };
    patches.push({ op: 'update', id, set: { style: next } });
  }
  if (!patches.length) return false;
  history.run(target === 'fill' ? 'Apply swatch to fill' : 'Apply swatch to stroke', patches);
  return true;
}

const DEFAULT_STROKE: StrokeStyle = {
  paint: { kind: 'solid', color: '#000000' }, width: 1, align: 'center', dash: [], cap: 'butt', join: 'miter',
};

function walk(nodes: readonly Node[], visit: (n: Node) => void): void {
  for (const n of nodes) {
    visit(n);
    if ('children' in n) walk(n.children, visit);
  }
}

/** Replaces links to `swatchId` in a style with `value`. Returns null if the style has no such link. */
function unlinkStyle(style: Style, swatchId: Id, value: Paint): Style | null {
  const isLink = (p: Paint | null) => p?.kind === 'swatch' && p.swatchId === swatchId;
  const fill = isLink(style.fill);
  const stroke = isLink(style.stroke?.paint ?? null);
  if (!fill && !stroke) return null;
  const next: Style = structuredClone(style);
  if (fill) next.fill = structuredClone(value);
  if (stroke) next.stroke!.paint = structuredClone(value);
  return next;
}

/**
 * Deletes a swatch as one Command. Every fill/stroke (and other swatch) that referenced it
 * receives the swatch's last value as an unlinked paint. If a referencing node sits in a
 * locked Layer the edit is rejected (LockedError) and nothing changes.
 */
export function deleteSwatch(history: History, store: SceneStore, id: Id): boolean {
  const doc = store.document;
  const sw = findSwatch(doc, id);
  if (!sw) return false;
  const last = concrete(doc, sw.paint) ?? { kind: 'solid' as const, color: '#000000' };
  const patches: Patch[] = [];
  walk(doc.layers, (n) => {
    const style = (n as { style?: Style }).style;
    if (!style) return;
    const next = unlinkStyle(style, id, last);
    if (next) patches.push({ op: 'update', id: n.id, set: { style: next } });
  });
  const remaining = doc.swatches
    .filter((s) => s.id !== id)
    .map((s) => (s.paint.kind === 'swatch' && s.paint.swatchId === id ? { ...s, paint: structuredClone(last) } : s));
  patches.push({ op: 'doc', field: 'swatches', value: remaining });
  history.run('Delete swatch', patches);
  return true;
}
