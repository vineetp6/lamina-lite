import { Clipper, FillRule, Path64, Paths64, Point64 } from 'clipper2-js';
import { newId } from '../scene/ids';
import { applyToPoint } from '../scene/matrix';
import type { Anchor, PathObj, PrimitiveObj, Vec2 } from '../scene/types';
import { simplify } from '../solver/simplify';
import { convertToPath } from '../tools/primitives';

// Boolean Engine (Req 15.1). Operands are flattened to polygons at a fixed tolerance, combined
// with clipper2-js on an integer grid, and refit to cubic Paths with the Schneider fitter.
// No DOM or React imports.

export type BooleanOp = 'union' | 'subtract' | 'intersect' | 'exclude';
export type BooleanOperand = PathObj | PrimitiveObj;

/** Maximum distance in Workspace units between a flattened polygon and the original curve. */
export const FLATTEN_TOLERANCE = 0.05;
/** Tolerance in Workspace units for refitting result polygons to curves. */
export const REFIT_TOLERANCE = 0.1;
/** Clipper works on integers; coordinates are multiplied by this before the operation. */
export const CLIPPER_SCALE = 1000;

const MAX_STEPS_PER_SEGMENT = 256;

const isFiniteVec = (v: Vec2): boolean => Number.isFinite(v.x) && Number.isFinite(v.y);

/** Number of line steps so a cubic stays within FLATTEN_TOLERANCE (uses the second-difference bound). */
function stepsFor(p0: Vec2, c1: Vec2, c2: Vec2, p3: Vec2): number {
  const d1x = p0.x - 2 * c1.x + c2.x, d1y = p0.y - 2 * c1.y + c2.y;
  const d2x = c1.x - 2 * c2.x + p3.x, d2y = c1.y - 2 * c2.y + p3.y;
  const dd = Math.max(Math.hypot(d1x, d1y), Math.hypot(d2x, d2y));
  // Error of n-step flattening <= 3/4 * dd / n^2 (cubic Bézier).
  const n = Math.ceil(Math.sqrt((0.75 * dd) / FLATTEN_TOLERANCE));
  return Math.min(MAX_STEPS_PER_SEGMENT, Math.max(1, n));
}

/** Flattens an operand into a closed polygon in Workspace coordinates. Returns null if it has no area. */
export function flattenOperand(operand: BooleanOperand): Vec2[] | null {
  const path = operand.type === 'path' ? operand : convertToPath(operand);
  const { anchors } = path;
  if (anchors.length < 3) return null;
  const pts: Vec2[] = [];
  const n = anchors.length;
  // Open paths are filled as if closed, like any filled path.
  for (let i = 0; i < n; i++) {
    const a = anchors[i]!, b = anchors[(i + 1) % n]!;
    pts.push(a.p);
    if (a.out.x === a.p.x && a.out.y === a.p.y && b.in.x === b.p.x && b.in.y === b.p.y) continue;
    const steps = stepsFor(a.p, a.out, b.in, b.p);
    for (let k = 1; k < steps; k++) {
      const t = k / steps, s = 1 - t;
      const w0 = s * s * s, w1 = 3 * s * s * t, w2 = 3 * s * t * t, w3 = t * t * t;
      pts.push({
        x: w0 * a.p.x + w1 * a.out.x + w2 * b.in.x + w3 * b.p.x,
        y: w0 * a.p.y + w1 * a.out.y + w2 * b.in.y + w3 * b.p.y,
      });
    }
  }
  const world = pts.map((p) => applyToPoint(path.transform, p));
  return world.every(isFiniteVec) ? world : null;
}

/** Signed shoelace area of a polygon (positive for clockwise in y-down coordinates). */
export function polygonArea(poly: readonly Vec2[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

function toClipper(poly: readonly Vec2[]): Paths64 {
  const path = new Path64();
  for (const p of poly) path.push(new Point64(Math.round(p.x * CLIPPER_SCALE), Math.round(p.y * CLIPPER_SCALE)));
  const paths = new Paths64();
  paths.push(path);
  return paths;
}

/** Converts a clipper contour to a closed Path, refitting curves. Null if degenerate. */
function toPathObj(contour: ArrayLike<{ x: number; y: number }>, template: BooleanOperand): PathObj | null {
  const pts: Vec2[] = [];
  for (let i = 0; i < contour.length; i++) pts.push({ x: contour[i]!.x / CLIPPER_SCALE, y: contour[i]!.y / CLIPPER_SCALE });
  if (pts.length < 3 || Math.abs(polygonArea(pts)) < 1e-9) return null;
  const corners: Anchor[] = pts.map((p) => ({ p, in: p, out: p, type: 'corner', independent: false }));
  const anchors = simplify(corners, true, REFIT_TOLERANCE);
  return {
    id: newId('path'),
    pageId: template.pageId,
    transform: [1, 0, 0, 1, 0, 0],
    opacity: template.opacity,
    blend: template.blend,
    type: 'path',
    anchors,
    closed: true,
    style: structuredClone(template.style),
  };
}

/**
 * Combines operands in the order given. `subtract` removes every later operand from the first.
 * Results are closed Paths in Workspace coordinates (identity transform) carrying the first
 * operand's style. A result with several pieces or holes yields one Path per contour.
 * Returns null when the result is empty (or fewer than two operands have area for a
 * non-union operation to make sense).
 */
export function booleanOp(op: BooleanOp, operands: readonly BooleanOperand[]): PathObj[] | null {
  if (operands.length < 2) return null;
  const polys = operands.map(flattenOperand);
  let acc: Paths64 | null = null;
  for (const poly of polys) {
    const cur = poly ? toClipper(poly) : new Paths64();
    if (acc === null) { acc = cur; continue; }
    switch (op) {
      case 'union': acc = Clipper.Union(acc, cur, FillRule.NonZero); break;
      case 'subtract': acc = Clipper.Difference(acc, cur, FillRule.NonZero); break;
      case 'intersect': acc = Clipper.Intersect(acc, cur, FillRule.NonZero); break;
      case 'exclude': acc = Clipper.Xor(acc, cur, FillRule.NonZero); break;
    }
  }
  const out: PathObj[] = [];
  for (const contour of acc ?? []) {
    const p = toPathObj(contour, operands[0]!);
    if (p) out.push(p);
  }
  return out.length > 0 ? out : null;
}
