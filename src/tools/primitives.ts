import { History } from '../history/history';
import type { Patch } from '../history/commands';
import { newId } from '../scene/ids';
import { translation } from '../scene/matrix';
import type { SceneStore } from '../scene/store';
import type { Anchor, Id, PathObj, PrimitiveObj, Style, Vec2 } from '../scene/types';

// Pure primitive creation logic (no DOM). Primitives live in a local box [0,w] x [0,h];
// `transform` translates that box into the Workspace. Lines run from (0,0) to (w,h), where
// w and h may be negative.

export type PrimitiveKind = PrimitiveObj['type'];

/** Control-point offset ratio for approximating a quarter circle with one cubic Bézier. */
export const KAPPA = 0.5522847498307936;
export const DEFAULT_POLYGON_SIDES = 5;
export const MIN_POLYGON_SIDES = 3;

export function defaultStyle(kind: PrimitiveKind): Style {
  if (kind === 'line') {
    return {
      fill: null,
      stroke: { paint: { kind: 'solid', color: '#000000' }, width: 1, align: 'center', dash: [], cap: 'butt', join: 'miter' },
    };
  }
  return { fill: { kind: 'solid', color: '#d9d9d9' }, stroke: null };
}

/** Clamps a requested corner radius to [0, half the shorter side] (Req 14.3). Non-finite input gives 0. */
export function clampCornerRadius(radius: number, w: number, h: number): number {
  const max = Math.min(Math.abs(w), Math.abs(h)) / 2;
  if (!Number.isFinite(radius)) return 0;
  return Math.min(Math.max(radius, 0), max);
}

export function clampSides(sides: number): number {
  if (!Number.isFinite(sides)) return DEFAULT_POLYGON_SIDES;
  return Math.max(MIN_POLYGON_SIDES, Math.round(sides));
}

export interface PrimitiveOptions {
  id?: Id;
  pageId: Id;
  style?: Style;
  cornerRadius?: number;
  sides?: number;
}

/** Builds a primitive whose local box has size (w, h) and is placed with its origin at (x, y). */
export function createPrimitive(kind: PrimitiveKind, x: number, y: number, w: number, h: number, opts: PrimitiveOptions): PrimitiveObj {
  if (kind !== 'line') { w = Math.abs(w); h = Math.abs(h); }
  const node: PrimitiveObj = {
    id: opts.id ?? newId('prim'),
    pageId: opts.pageId,
    transform: translation(x, y),
    opacity: 1,
    blend: 'normal',
    type: kind,
    w, h,
    style: structuredClone(opts.style ?? defaultStyle(kind)),
  };
  if (kind === 'rect') node.cornerRadius = clampCornerRadius(opts.cornerRadius ?? 0, w, h);
  if (kind === 'polygon') node.sides = clampSides(opts.sides ?? DEFAULT_POLYGON_SIDES);
  return node;
}

/** Creates a primitive spanning two drag corners (Rectangle, Ellipse, Polygon) or endpoints (Line). */
export function createPrimitiveFromDrag(kind: PrimitiveKind, a: Vec2, b: Vec2, opts: PrimitiveOptions): PrimitiveObj {
  const g = dragGeometry(kind, a, b, false);
  return createPrimitive(kind, g.x, g.y, g.w, g.h, opts);
}

/** Box geometry for a drag from `a` to `b`. `constrain` (Shift) forces equal sides, or 45° steps for lines. */
export function dragGeometry(kind: PrimitiveKind, a: Vec2, b: Vec2, constrain: boolean): { x: number; y: number; w: number; h: number } {
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  if (constrain) {
    if (kind === 'line') {
      const len = Math.hypot(dx, dy);
      const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      dx = len * Math.cos(angle);
      dy = len * Math.sin(angle);
    } else {
      const s = Math.max(Math.abs(dx), Math.abs(dy));
      dx = Math.sign(dx || 1) * s;
      dy = Math.sign(dy || 1) * s;
    }
  }
  if (kind === 'line') return { x: a.x, y: a.y, w: dx, h: dy };
  return { x: Math.min(a.x, a.x + dx), y: Math.min(a.y, a.y + dy), w: Math.abs(dx), h: Math.abs(dy) };
}

