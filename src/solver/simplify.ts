// Path simplification: flatten, Ramer-Douglas-Peucker, Schneider cubic fitting.
// Pure geometry. No DOM, React or Canvas.
import { evalSegment, nearestOnSegment } from './bezier';
import type { Anchor, BezierSeg, Vec2 } from './types';

const SAMPLES_PER_CURVE = 24;
const REPARAM_ITERATIONS = 4;
const EPS = 1e-9;

const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a: Vec2, k: number): Vec2 => ({ x: a.x * k, y: a.y * k });
const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
const len = (a: Vec2): number => Math.hypot(a.x, a.y);
const dist = (a: Vec2, b: Vec2): number => len(sub(a, b));
const norm = (a: Vec2): Vec2 => {
  const l = len(a);
  return l > EPS ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
};
const same = (a: Vec2, b: Vec2): boolean => dist(a, b) <= EPS;

function segmentsOf(anchors: Anchor[], closed: boolean): BezierSeg[] {
  const out: BezierSeg[] = [];
  const n = anchors.length;
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const a = anchors[i]!;
    const b = anchors[(i + 1) % n]!;
    out.push({ p0: a.p, c1: a.out, c2: b.in, p3: b.p });
  }
  return out;
}

function distToPolyline(pt: Vec2, segs: BezierSeg[]): number {
  let best = Infinity;
  for (const s of segs) {
    const d = nearestOnSegment(s, pt).dist;
    if (d < best) best = d;
  }
  return best;
}

/** Flattens the path to points. The closing point is repeated at the end for closed paths. */
function flatten(anchors: Anchor[], closed: boolean): Vec2[] {
  const pts: Vec2[] = [anchors[0]!.p];
  const push = (p: Vec2) => {
    if (!same(pts[pts.length - 1]!, p)) pts.push(p);
  };
  for (const s of segmentsOf(anchors, closed)) {
    const straight = same(s.c1, s.p0) && same(s.c2, s.p3);
    if (!straight) {
      for (let i = 1; i < SAMPLES_PER_CURVE; i++) push(evalSegment(s, i / SAMPLES_PER_CURVE));
    }
    push(s.p3);
  }
  return pts;
}

function pointLineDistance(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  if (l2 < EPS) return dist(p, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  return dist(p, add(a, mul(ab, t)));
}

/** Ramer-Douglas-Peucker. Returns sorted indices of kept points (includes both ends). */
function rdp(pts: Vec2[], tol: number): number[] {
  const keep = new Set<number>([0, pts.length - 1]);
  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop()!;
    let maxD = -1;
    let maxI = -1;
    for (let i = lo + 1; i < hi; i++) {
      const d = pointLineDistance(pts[i]!, pts[lo]!, pts[hi]!);
      if (d > maxD) {
        maxD = d;
        maxI = i;
      }
    }
    if (maxI >= 0 && maxD > tol) {
      keep.add(maxI);
      stack.push([lo, maxI], [maxI, hi]);
    }
  }
  return [...keep].sort((a, b) => a - b);
}

const CORNER_COS = Math.cos((60 * Math.PI) / 180);

/** Keeps the RDP endpoints plus interior RDP points where the polyline turns sharply. */
function cornerCandidates(pts: Vec2[], idx: number[]): number[] {
  const out = [idx[0]!];
  for (let k = 1; k < idx.length - 1; k++) {
    const a = norm(sub(pts[idx[k]!]!, pts[idx[k - 1]!]!));
    const b = norm(sub(pts[idx[k + 1]!]!, pts[idx[k]!]!));
    if (dot(a, b) < CORNER_COS) out.push(idx[k]!);
  }
  out.push(idx[idx.length - 1]!);
  return out;
}

// ---- Schneider fitting ----

function bez(c: [Vec2, Vec2, Vec2, Vec2], t: number): Vec2 {
  return evalSegment({ p0: c[0], c1: c[1], c2: c[2], p3: c[3] }, t);
}

