// Pure Bézier primitives. No DOM, React or Canvas.
import type { BezierSeg, Vec2 } from './types';

const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** Evaluates the cubic at parameter t (Bernstein form). */
export function evalSegment(s: BezierSeg, t: number): Vec2 {
  const u = 1 - t;
  const w0 = u * u * u;
  const w1 = 3 * u * u * t;
  const w2 = 3 * u * t * t;
  const w3 = t * t * t;
  return {
    x: w0 * s.p0.x + w1 * s.c1.x + w2 * s.c2.x + w3 * s.p3.x,
    y: w0 * s.p0.y + w1 * s.c1.y + w2 * s.c2.y + w3 * s.p3.y,
  };
}

/** Splits the cubic at t with de Casteljau. Both halves share the point at t. */
export function splitSegment(s: BezierSeg, t: number): [BezierSeg, BezierSeg] {
  const a = lerp(s.p0, s.c1, t);
  const b = lerp(s.c1, s.c2, t);
  const c = lerp(s.c2, s.p3, t);
  const d = lerp(a, b, t);
  const e = lerp(b, c, t);
  const m = lerp(d, e, t);
  return [
    { p0: s.p0, c1: a, c2: d, p3: m },
    { p0: m, c1: e, c2: c, p3: s.p3 },
  ];
}

const COARSE_SAMPLES = 64;
const NEWTON_ITERATIONS = 8;

function deriv(s: BezierSeg, t: number): Vec2 {
  const u = 1 - t;
  const w0 = 3 * u * u;
  const w1 = 6 * u * t;
  const w2 = 3 * t * t;
  return {
    x: w0 * (s.c1.x - s.p0.x) + w1 * (s.c2.x - s.c1.x) + w2 * (s.p3.x - s.c2.x),
    y: w0 * (s.c1.y - s.p0.y) + w1 * (s.c2.y - s.c1.y) + w2 * (s.p3.y - s.c2.y),
  };
}

function deriv2(s: BezierSeg, t: number): Vec2 {
  const u = 1 - t;
  return {
    x: 6 * (u * (s.c2.x - 2 * s.c1.x + s.p0.x) + t * (s.p3.x - 2 * s.c2.x + s.c1.x)),
    y: 6 * (u * (s.c2.y - 2 * s.c1.y + s.p0.y) + t * (s.p3.y - 2 * s.c2.y + s.c1.y)),
  };
}

/** Closest point on the segment to pt: coarse sampling, then Newton refinement. */
export function nearestOnSegment(s: BezierSeg, pt: Vec2): { t: number; dist: number } {
  const d2At = (t: number): number => {
    const p = evalSegment(s, t);
    return (p.x - pt.x) ** 2 + (p.y - pt.y) ** 2;
  };

  let bestT = 0;
  let bestD2 = Infinity;
  for (let i = 0; i <= COARSE_SAMPLES; i++) {
    const t = i / COARSE_SAMPLES;
    const d = d2At(t);
    if (d < bestD2) {
      bestD2 = d;
      bestT = t;
    }
  }

  let t = bestT;
  for (let i = 0; i < NEWTON_ITERATIONS; i++) {
    const p = evalSegment(s, t);
    const d1 = deriv(s, t);
    const d2 = deriv2(s, t);
    const rx = p.x - pt.x;
    const ry = p.y - pt.y;
    const num = rx * d1.x + ry * d1.y;
    const den = d1.x * d1.x + d1.y * d1.y + rx * d2.x + ry * d2.y;
    if (!(den > 1e-12)) break;
    const next = Math.min(1, Math.max(0, t - num / den));
    if (next === t) break;
    t = next;
  }

  const refined = d2At(t);
  if (refined <= bestD2) {
    bestT = t;
    bestD2 = refined;
  }
  return { t: bestT, dist: Math.sqrt(bestD2) };
}
