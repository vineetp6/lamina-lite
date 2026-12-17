// Pure anchor editing. This module must not import DOM, React or Canvas.
import { splitSegment } from './bezier';
import { solveHandles } from './spline';
import type { Anchor, BezierSeg } from './types';

const same = (a: { x: number; y: number }, b: { x: number; y: number }): boolean =>
  a.x === b.x && a.y === b.y;

const isAuto = (a: Anchor): boolean => a.type === 'smooth' && !a.independent;

/** Replaces the anchors at the given indices with their solved counterparts. */
function resolveAt(anchors: Anchor[], closed: boolean, indices: number[]): Anchor[] {
  const solved = solveHandles(anchors, closed);
  const out = anchors.slice();
  for (const i of indices) if (i >= 0 && i < out.length) out[i] = solved[i]!;
  return out;
}

/**
 * Smooth -> corner zeroes the handles. Corner -> smooth recomputes the handles
 * of the anchor and its neighbors.
 */
export function toggleNodeType(anchors: Anchor[], closed: boolean, index: number): Anchor[] {
  const n = anchors.length;
  if (!Number.isInteger(index) || index < 0 || index >= n) return anchors;
  const a = anchors[index]!;
  const next = anchors.slice();

  if (a.type === 'smooth') {
    next[index] = { ...a, type: 'corner', independent: false, in: { ...a.p }, out: { ...a.p } };
    return next;
  }

  next[index] = { ...a, type: 'smooth', independent: false };
  const window = [index];
  if (closed || index > 0) window.push((index - 1 + n) % n);
  if (closed || index < n - 1) window.push((index + 1) % n);
  return resolveAt(next, closed, window);
}

/**
 * Splits segment segIndex (from anchor segIndex to the next anchor) at t with
 * de Casteljau. The curve shape is unchanged. The new anchor is smooth with
 * collinear handles. Invalid input returns the anchors unchanged.
 */
export function insertAnchor(
  anchors: Anchor[],
  closed: boolean,
  segIndex: number,
  t: number,
): Anchor[] {
  const n = anchors.length;
  const segCount = closed ? n : n - 1;
  if (!Number.isInteger(segIndex) || segIndex < 0 || segIndex >= segCount) return anchors;
  if (!Number.isFinite(t) || t <= 0 || t >= 1) return anchors;

  const j = (segIndex + 1) % n;
  const a = anchors[segIndex]!;
  const b = anchors[j]!;
  const seg: BezierSeg = { p0: a.p, c1: a.out, c2: b.in, p3: b.p };
  const [left, right] = splitSegment(seg, t);

  // A corner whose handle becomes non-zero must keep it.
  const withOut = { ...a, out: left.c1 };
  if (a.type === 'corner' && !same(left.c1, a.p)) withOut.independent = true;
  const withIn = { ...b, in: right.c2 };
  if (b.type === 'corner' && !same(right.c2, b.p)) withIn.independent = true;

  const created: Anchor = {
    p: left.p3,
    in: left.c2,
    out: right.c1,
    type: 'smooth',
    independent: false,
  };

  const result = anchors.slice();
  result[segIndex] = withOut;
  result[j] = withIn;
  result.splice(segIndex + 1, 0, created);
  return result;
}

/**
 * Removes an anchor and heals the curve: neighbors keep their positions, so
 * segments still chain. Smooth neighbors get recomputed handles, others keep
 * theirs. Returns null when fewer than two anchors would remain.
 */
export function deleteAnchor(anchors: Anchor[], closed: boolean, index: number): Anchor[] | null {
  const n = anchors.length;
  if (!Number.isInteger(index) || index < 0 || index >= n) return anchors;
  if (n - 1 < 2) return null;

  const rest = anchors.filter((_, i) => i !== index);
  const m = rest.length;
  const neighbors: number[] = [];
  if (closed || index > 0) neighbors.push((index - 1 + n) % n > index ? (index - 1 + n) % n - 1 : (index - 1 + n) % n);
  if (closed || index < n - 1) neighbors.push(index % m);
  const uniq = [...new Set(neighbors)];

  if (uniq.length > 0 && uniq.every((i) => isAuto(rest[i]!))) {
    return resolveAt(rest, closed, uniq);
  }
  return rest;
}
