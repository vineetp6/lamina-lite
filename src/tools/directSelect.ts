import type { History } from '../history/history';
import { applyToPoint, invert } from '../scene/matrix';
import type { SceneStore } from '../scene/store';
import type { Anchor, Id, Node, PathObj, Vec2 } from '../scene/types';
import { nearestOnSegment } from '../solver/bezier';
import { moveHandle } from '../solver/sculpt';

// DOM-free Direct Select tool. All points are Workspace coordinates; paths are edited in their
// local space, so points are mapped through the inverse of the path's transform.

export interface Modifiers { shift?: boolean; alt?: boolean; ctrl?: boolean; meta?: boolean }

export type DirectSelectHit =
  | { kind: 'handle'; index: number; which: 'in' | 'out' }
  | { kind: 'anchor'; index: number };

/** Screen-pixel pick radius for anchors and handles. */
export const PICK_RADIUS = 6;

type Drag =
  | { kind: 'handle'; index: number; which: 'in' | 'out'; original: Anchor[]; grab: Vec2; start: Vec2; mirror: boolean }
  | { kind: 'anchor'; index: number; original: Anchor[]; start: Vec2 };

const noModifier = (m: Modifiers): boolean => !m.shift && !m.alt && !m.ctrl && !m.meta;
const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

export class DirectSelectTool {
  private selectedId: Id | null = null;
  private drag: Drag | null = null;

  constructor(private readonly store: SceneStore, private readonly history: History) {}

  get selectedPathId(): Id | null { return this.selectedId; }
  get dragging(): boolean { return this.drag !== null; }

  /** The selected path, or null when nothing is selected or it no longer exists. */
  get selectedPath(): PathObj | null {
    if (this.selectedId === null) return null;
    const n = this.store.get(this.selectedId);
    return n && 'type' in n && n.type === 'path' ? n : null;
  }

  /** Selects a path (no-op for missing, non-path or locked nodes). Returns whether it was selected. */
  select(id: Id | null): boolean {
    if (this.drag) return false;
    if (id === null) { this.selectedId = null; return true; }
    const n = this.store.get(id);
    if (!n || !('type' in n) || n.type !== 'path' || this.isLocked(id)) return false;
    this.selectedId = id;
    return true;
  }

  /** Finds the anchor or handle under `pt` on the selected path. Handles win over anchors. */
  hitTest(pt: Vec2, zoom = 1): DirectSelectHit | null {
    const path = this.selectedPath;
    if (!path) return null;
    const local = this.toLocal(path, pt);
    if (!local) return null;
    const tol = this.localTolerance(path, zoom);
    let best: { hit: DirectSelectHit; d: number } | null = null;
    path.anchors.forEach((a, index) => {
      for (const which of ['in', 'out'] as const) {
        const h = a[which];
        if (h.x === a.p.x && h.y === a.p.y) continue; // zero-length handle is not shown
        const d = dist(h, local);
        if (d <= tol && (!best || d < best.d)) best = { hit: { kind: 'handle', index, which }, d };
      }
    });
    if (best) return (best as { hit: DirectSelectHit }).hit;
    let bestAnchor: { index: number; d: number } | null = null;
    path.anchors.forEach((a, index) => {
      const d = dist(a.p, local);
      if (d <= tol && (!bestAnchor || d < bestAnchor.d)) bestAnchor = { index, d };
    });
    return bestAnchor ? { kind: 'anchor', index: (bestAnchor as { index: number }).index } : null;
  }

  /**
   * Pointer down. Starts a handle or anchor drag on the selected path, otherwise selects the
   * path under the pointer, otherwise clears the selection.
   */
  pointerDown(pt: Vec2, mods: Modifiers = {}, zoom = 1): void {
    if (this.drag) return;
    const path = this.selectedPath;
    const hit = this.hitTest(pt, zoom);
    if (path && hit && !this.isLocked(path.id)) {
      const local = this.toLocal(path, pt)!;
      this.history.begin(hit.kind === 'handle' ? 'Move handle' : 'Move anchor');
      const original = path.anchors.map((a) => structuredClone(a));
      if (hit.kind === 'handle') {
        const h = original[hit.index]![hit.which];
        this.drag = {
          kind: 'handle', index: hit.index, which: hit.which, original,
          grab: { x: h.x - local.x, y: h.y - local.y }, start: local, mirror: noModifier(mods),
        };
      } else {
        this.drag = { kind: 'anchor', index: hit.index, original, start: local };
      }
      return;
    }
    this.selectedId = this.pickPath(pt, zoom);
  }

