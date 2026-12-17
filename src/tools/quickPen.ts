import { History } from '../history/history';
import type { Patch } from '../history/commands';
import { newId } from '../scene/ids';
import { translation } from '../scene/matrix';
import type { SceneStore } from '../scene/store';
import type { Anchor, BezierSeg, Id, PathObj, Style, Vec2 } from '../scene/types';
import {
  deleteAnchor, insertAnchor, nearestOnSegment, previewSegments, sculptSegment, solveHandles, toggleNodeType,
} from '../solver/quickPenSolver';

// DOM-free Quick Pen state machine: idle | drawing | editing (Req 7-12).
// Input is given in Workspace coordinates. Screen-pixel thresholds are divided by `zoom`.
// Edited Paths are assumed to have an identity-scale transform whose anchors are in Workspace space.

export type PenMode = 'idle' | 'drawing' | 'editing';

export const HIT_RADIUS_PX = 6; // Req 9.1
export const DRAG_THRESHOLD_PX = 3;

export interface PenModifiers { alt?: boolean; ctrl?: boolean; meta?: boolean; shift?: boolean }

export interface SegmentHit { segIndex: number; t: number; point: Vec2 }

export interface QuickPenState {
  mode: PenMode;
  /** Path being drawn or edited (null while drawing a brand-new path that is not committed yet). */
  pathId: Id | null;
  anchors: Anchor[];
  closed: boolean;
  /** Dashed rubber-band segments to render while drawing (Req 8.2, 8.3). Empty otherwise. */
  previewSegments: BezierSeg[];
  /** Segment under the cursor, to highlight (Req 9.1). */
  highlight: SegmentHit | null;
  selectedAnchor: number | null;
  /** True while Ctrl/Cmd is held (Req 12.1). */
  showHandles: boolean;
  cursor: Vec2 | null;
}

export interface QuickPenOptions {
  layerId: Id;
  pageId: Id;
  style?: Style;
  /** Returns the current viewport zoom (default 1). */
  getZoom?: () => number;
}

const DEFAULT_STYLE: Style = {
  fill: null,
  stroke: { paint: { kind: 'solid', color: '#000000' }, width: 1, align: 'center', dash: [], cap: 'butt', join: 'miter' },
};

const makeAnchor = (p: Vec2): Anchor => ({
  p: { x: p.x, y: p.y }, in: { x: p.x, y: p.y }, out: { x: p.x, y: p.y }, type: 'smooth', independent: false,
});

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

function reverseAnchors(anchors: Anchor[]): Anchor[] {
  return anchors.slice().reverse().map((a) => ({ ...a, in: a.out, out: a.in }));
}

type Press =
  | { kind: 'segment'; down: Vec2; seg: SegmentHit; original: Anchor[] }
  | { kind: 'other'; down: Vec2 };

export class QuickPenTool {
  private s: QuickPenState = {
    mode: 'idle', pathId: null, anchors: [], closed: false, previewSegments: [], highlight: null,
    selectedAnchor: null, showHandles: false, cursor: null,
  };
  private press: Press | null = null;
  private sculpting = false;
  /** Set right after a click closed a path, so a following double-click can turn the join into a corner. */
  private lastClose: { pathId: Id; open: Anchor[] } | null = null;

  constructor(
    private readonly store: SceneStore,
    private readonly history: History,
    private readonly opts: QuickPenOptions,
  ) {}

  get state(): Readonly<QuickPenState> { return this.s; }
  private get zoom(): number { return this.opts.getZoom?.() ?? 1; }
  private get hitRadius(): number { return HIT_RADIUS_PX / this.zoom; }

  /** Makes an existing Path the edit target (e.g. on selection). Pass null to clear. */
  setTarget(pathId: Id | null): void {
    if (this.s.mode === 'drawing') this.endDrawing();
    if (pathId === null) return this.reset();
    const node = this.store.get(pathId);
    if (!node || !('type' in node) || node.type !== 'path') return this.reset();
    this.s = { ...this.s, mode: 'editing', pathId, anchors: structuredClone(node.anchors), closed: node.closed, previewSegments: [], highlight: null, selectedAnchor: null };
  }

  setModifiers(mods: PenModifiers): void {
    this.s.showHandles = !!(mods.ctrl || mods.meta);
  }

  // ---- pointer input ----

  /** Press, then release without moving. */
  click(pt: Vec2, mods: PenModifiers = {}): void {
    this.pointerDown(pt, mods);
    this.pointerUp(pt, mods);
  }

  pointerDown(pt: Vec2, mods: PenModifiers = {}): void {
    this.setModifiers(mods);
    this.press = { kind: 'other', down: pt };
    if (this.s.mode === 'editing' && this.hitAnchor(pt) === null) {
      const seg = this.hitSegment(pt);
      if (seg) this.press = { kind: 'segment', down: pt, seg, original: structuredClone(this.s.anchors) };
    }
  }