function chordParams(pts: Vec2[]): number[] {
  const u = [0];
  for (let i = 1; i < pts.length; i++) u.push(u[i - 1]! + dist(pts[i]!, pts[i - 1]!));
  const total = u[u.length - 1]!;
  return u.map((v) => (total > EPS ? v / total : 0));
}

function generateBezier(pts: Vec2[], u: number[], t1: Vec2, t2: Vec2): BezierSeg {
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = 0; i < pts.length; i++) {
    const t = u[i]!;
    const s = 1 - t;
    const b0 = s * s * s;
    const b1 = 3 * s * s * t;
    const b2 = 3 * s * t * t;
    const b3 = t * t * t;
    const a1 = mul(t1, b1);
    const a2 = mul(t2, b2);
    c00 += dot(a1, a1);
    c01 += dot(a1, a2);
    c11 += dot(a2, a2);
    const tmp = sub(pts[i]!, add(mul(first, b0 + b1), mul(last, b2 + b3)));
    x0 += dot(a1, tmp);
    x1 += dot(a2, tmp);
  }
  const det = c00 * c11 - c01 * c01;
  const segLen = dist(first, last);
  let al = 0;
  let ar = 0;
  if (Math.abs(det) > 1e-12) {
    al = (x0 * c11 - x1 * c01) / det;
    ar = (c00 * x1 - c01 * x0) / det;
  }
  const minAlpha = EPS * segLen;
  if (!(al > minAlpha) || !(ar > minAlpha)) {
    al = ar = segLen / 3;
  }
  return {
    p0: first,
    c1: add(first, mul(t1, al)),
    c2: add(last, mul(t2, ar)),
    p3: last,
  };
}

function newtonRoot(c: [Vec2, Vec2, Vec2, Vec2], p: Vec2, t: number): number {
  const d1 = [sub(c[1], c[0]), sub(c[2], c[1]), sub(c[3], c[2])].map((v) => mul(v, 3)) as [Vec2, Vec2, Vec2];
  const d2 = [sub(d1[1], d1[0]), sub(d1[2], d1[1])].map((v) => mul(v, 2)) as [Vec2, Vec2];
  const s = 1 - t;
  const q = bez(c, t);
  const q1 = add(add(mul(d1[0], s * s), mul(d1[1], 2 * s * t)), mul(d1[2], t * t));
  const q2 = add(mul(d2[0], s), mul(d2[1], t));
  const diff = sub(q, p);
  const num = dot(diff, q1);
  const den = dot(q1, q1) + dot(diff, q2);
  if (Math.abs(den) < 1e-12) return t;
  return Math.min(1, Math.max(0, t - num / den));
}

function maxError(pts: Vec2[], seg: BezierSeg): { err: number; index: number } {
  let err = -1;
  let index = Math.floor(pts.length / 2);
  for (let i = 1; i < pts.length - 1; i++) {
    const d = nearestOnSegment(seg, pts[i]!).dist;
    if (d > err) {
      err = d;
      index = i;
    }
  }
  return { err: Math.max(err, 0), index };
}

interface Fit { segs: BezierSeg[]; smoothJoins: boolean[] }

function lineSeg(a: Vec2, b: Vec2): BezierSeg {
  return { p0: a, c1: a, c2: b, p3: b };
}

function fitCubic(pts: Vec2[], t1: Vec2, t2: Vec2, tol: number): Fit {
  if (pts.length <= 2) return { segs: [lineSeg(pts[0]!, pts[pts.length - 1]!)], smoothJoins: [] };

  let u = chordParams(pts);
  let seg = generateBezier(pts, u, t1, t2);
  let { err, index } = maxError(pts, seg);
  if (err <= tol) return { segs: [seg], smoothJoins: [] };

  for (let k = 0; k < REPARAM_ITERATIONS && err > tol; k++) {
    const c: [Vec2, Vec2, Vec2, Vec2] = [seg.p0, seg.c1, seg.c2, seg.p3];
    u = u.map((t, i) => newtonRoot(c, pts[i]!, t));
    seg = generateBezier(pts, u, t1, t2);
    ({ err, index } = maxError(pts, seg));
    if (err <= tol) return { segs: [seg], smoothJoins: [] };
  }

  index = Math.min(pts.length - 2, Math.max(1, index));
  const center = norm(sub(pts[index - 1]!, pts[index + 1]!));
  const left = fitCubic(pts.slice(0, index + 1), t1, center, tol);
  const right = fitCubic(pts.slice(index), mul(center, -1), t2, tol);
  return {
    segs: [...left.segs, ...right.segs],
    smoothJoins: [...left.smoothJoins, true, ...right.smoothJoins],
  };
}