  /** Pointer move. Updates the live drag; the mirror choice follows the modifiers at each move. */
  pointerMove(pt: Vec2, mods: Modifiers = {}): void {
    const drag = this.drag;
    const path = this.selectedPath;
    if (!drag || !path) return;
    const local = this.toLocal(path, pt);
    if (!local) return;
    let anchors: Anchor[];
    if (drag.kind === 'handle') {
      const to = { x: local.x + drag.grab.x, y: local.y + drag.grab.y };
      anchors = moveHandle(drag.original, drag.index, drag.which, to, noModifier(mods));
    } else {
      const dx = local.x - drag.start.x;
      const dy = local.y - drag.start.y;
      const a = drag.original[drag.index]!;
      const shifted: Anchor = {
        ...a,
        p: { x: a.p.x + dx, y: a.p.y + dy },
        in: { x: a.in.x + dx, y: a.in.y + dy },
        out: { x: a.out.x + dx, y: a.out.y + dy },
      };
      anchors = drag.original.slice();
      anchors[drag.index] = shifted;
    }
    this.history.apply([{ op: 'update', id: path.id, set: { anchors } }]);
  }

  /** Pointer up. Commits the drag as a single Command (null when nothing moved). */
  pointerUp(pt?: Vec2, mods: Modifiers = {}): void {
    if (!this.drag) return;
    if (pt) this.pointerMove(pt, mods);
    this.drag = null;
    this.history.commit();
  }

  /** Aborts the drag and restores the path. */
  cancel(): void {
    if (!this.drag) return;
    this.drag = null;
    this.history.cancel();
  }

  private pickPath(pt: Vec2, zoom: number): Id | null {
    const found: PathObj[] = [];
    const walk = (nodes: readonly Node[]): void => {
      for (const n of nodes) {
        if (!('type' in n)) {
          if (n.visible && !n.locked) walk(n.children);
        } else if (n.type === 'group') walk(n.children);
        else if (n.type === 'path') found.push(n);
      }
    };
    walk(this.store.document.layers);
    for (let i = found.length - 1; i >= 0; i--) { // topmost first
      const path = found[i]!;
      if (this.pathHit(path, pt, zoom)) return path.id;
    }
    return null;
  }

  private pathHit(path: PathObj, pt: Vec2, zoom: number): boolean {
    const local = this.toLocal(path, pt);
    if (!local) return false;
    const tol = this.localTolerance(path, zoom);
    const a = path.anchors;
    const count = path.closed ? a.length : a.length - 1;
    for (let i = 0; i < count; i++) {
      const p = a[i]!;
      const q = a[(i + 1) % a.length]!;
      if (nearestOnSegment({ p0: p.p, c1: p.out, c2: q.in, p3: q.p }, local).dist <= tol) return true;
    }
    return a.length === 1 && dist(a[0]!.p, local) <= tol;
  }

  private toLocal(path: PathObj, pt: Vec2): Vec2 | null {
    const inv = invert(path.transform);
    return inv ? applyToPoint(inv, pt) : null;
  }

  private localTolerance(path: PathObj, zoom: number): number {
    const [a, b, c, d] = path.transform;
    const scale = Math.sqrt(Math.abs(a * d - b * c)) || 1;
    return PICK_RADIUS / (zoom > 0 ? zoom : 1) / scale;
  }

  private isLocked(id: Id): boolean {
    let cur: Id | null = id;
    while (cur !== null) {
      const n = this.store.get(cur);
      if (n && !('type' in n) && n.locked) return true;
      cur = this.store.parentOf(cur);
    }
    return false;
  }
}
