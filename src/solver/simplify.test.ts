import { describe, expect, it } from 'vitest';
import { nearestOnSegment } from './bezier';
import { simplify } from './simplify';
import type { Anchor, BezierSeg } from './types';

const pt = (x: number, y: number): Anchor => ({
  p: { x, y }, in: { x, y }, out: { x, y }, type: 'corner', independent: false,
});

function segs(a: Anchor[], closed: boolean): BezierSeg[] {
  const n = a.length;
  const out: BezierSeg[] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const b = a[(i + 1) % n]!;
    out.push({ p0: a[i]!.p, c1: a[i]!.out, c2: b.in, p3: b.p });
  }
  return out;
}

const distTo = (a: Anchor[], closed: boolean, p: { x: number; y: number }) =>
  Math.min(...segs(a, closed).map((s) => nearestOnSegment(s, p).dist));

describe('simplify', () => {
  it('returns a two-anchor path unchanged', () => {
    const a = [pt(0, 0), pt(10, 5)];
    expect(simplify(a, false, 1)).toBe(a);
  });

  it('collapses collinear points and keeps endpoints', () => {
    const a = Array.from({ length: 20 }, (_, i) => pt(i * 5, i * 2));
    const r = simplify(a, false, 0.5);
    expect(r).toHaveLength(2);
    expect(r[0]!.p).toEqual(a[0]!.p);
    expect(r[1]!.p).toEqual(a[19]!.p);
  });

  it('reduces a noisy arc within tolerance without adding anchors', () => {
    const a = Array.from({ length: 60 }, (_, i) => {
      const t = (i / 59) * Math.PI;
      return pt(100 * Math.cos(t) + Math.sin(i * 7) * 0.2, 100 * Math.sin(t) + Math.cos(i * 5) * 0.2);
    });
    const tol = 1;
    const r = simplify(a, false, tol);
    expect(r.length).toBeLessThan(a.length);
    expect(r.length).toBeLessThanOrEqual(8);
    expect(r[0]!.p).toEqual(a[0]!.p);
    expect(r[r.length - 1]!.p).toEqual(a[59]!.p);
    for (const o of a) expect(distTo(r, false, o.p)).toBeLessThanOrEqual(tol + 1e-6);
  });

  it('simplifies a closed polygon with redundant points', () => {
    const a: Anchor[] = [];
    for (let i = 0; i <= 10; i++) a.push(pt(i * 10, 0));
    for (let i = 1; i <= 10; i++) a.push(pt(100, i * 10));
    for (let i = 1; i <= 10; i++) a.push(pt(100 - i * 10, 100));
    for (let i = 1; i < 10; i++) a.push(pt(0, 100 - i * 10));
    const r = simplify(a, true, 0.5);
    expect(r.length).toBeLessThan(a.length);
    expect(r.length).toBeLessThanOrEqual(a.length);
    for (const o of a) expect(distTo(r, true, o.p)).toBeLessThanOrEqual(0.5 + 1e-6);
  });

  it('never returns more anchors than the input', () => {
    const a = [pt(0, 0), pt(10, 50), pt(20, -30), pt(30, 40)];
    const r = simplify(a, false, 0.01);
    expect(r.length).toBeLessThanOrEqual(a.length);
    for (const o of a) expect(distTo(r, false, o.p)).toBeLessThanOrEqual(0.01 + 1e-6);
  });
});
