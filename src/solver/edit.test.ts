import { describe, expect, it } from 'vitest';
import { evalSegment } from './bezier';
import { deleteAnchor, insertAnchor, toggleNodeType } from './edit';
import { solveHandles } from './spline';
import type { Anchor, BezierSeg } from './types';

const mk = (x: number, y: number, type: 'smooth' | 'corner' = 'smooth'): Anchor => ({
  p: { x, y }, in: { x, y }, out: { x, y }, type, independent: false,
});
const seg = (a: Anchor, b: Anchor): BezierSeg => ({ p0: a.p, c1: a.out, c2: b.in, p3: b.p });
const pts = [mk(0, 0), mk(10, 15), mk(25, 5), mk(40, 20)];
const path = solveHandles(pts, false);
const collinear = (a: Anchor): number =>
  (a.in.x - a.p.x) * (a.out.y - a.p.y) - (a.in.y - a.p.y) * (a.out.x - a.p.x);

describe('toggleNodeType', () => {
  it('zeroes handles going smooth -> corner and restores collinear ones back', () => {
    const c = toggleNodeType(path, false, 1);
    expect(c[1]!.type).toBe('corner');
    expect(c[1]!.in).toEqual(c[1]!.p);
    expect(c[1]!.out).toEqual(c[1]!.p);
    const s = toggleNodeType(c, false, 1);
    expect(s[1]!.type).toBe('smooth');
    expect(Math.abs(collinear(s[1]!))).toBeLessThan(1e-9);
    expect(s[1]!.out).not.toEqual(s[1]!.p);
  });
  it('ignores an invalid index', () => {
    expect(toggleNodeType(path, false, 9)).toBe(path);
  });
});

describe('insertAnchor', () => {
  it('preserves the curve and creates a smooth collinear anchor', () => {
    const t = 0.3;
    const out = insertAnchor(path, false, 1, t);
    expect(out).toHaveLength(5);
    const orig = seg(path[1]!, path[2]!);
    const l = seg(out[1]!, out[2]!);
    const r = seg(out[2]!, out[3]!);
    for (const u of [0, 0.25, 0.5, 1]) {
      const a = evalSegment(orig, u * t);
      const b = evalSegment(l, u);
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-9);
      const c = evalSegment(orig, t + u * (1 - t));
      const d = evalSegment(r, u);
      expect(Math.hypot(c.x - d.x, c.y - d.y)).toBeLessThan(1e-9);
    }
    expect(out[2]!.type).toBe('smooth');
    expect(Math.abs(collinear(out[2]!))).toBeLessThan(1e-9);
  });
  it('supports the closing segment of a closed path', () => {
    const closed = solveHandles(pts, true);
    const out = insertAnchor(closed, true, 3, 0.5);
    expect(out).toHaveLength(5);
    const m = evalSegment(seg(closed[3]!, closed[0]!), 0.5);
    expect(out[4]!.p.x).toBeCloseTo(m.x, 9);
    expect(out[4]!.p.y).toBeCloseTo(m.y, 9);
  });
});

describe('deleteAnchor', () => {
  it('removes the anchor, keeps other positions and chains', () => {
    const out = deleteAnchor(path, false, 1)!;
    expect(out.map((a) => a.p)).toEqual([pts[0]!.p, pts[2]!.p, pts[3]!.p]);
    const s0 = seg(out[0]!, out[1]!);
    expect(s0.p3).toEqual(out[1]!.p);
    expect(Math.abs(collinear(out[1]!))).toBeLessThan(1e-9);
  });
  it('keeps handles of a corner neighbor', () => {
    const withCorner = toggleNodeType(path, false, 2);
    const out = deleteAnchor(withCorner, false, 1)!;
    expect(out[1]).toEqual(withCorner[2]);
  });
  it('handles closed seam and end deletion', () => {
    const closed = solveHandles(pts, true);
    expect(deleteAnchor(closed, true, 0)).toHaveLength(3);
    expect(deleteAnchor(path, false, 3)).toHaveLength(3);
  });
  it('returns null when fewer than two anchors would remain', () => {
    expect(deleteAnchor(path.slice(0, 2), false, 0)).toBeNull();
  });
});