function fitRange(pts: Vec2[], tol: number): Fit {
  const t1 = norm(sub(pts[1]!, pts[0]!));
  const t2 = norm(sub(pts[pts.length - 2]!, pts[pts.length - 1]!));
  return fitCubic(pts, t1, t2, tol);
}

function isZero(a: Vec2, p: Vec2): boolean {
  return same(a, p);
}

function makeAnchor(p: Vec2, inH: Vec2, outH: Vec2, smooth: boolean): Anchor {
  const hasHandles = !isZero(inH, p) || !isZero(outH, p);
  return {
    p,
    in: inH,
    out: outH,
    type: smooth ? 'smooth' : 'corner',
    independent: !smooth && hasHandles,
  };
}

/**
 * Simplifies a path within `tolerance`. Never returns more anchors than the input,
 * keeps open-path endpoints, and returns paths with two or fewer anchors unchanged.
 */
export function simplify(anchors: Anchor[], closed: boolean, tolerance: number): Anchor[] {
  if (anchors.length <= 2 || !(tolerance > 0) || !Number.isFinite(tolerance)) return anchors;
  if (anchors.some((a) => ![a.p, a.in, a.out].every((v) => Number.isFinite(v.x) && Number.isFinite(v.y)))) {
    return anchors;
  }

  const pts = flatten(anchors, closed);
  if (closed && !same(pts[0]!, pts[pts.length - 1]!)) pts.push(pts[0]!);
  if (pts.length < 3) return anchors;

  // Fit between RDP corner candidates; the fitting error is the fine tolerance.
  const keep = cornerCandidates(pts, rdp(pts, tolerance));
  const segs: BezierSeg[] = [];
  const smoothAfter: boolean[] = []; // smoothAfter[i]: join between segs[i] and segs[i+1]
  for (let k = 0; k + 1 < keep.length; k++) {
    const fit = fitRange(pts.slice(keep[k]!, keep[k + 1]! + 1), tolerance);
    if (k > 0) smoothAfter.push(false);
    segs.push(...fit.segs);
    smoothAfter.push(...fit.smoothJoins);
  }

  let result: Anchor[];
  if (closed) {
    // segs end where they start; the first point is the seam (corner).
    const n = segs.length;
    if (n < 2) return anchors;
    result = segs.map((s, i) => {
      const prev = segs[(i - 1 + n) % n]!;
      const smooth = i > 0 && smoothAfter[i - 1]!;
      return makeAnchor(s.p0, prev.c2, s.c1, smooth);
    });
  } else {
    result = segs.map((s, i) => {
      const smooth = i > 0 && smoothAfter[i - 1]!;
      return makeAnchor(s.p0, i === 0 ? s.p0 : segs[i - 1]!.c2, s.c1, smooth);
    });
    const last = segs[segs.length - 1]!;
    result.push(makeAnchor(last.p3, last.c2, last.p3, false));
    result[0] = makeAnchor(segs[0]!.p0, segs[0]!.p0, segs[0]!.c1, false);
    result[result.length - 1]!.p = anchors[anchors.length - 1]!.p;
    result[0]!.p = anchors[0]!.p;
  }

  if (result.length > anchors.length) return anchors;

  // Verify the guarantee against the flattened original points.
  const outSegs = segmentsOf(result, closed);
  const limit = tolerance * (1 + 1e-6) + 1e-9;
  for (const p of pts) {
    if (distToPolyline(p, outSegs) > limit) return anchors;
  }
  return result;
}