  pointerMove(pt: Vec2, mods: PenModifiers = {}): void {
    this.setModifiers(mods);
    this.s.cursor = pt;
    const press = this.press;
    if (press?.kind === 'segment') {
      if (!this.sculpting && dist(pt, press.down) * this.zoom >= DRAG_THRESHOLD_PX) {
        this.history.begin('Sculpt segment');
        this.sculpting = true;
      }
      if (this.sculpting) {
        const next = sculptSegment(press.original, this.s.closed, press.seg.segIndex, press.seg.t, pt);
        this.history.apply(this.updatePatches(next, this.s.closed));
        this.s.anchors = structuredClone(next);
        this.s.highlight = press.seg;
      }
      return;
    }
    if (this.s.mode === 'drawing') {
      this.s.previewSegments = previewSegments(this.s.anchors, false, pt);
      this.s.highlight = null;
    } else if (this.s.mode === 'editing') {
      this.s.highlight = this.hitAnchor(pt) === null ? this.hitSegment(pt) : null;
    }
  }

  pointerUp(pt: Vec2, mods: PenModifiers = {}): void {
    this.setModifiers(mods);
    const press = this.press;
    this.press = null;
    if (!press) return;
    if (this.sculpting) {
      this.sculpting = false;
      this.history.commit(); // one Command per drag (Req 9.5)
      this.syncFromStore();
      return;
    }
    if (press.kind === 'segment') {
      this.insertAt(press.seg); // Req 10.1
      return;
    }
    this.handleClick(press.down, mods);
  }

  doubleClick(pt: Vec2, mods: PenModifiers = {}): void {
    this.setModifiers(mods);
    const i = this.hitAnchor(pt);
    if (i === null) return;
    const lc = this.lastClose;
    if (lc && i === 0 && this.s.pathId === lc.pathId) {
      // Close as a corner join, still as the single Command of this session (Req 11.2).
      this.lastClose = null;
      this.history.undo();
      const anchors = toggleNodeType(lc.open, true, 0);
      this.commitNew(lc.pathId, anchors, true);
      return;
    }
    this.toggle(i); // Req 7.1
  }

  // ---- keyboard ----

  keyDown(key: string): void {
    if (key === 'Control' || key === 'Meta') { this.s.showHandles = true; return; }
    if (this.s.mode === 'drawing') {
      if (key === 'Enter' || key === 'Escape') this.endDrawing(); // Req 11.4
      return;
    }
    if (this.s.mode === 'editing') {
      if ((key === 'Delete' || key === 'Backspace') && this.s.selectedAnchor !== null) this.deleteSelected();
      else if (key === 'Escape') this.reset();
    }
  }

  keyUp(key: string): void {
    if (key === 'Control' || key === 'Meta') this.s.showHandles = false;
  }

  // ---- internals ----

  private handleClick(pt: Vec2, mods: PenModifiers): void {
    const hit = this.hitAnchor(pt);
    const mode = this.s.mode;

    if (hit !== null && this.lastClose && !(hit === 0 && this.s.pathId === this.lastClose.pathId)) this.lastClose = null;

    if (mode === 'drawing') {
      if (hit !== null && mods.alt) return this.toggleLocal(hit); // Req 7.2
      if (hit === 0 && this.s.anchors.length >= 2) return this.closeSmooth(); // Req 11.1
      if (hit !== null) return; // clicking another existing anchor never duplicates it
      this.lastClose = null;
      this.append(pt); // Req 8.1
      return;
    }

    if (hit !== null) {
      if (mods.alt) return this.toggle(hit);
      const n = this.s.anchors.length;
      if (!this.s.closed && n >= 2 && (hit === 0 || hit === n - 1) && !this.lastClose) return this.resume(hit); // Req 11.3
      this.s.selectedAnchor = hit;
      return;
    }

    // Empty space (segment clicks are handled on release): start a new path.
    this.lastClose = null;
    this.reset();
    this.startDrawing(pt);
  }

  private startDrawing(pt: Vec2): void {
    this.s = {
      ...this.s, mode: 'drawing', pathId: null, anchors: [makeAnchor(pt)], closed: false,
      previewSegments: [], highlight: null, selectedAnchor: 0,
    };
  }

  private append(pt: Vec2): void {
    const anchors = solveHandles([...this.s.anchors, makeAnchor(pt)], false);
    this.s.anchors = anchors;
    this.s.selectedAnchor = anchors.length - 1;
    // The committed segment equals the previewed one (Req 8.4); next preview starts from the new tail.
    this.s.previewSegments = previewSegments(anchors, false, pt);
  }

  private resume(hit: number): void {
    const anchors = hit === 0 ? reverseAnchors(this.s.anchors) : this.s.anchors;
    this.s = {
      ...this.s, mode: 'drawing', anchors: structuredClone(anchors), closed: false, previewSegments: [],
      highlight: null, selectedAnchor: anchors.length - 1,
    };
  }

  private toggleLocal(i: number): void {
    this.s.anchors = toggleNodeType(this.s.anchors, false, i);
    this.s.selectedAnchor = i;
  }

  private closeSmooth(): void {
    const anchors = solveHandles(this.s.anchors, true);
    const open = this.s.anchors;
    const pathId = this.s.pathId ?? newId('path');
    this.commitNew(pathId, anchors, true);
    this.lastClose = { pathId, open };
  }