/** Adds a primitive to a parent container as one Command through History. */
export function addPrimitive(history: History, node: PrimitiveObj, parentId: Id, index?: number, store?: SceneStore): void {
  const at = index ?? store?.childrenOf(parentId).length ?? 0;
  history.run(`Create ${labelOf(node.type)}`, [{ op: 'add', node, parentId, index: at }]);
}

/** Sets a Rectangle's corner radius, clamped to half the shorter side, as one Command (Req 14.2, 14.3). */
export function setCornerRadius(history: History, store: SceneStore, id: Id, radius: number): number {
  const node = store.get(id);
  if (!node || !('type' in node) || node.type !== 'rect') throw new Error(`Node ${id} is not a Rectangle`);
  const r = clampCornerRadius(radius, node.w, node.h);
  history.run('Change corner radius', [{ op: 'update', id, set: { cornerRadius: r } }]);
  return r;
}

const labelOf = (kind: PrimitiveKind): string =>
  ({ rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line', polygon: 'Polygon' })[kind];

// ---------------------------------------------------------------- Convert to Path

const pt = (x: number, y: number): Vec2 => ({ x, y });

/** Corner anchor with optional independent handles (absolute positions). */
function corner(p: Vec2, inH: Vec2 = p, outH: Vec2 = p): Anchor {
  const independent = inH !== p || outH !== p;
  return { p, in: inH, out: outH, type: 'corner', independent };
}

/** Local-space anchors and closed flag of a primitive's outline. */
export function primitiveAnchors(prim: PrimitiveObj): { anchors: Anchor[]; closed: boolean } {
  const { w, h } = prim;
  switch (prim.type) {
    case 'line':
      return { anchors: [corner(pt(0, 0)), corner(pt(w, h))], closed: false };
    case 'ellipse': {
      const rx = w / 2, ry = h / 2, cx = rx, cy = ry, kx = rx * KAPPA, ky = ry * KAPPA;
      const smooth = (p: Vec2, i: Vec2, o: Vec2): Anchor => ({ p, in: i, out: o, type: 'smooth', independent: false });
      return {
        closed: true,
        anchors: [
          smooth(pt(cx, 0), pt(cx - kx, 0), pt(cx + kx, 0)),
          smooth(pt(w, cy), pt(w, cy - ky), pt(w, cy + ky)),
          smooth(pt(cx, h), pt(cx + kx, h), pt(cx - kx, h)),
          smooth(pt(0, cy), pt(0, cy + ky), pt(0, cy - ky)),
        ],
      };
    }
    case 'polygon': {
      const n = clampSides(prim.sides ?? DEFAULT_POLYGON_SIDES);
      const anchors: Anchor[] = [];
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
        anchors.push(corner(pt(w / 2 + (w / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a))));
      }
      return { anchors, closed: true };
    }
    case 'rect': {
      const r = clampCornerRadius(prim.cornerRadius ?? 0, w, h);
      if (r === 0) {
        return { closed: true, anchors: [corner(pt(0, 0)), corner(pt(w, 0)), corner(pt(w, h)), corner(pt(0, h))] };
      }
      const k = r * KAPPA;
      // Clockwise from the top edge: each corner is an arc from one anchor to the next.
      const anchors: Anchor[] = [
        corner(pt(r, 0)),
        corner(pt(w - r, 0), pt(w - r, 0), pt(w - r + k, 0)),
        corner(pt(w, r), pt(w, r - k), pt(w, r)),
        corner(pt(w, h - r), pt(w, h - r), pt(w, h - r + k)),
        corner(pt(w - r, h), pt(w - r + k, h), pt(w - r, h)),
        corner(pt(r, h), pt(r, h), pt(r - k, h)),
        corner(pt(0, h - r), pt(0, h - r + k), pt(0, h - r)),
        corner(pt(0, r), pt(0, r), pt(0, r - k)),
      ];
      // Closing segment 7 -> 0 is the top-left arc: give anchor 0 its incoming handle.
      const p0 = anchors[0]!.p;
      anchors[0] = corner(p0, pt(r - k, 0), p0);
      return { closed: true, anchors };
    }
  }
}

/** Converts a primitive to a Path with the same outline, style and placement (Req 14.4). */
export function convertToPath(prim: PrimitiveObj): PathObj {
  const { anchors, closed } = primitiveAnchors(prim);
  return {
    id: prim.id,
    pageId: prim.pageId,
    transform: [...prim.transform],
    opacity: prim.opacity,
    blend: prim.blend,
    type: 'path',
    anchors,
    closed,
    style: structuredClone(prim.style),
  };
}

/** Replaces a primitive with its Path equivalent (same id and z-order) as one Command. */
export function convertPrimitiveToPath(history: History, store: SceneStore, id: Id): PathObj {
  const node = store.get(id);
  if (!node || !('type' in node) || !isPrimitive(node.type)) throw new Error(`Node ${id} is not a Primitive`);
  const parentId = store.parentOf(id);
  const index = store.childrenOf(parentId).indexOf(node);
  const path = convertToPath(node as PrimitiveObj);
  history.run('Convert to Path', [
    { op: 'remove', id },
    { op: 'add', node: path, parentId, index },
  ]);
  return path;
}

const isPrimitive = (t: string): t is PrimitiveKind => t === 'rect' || t === 'ellipse' || t === 'line' || t === 'polygon';

// ---------------------------------------------------------------- Pointer tool

export interface PrimitiveToolConfig {
  kind: PrimitiveKind;
  parentId: Id;
  pageId: Id;
  style?: Style;
  cornerRadius?: number;
  sides?: number;
}

export interface DragModifiers { shift?: boolean }

/**
 * Drag-to-create tool. One drag produces exactly one Command (Req 9.5 coalescing):
 * `down` opens a History transaction, `move` adds then resizes the primitive live,
 * `up` commits. A click without drag, or a zero-area drag, records nothing.
 */
export class PrimitiveTool {
  private start: Vec2 | null = null;
  private created: PrimitiveObj | null = null;

  constructor(private readonly history: History, private readonly store: SceneStore, public config: PrimitiveToolConfig) {}

  get dragging(): boolean { return this.start !== null; }
  /** The primitive being created, once the drag has moved. */
  get current(): PrimitiveObj | null { return this.created ? (this.store.get(this.created.id) as PrimitiveObj) : null; }

  down(p: Vec2): void {
    if (this.start) return;
    this.history.begin(`Create ${labelOf(this.config.kind)}`);
    this.start = { ...p };
    this.created = null;
  }

  move(p: Vec2, mods: DragModifiers = {}): void {
    if (!this.start) return;
    const { kind } = this.config;
    const g = dragGeometry(kind, this.start, p, !!mods.shift);
    if (!this.isDrawable(kind, g.w, g.h)) {
      if (this.created) this.resize(g);
      return;
    }
    if (!this.created) {
      this.created = createPrimitive(kind, g.x, g.y, g.w, g.h, {
        pageId: this.config.pageId, style: this.config.style, cornerRadius: this.config.cornerRadius, sides: this.config.sides,
      });
      const index = this.store.childrenOf(this.config.parentId).length;
      this.history.apply([{ op: 'add', node: this.created, parentId: this.config.parentId, index }]);
    } else {
      this.resize(g);
    }
  }

  /** Finishes the drag. Returns the created primitive, or null if nothing was created. */
  up(p?: Vec2, mods: DragModifiers = {}): PrimitiveObj | null {
    if (!this.start) return null;
    if (p) this.move(p, mods);
    const node = this.current;
    const degenerate = node && !this.isDrawable(node.type, node.w, node.h);
    this.reset();
    if (!node || degenerate) { this.history.cancel(); return null; }
    this.history.commit();
    return node;
  }

  /** Aborts the drag and reverts anything created. */
  cancel(): void {
    if (!this.start) return;
    this.reset();
    this.history.cancel();
  }

  private reset(): void { this.start = null; this.created = null; }

  private isDrawable(kind: PrimitiveKind, w: number, h: number): boolean {
    return kind === 'line' ? Math.hypot(w, h) > 1e-9 : Math.abs(w) > 1e-9 && Math.abs(h) > 1e-9;
  }

  private resize(g: { x: number; y: number; w: number; h: number }): void {
    const node = this.created!;
    const set: Record<string, unknown> = { w: g.w, h: g.h, transform: translation(g.x, g.y) };
    if (node.type === 'rect') set.cornerRadius = clampCornerRadius(this.config.cornerRadius ?? 0, g.w, g.h);
    const patch: Patch = { op: 'update', id: node.id, set };
    this.history.apply([patch]);
  }
}
