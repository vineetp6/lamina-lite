import { describe, expect, it } from 'vitest';
import { evalSegment, nearestOnSegment, splitSegment } from './quickPenSolver';
import type { BezierSeg } from './types';

const seg: BezierSeg = {
  p0: { x: 0, y: 0 },
  c1: { x: 0, y: 100 },
  c2: { x: 100, y: 100 },
  p3: { x: 100, y: 0 },
};

describe('evalSegment', () => {
  it('hits endpoints and midpoint', () => {
    expect(evalSegment(seg, 0)).toEqual(seg.p0);
    expect(evalSegment(seg, 1)).toEqual(seg.p3);
    const m = evalSegment(seg, 0.5);
    expect(m.x).toBeCloseTo(50);
    expect(m.y).toBeCloseTo(75);
  });
});

describe('splitSegment', () => {
  it('halves reproduce the original curve', () => {
    const t = 0.3;
    const [l, r] = splitSegment(seg, t);
    const at = evalSegment(seg, t);
    expect(l.p3.x).toBeCloseTo(at.x, 9);
    expect(l.p3.y).toBeCloseTo(at.y, 9);
    expect(r.p0).toEqual(l.p3);
    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      const a = evalSegment(l, u);
      const b = evalSegment(seg, u * t);
      expect(a.x).toBeCloseTo(b.x, 9);
      expect(a.y).toBeCloseTo(b.y, 9);
      const c = evalSegment(r, u);
      const d = evalSegment(seg, t + u * (1 - t));
      expect(c.x).toBeCloseTo(d.x, 9);
      expect(c.y).toBeCloseTo(d.y, 9);
    }
  });
});

describe('nearestOnSegment', () => {
  it('returns zero distance for a point on the curve', () => {
    const p = evalSegment(seg, 0.37);
    const r = nearestOnSegment(seg, p);
    expect(r.dist).toBeLessThan(1e-6);
    expect(r.t).toBeCloseTo(0.37, 4);
  });

  it('clamps to the endpoints', () => {
    expect(nearestOnSegment(seg, { x: -50, y: -50 }).t).toBe(0);
    expect(nearestOnSegment(seg, { x: 150, y: -50 }).t).toBe(1);
  });

  it('is no farther than dense samples', () => {
    const pt = { x: 40, y: 10 };
    const { dist } = nearestOnSegment(seg, pt);
    for (let i = 0; i <= 200; i++) {
      const p = evalSegment(seg, i / 200);
      expect(dist).toBeLessThanOrEqual(Math.hypot(p.x - pt.x, p.y - pt.y) + 1e-9);
    }
  });
});