  /** Ends the drawing session: records one Command for the Path (Req 11.4, 11.5). */
  private endDrawing(): void {
    const { anchors, pathId } = this.s;
    this.lastClose = null;
    if (anchors.length < 2) return this.reset();
    this.commitNew(pathId ?? newId('path'), anchors, false);
  }

  /** Adds (or updates, when resuming) the Path with one Command and moves to editing. */
  private commitNew(pathId: Id, anchors: Anchor[], closed: boolean): void {
    const exists = this.store.has(pathId);
    if (exists) {
      this.history.run('Edit path', this.updatePatches(anchors, closed, pathId));
    } else {
      const node: PathObj = {
        id: pathId, pageId: this.opts.pageId, transform: translation(0, 0), opacity: 1, blend: 'normal',
        type: 'path', anchors: structuredClone(anchors), closed, style: structuredClone(this.opts.style ?? DEFAULT_STYLE),
      };
      const index = this.store.childrenOf(this.opts.layerId).length;
      this.history.run('Draw path', [{ op: 'add', node, parentId: this.opts.layerId, index }]);
    }
    this.s = {
      ...this.s, mode: 'editing', pathId, anchors: structuredClone(anchors), closed, previewSegments: [],
      highlight: null, selectedAnchor: closed ? 0 : anchors.length - 1,
    };
  }

  private insertAt(seg: SegmentHit): void {
    const t = Math.min(0.999, Math.max(0.001, seg.t));
    const next = insertAnchor(this.s.anchors, this.s.closed, seg.segIndex, t);
    if (next === this.s.anchors) return;
    this.history.run('Insert anchor', this.updatePatches(next, this.s.closed));
    this.syncFromStore();
    this.s.selectedAnchor = seg.segIndex + 1;
  }

  private toggle(i: number): void {
    if (this.s.mode === 'drawing') return this.toggleLocal(i);
    if (this.s.mode !== 'editing') return;
    const next = toggleNodeType(this.s.anchors, this.s.closed, i);
    this.history.run('Toggle node type', this.updatePatches(next, this.s.closed));
    this.syncFromStore();
    this.s.selectedAnchor = i;
  }

  private deleteSelected(): void {
    const { pathId, selectedAnchor } = this.s;
    if (pathId === null || selectedAnchor === null) return;
    const next = deleteAnchor(this.s.anchors, this.s.closed, selectedAnchor);
    if (next === null) {
      // Fewer than two anchors would remain: delete the Path with one Command (Req 10.5).
      this.history.run('Delete path', [{ op: 'remove', id: pathId }]);
      return this.reset();
    }
    this.history.run('Delete anchor', this.updatePatches(next, this.s.closed));
    this.syncFromStore();
    this.s.selectedAnchor = null;
  }

  private updatePatches(anchors: Anchor[], closed: boolean, id: Id | null = this.s.pathId): Patch[] {
    return [{ op: 'update', id: id!, set: { anchors: structuredClone(anchors), closed } }];
  }

  private syncFromStore(): void {
    const node = this.s.pathId ? this.store.get(this.s.pathId) : undefined;
    if (node && 'type' in node && node.type === 'path') {
      this.s.anchors = structuredClone(node.anchors);
      this.s.closed = node.closed;
    }
  }

  private reset(): void {
    this.lastClose = null;
    this.s = {
      ...this.s, mode: 'idle', pathId: null, anchors: [], closed: false, previewSegments: [], highlight: null, selectedAnchor: null,
    };
  }

  private hitAnchor(pt: Vec2): number | null {
    let best: number | null = null;
    let bestD = this.hitRadius;
    this.s.anchors.forEach((a, i) => {
      const d = dist(a.p, pt);
      if (d <= bestD) { best = i; bestD = d; }
    });
    return best;
  }

  private hitSegment(pt: Vec2): SegmentHit | null {
    const a = this.s.anchors;
    const n = a.length;
    const count = this.s.closed ? n : n - 1;
    let best: (SegmentHit & { d: number }) | null = null;
    for (let i = 0; i < count; i++) {
      const p = a[i]!, q = a[(i + 1) % n]!;
      const seg: BezierSeg = { p0: p.p, c1: p.out, c2: q.in, p3: q.p };
      const r = nearestOnSegment(seg, pt);
      if (r.dist <= this.hitRadius && (!best || r.dist < best.d)) {
        best = { segIndex: i, t: r.t, point: { x: 0, y: 0 }, d: r.dist };
        const u = 1 - r.t;
        best.point = {
          x: u ** 3 * seg.p0.x + 3 * u * u * r.t * seg.c1.x + 3 * u * r.t * r.t * seg.c2.x + r.t ** 3 * seg.p3.x,
          y: u ** 3 * seg.p0.y + 3 * u * u * r.t * seg.c1.y + 3 * u * r.t * r.t * seg.c2.y + r.t ** 3 * seg.p3.y,
        };
      }
    }
    return best ? { segIndex: best.segIndex, t: best.t, point: best.point } : null;
  }
}
