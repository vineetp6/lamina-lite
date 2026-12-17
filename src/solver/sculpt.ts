// Pure sculpting and handle editing. This module must not import DOM, React or Canvas.
import { evalSegment } from './bezier';
import { solveHandles } from './spline';
import type { Anchor, BezierSeg, Vec2 } from './types';

const T_MIN = 0.05;
const T_MAX = 0.95;

/**
 * Returns the handle of `a` that should face the other one: points the
 * opposite handle along -(moved - p) while keeping its own length. When the
 * moved handle has zero length the opposite handle is left as is.
 */
function opposite(p: Vec2, moved: Vec2, other: Vec2): Vec2 {
  const dx = moved.x - p.x;
  const dy = moved.y - p.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-12) return other;
  const L = Math.hypot(other.x - p.x, other.y - p.y);
  return { x: p.x - (dx / d) * L, y: p.y - (dy / d) * L };
}

/**
 * Drags the curve point B(t) of segment segIndex onto target by moving both
 * control points by delta / (3t(1-t)). End anchors keep their positions.
 * Handles of adjacent smooth anchors are rotated to stay collinear, keeping
 * their length. Invalid input returns the anchors unchanged.
 */
export function sculptSegment(
  anchors: Anchor[],
  closed: boolean,
  segIndex: number,
  t: number,
  target: Vec2,
): Anchor[] {
  const n = anchors.length;
  const segCount = closed ? n : n - 1;
  if (!Number.isInteger(segIndex) || segIndex < 0 || segIndex >= segCount) return anchors;
  if (!Number.isFinite(t) || !Number.isFinite(target.x) || !Number.isFinite(target.y)) return anchors;

  const tc = Math.min(T_MAX, Math.max(T_MIN, t));
  const j = (segIndex + 1) % n;
  const a = anchors[segIndex]!;
  const b = anchors[j]!;
  const seg: BezierSeg = { p0: a.p, c1: a.out, c2: b.in, p3: b.p };
  const cur = evalSegment(seg, tc);
  const k = 1 / (3 * tc * (1 - tc));
  const dx = (target.x - cur.x) * k;
  const dy = (target.y - cur.y) * k;

  const newOut = { x: a.out.x + dx, y: a.out.y + dy };
  const newIn = { x: b.in.x + dx, y: b.in.y + dy };

  // independent keeps the sculpted handles from being re-solved later.
  const na: Anchor = { ...a, out: newOut, independent: true };
  const nb: Anchor = { ...b, in: newIn, independent: true };
  if (a.type === 'smooth') na.in = opposite(a.p, newOut, a.in);
  if (b.type === 'smooth') nb.out = opposite(b.p, newIn, b.out);

  const result = anchors.slice();
  result[segIndex] = na;
  if (j === segIndex) {
    // Single-anchor closed path: both handles belong to the same anchor.
    result[j] = { ...na, in: newIn };
  } else {
    result[j] = nb;
  }
  return result;
}

/**
 * Moves one handle to `to` and marks the anchor independent. With mirror on
 * and a smooth anchor, the opposite handle stays collinear and opposite,
 * keeping its length. No other anchor changes.
 */
export function moveHandle(
  anchors: Anchor[],
  index: number,
  which: 'in' | 'out',
  to: Vec2,
  mirror: boolean,
): Anchor[] {
  if (!Number.isInteger(index) || index < 0 || index >= anchors.length) return anchors;
  if (!Number.isFinite(to.x) || !Number.isFinite(to.y)) return anchors;
  const a = anchors[index]!;
  const next: Anchor = { ...a, independent: true, [which]: { x: to.x, y: to.y } };
  if (mirror && a.type === 'smooth') {
    if (which === 'out') next.in = opposite(a.p, to, a.in);
    else next.out = opposite(a.p, to, a.out);
  }
  const result = anchors.slice();
  result[index] = next;
  return result;
}

/**
 * The last two segments after appending a smooth anchor at the cursor and
 * solving handles, so the preview equals what committing would produce.
 */
export function previewSegments(anchors: Anchor[], closed: boolean, cursor: Vec2): BezierSeg[] {
  const candidate: Anchor = {
    p: { x: cursor.x, y: cursor.y },
    in: { x: cursor.x, y: cursor.y },
    out: { x: cursor.x, y: cursor.y },
    type: 'smooth',
    independent: false,
  };
  const solved = solveHandles([...anchors, candidate], closed);
  const segs: BezierSeg[] = [];
  for (let i = 0; i + 1 < solved.length; i++) {
    const s = solved[i]!;
    const e = solved[i + 1]!;
    segs.push({ p0: s.p, c1: s.out, c2: e.in, p3: e.p });
  }
  return segs.slice(-2);
}

