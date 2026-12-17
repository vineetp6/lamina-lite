// Pure spline math. This module must not import DOM, React or Canvas.
import type { Anchor, Vec2 } from './types';

const EPS = 1e-6;

const fin = (n: number): number => (Number.isFinite(n) ? n : 0);
const clean = (v: Vec2): Vec2 => ({ x: fin(v.x), y: fin(v.y) });
const dist = (a: Vec2, b: Vec2): number => Math.hypot(b.x - a.x, b.y - a.y);

/**
 * Centripetal Catmull-Rom handle placement.
 * Each smooth, non-independent anchor gets collinear opposite handles from a
 * single tangent. Corner anchors get zero-length handles. Independent anchors
 * are returned untouched.
 */
export function solveHandles(anchors: Anchor[], closed: boolean, alpha = 0.5): Anchor[] {
  const n = anchors.length;
  const pts = anchors.map((a) => clean(a.p));
  const a = Number.isFinite(alpha) ? alpha : 0.5;
  const interval = (u: Vec2, v: Vec2): number => Math.pow(Math.max(dist(u, v), EPS), a);

  return anchors.map((anchor, i): Anchor => {
    if (anchor.independent) return anchor;
    const p = pts[i]!;
    if (anchor.type === 'corner') return { ...anchor, p, in: { ...p }, out: { ...p } };

    const hasPrev = closed ? n > 1 : i > 0;
    const hasNext = closed ? n > 1 : i < n - 1;
    const prev = hasPrev ? pts[(i - 1 + n) % n]! : null;
    const next = hasNext ? pts[(i + 1) % n]! : null;

    let out: Vec2 = { ...p };
    let inn: Vec2 = { ...p };

    if (n < 3) {
      // Straight two-point segments.
      if (next) out = { x: p.x + (next.x - p.x) / 3, y: p.y + (next.y - p.y) / 3 };
      if (prev) inn = { x: p.x + (prev.x - p.x) / 3, y: p.y + (prev.y - p.y) / 3 };
      return { ...anchor, p, in: inn, out };
    }

    // Natural end condition: reflect the single neighbor through the end anchor.
    const p0 = prev ?? { x: 2 * p.x - next!.x, y: 2 * p.y - next!.y };
    const p2 = next ?? { x: 2 * p.x - prev!.x, y: 2 * p.y - prev!.y };
    const d1 = interval(p0, p);
    const d2 = interval(p, p2);
    const s = d1 + d2;
    const mx = (p.x - p0.x) / d1 - (p2.x - p0.x) / s + (p2.x - p.x) / d2;
    const my = (p.y - p0.y) / d1 - (p2.y - p0.y) / s + (p2.y - p.y) / d2;
    if (next) out = { x: p.x + (mx * d2) / 3, y: p.y + (my * d2) / 3 };
    if (prev) inn = { x: p.x - (mx * d1) / 3, y: p.y - (my * d1) / 3 };
    return { ...anchor, p, in: inn, out };
  });
}

