/** React-free scene queries used by the app shell: bounds, hit testing, and move patches. */
import type { Patch } from '../history/commands';
import { applyToPoint, identity, multiply } from '../scene/matrix';
import { isLocked } from '../scene/lock';
import type { SceneStore } from '../scene/store';
import type { Document, Id, Matrix, Node, Page, Rect, Vec2 } from '../scene/types';
import { layoutText, resolveFrameStyle, type MeasureText } from '../scene/text';

const isLayerNode = (n: Node): boolean => !('type' in n);

/** Approximate text width when no canvas is available (matches the renderer fallback). */
const fallbackMeasure: MeasureText = (text, font) => {
  const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
  return text.length * size * 0.6;
};

function localBox(n: Node, doc: Document, measure: MeasureText): Rect | null {
  if (!('type' in n)) return null;
  switch (n.type) {
    case 'rect': case 'ellipse': case 'line': case 'polygon':
      return { x: Math.min(0, n.w), y: Math.min(0, n.h), w: Math.abs(n.w), h: Math.abs(n.h) };
    case 'path': {
      if (n.anchors.length === 0) return null;
      // Control-point hull: always contains the curve.
      const pts = n.anchors.flatMap((a) => [a.p, a.in, a.out]);
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const x = Math.min(...xs), y = Math.min(...ys);
      return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
    }
    case 'image': {
      const ref = doc.assets[n.assetId];
      const w = n.crop?.w ?? ref?.width ?? 100, h = n.crop?.h ?? ref?.height ?? 100;
      return { x: 0, y: 0, w, h };
    }
    case 'text': {
      if (n.kind === 'area') return { x: 0, y: 0, w: n.w ?? 200, h: n.h ?? 100 };
      const layout = layoutText(n, measure, resolveFrameStyle(n, doc));
      return { x: 0, y: 0, w: Math.max(10, layout.width), h: Math.max(layout.height, layout.style.size) };
    }
    case 'group':
      return null;
  }
}

function transformRect(m: Matrix, r: Rect): Rect {
  const c = [
    applyToPoint(m, { x: r.x, y: r.y }), applyToPoint(m, { x: r.x + r.w, y: r.y }),
    applyToPoint(m, { x: r.x, y: r.y + r.h }), applyToPoint(m, { x: r.x + r.w, y: r.y + r.h }),
  ];
  const xs = c.map((p) => p.x), ys = c.map((p) => p.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function unionRects(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  const x = Math.min(...rects.map((r) => r.x)), y = Math.min(...rects.map((r) => r.y));
  const r = Math.max(...rects.map((q) => q.x + q.w)), b = Math.max(...rects.map((q) => q.y + q.h));
  return { x, y, w: r - x, h: b - y };
}

/** Workspace-space bounds of a node, composing ancestor group transforms. */
export function nodeBounds(store: SceneStore, id: Id, measure: MeasureText = fallbackMeasure): Rect | null {
  const node = store.get(id);
  if (!node) return null;
  let parentM = identity();
  for (let p = store.parentOf(id); p !== null; p = store.parentOf(p)) {
    const pn = store.get(p)!;
    if ('type' in pn) parentM = multiply(pn.transform, parentM);
  }
  return boundsWith(node, parentM, store.document, measure);
}

function boundsWith(node: Node, parentM: Matrix, doc: Document, measure: MeasureText): Rect | null {
  if (isLayerNode(node)) return unionRects((node as { children: Node[] }).children.map((c) => boundsWith(c, parentM, doc, measure)).filter((r): r is Rect => r !== null));
  const n = node as Exclude<Node, { name: string; locked: boolean }>;
  const m = multiply(parentM, n.transform);
  if (n.type === 'group') return unionRects(n.children.map((c) => boundsWith(c, m, doc, measure)).filter((r): r is Rect => r !== null));
  const box = localBox(n, doc, measure);
  return box ? transformRect(m, box) : null;
}

const inside = (r: Rect, p: Vec2, pad: number) => p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad;

/**
 * Topmost selectable top-level object (direct child of a visible, unlocked Layer) under `pt`.
 * Groups are picked as a whole. `pad` is in Workspace units.
 */
export function hitTopmost(store: SceneStore, pt: Vec2, pad = 0, measure: MeasureText = fallbackMeasure): Id | null {
  const layers = store.document.layers;
  for (let li = layers.length - 1; li >= 0; li--) {
    const layer = layers[li]!;
    if (!layer.visible || layer.locked) continue;
    for (let ci = layer.children.length - 1; ci >= 0; ci--) {
      const child = layer.children[ci]!;
      const r = nodeBounds(store, child.id, measure);
      if (r && inside(r, pt, pad)) return child.id;
    }
  }
  return null;
}

/** Top-level objects whose bounds intersect the marquee rectangle. */
export function hitMarquee(store: SceneStore, rect: Rect, measure: MeasureText = fallbackMeasure): Id[] {
  const out: Id[] = [];
  for (const layer of store.document.layers) {
    if (!layer.visible || layer.locked) continue;
    for (const child of layer.children) {
      const r = nodeBounds(store, child.id, measure);
      if (r && r.x < rect.x + rect.w && r.x + r.w > rect.x && r.y < rect.y + rect.h && r.y + r.h > rect.y) out.push(child.id);
    }
  }
  return out;
}

/** The Page containing `pt`, else the nearest Page by center distance. */
export function pageAt(doc: Document, pt: Vec2): Page | null {
  let best: Page | null = null, bestD = Infinity;
  for (const p of doc.pages) {
    if (pt.x >= p.x && pt.x <= p.x + p.w && pt.y >= p.y && pt.y <= p.y + p.h) return p;
    const d = Math.hypot(pt.x - (p.x + p.w / 2), pt.y - (p.y + p.h / 2));
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

/** Snapshot of the fields a move changes, taken at drag start. */
export type MoveSnapshot = Map<Id, Pick<Node & { transform: Matrix }, 'transform'> & { anchors?: unknown }>;

export function snapshotForMove(store: SceneStore, ids: readonly Id[]): MoveSnapshot {
  const snap: MoveSnapshot = new Map();
  for (const id of ids) {
    const n = store.get(id);
    if (!n || !('type' in n) || isLocked(store, id)) continue;
    snap.set(id, structuredClone(n.type === 'path' ? { transform: n.transform, anchors: n.anchors } : { transform: n.transform }));
  }
  return snap;
}

/**
 * Patches that move the snapshot objects by (dx, dy) from their drag-start state.
 * Paths are moved by translating anchors so the Quick Pen tool keeps identity transforms.
 */
export function movePatches(snap: MoveSnapshot, dx: number, dy: number): Patch[] {
  const out: Patch[] = [];
  for (const [id, s] of snap) {
    if (s.anchors) {
      const anchors = (s.anchors as { p: Vec2; in: Vec2; out: Vec2 }[]).map((a) => ({
        ...a,
        p: { x: a.p.x + dx, y: a.p.y + dy },
        in: { x: a.in.x + dx, y: a.in.y + dy },
        out: { x: a.out.x + dx, y: a.out.y + dy },
      }));
      out.push({ op: 'update', id, set: { anchors } });
    } else {
      const [a, b, c, d, e, f] = s.transform;
      out.push({ op: 'update', id, set: { transform: [a, b, c, d, e + dx, f + dy] } });
    }
  }
  return out;
}

/** Patches that delete the given (unlocked) top-level objects. */
export function deletePatches(store: SceneStore, ids: readonly Id[]): Patch[] {
  return ids.filter((id) => store.has(id) && !isLocked(store, id)).map((id) => ({ op: 'remove', id }) as Patch);
}
