import { describe, expect, it } from 'vitest';
import { evalSegment } from './bezier';
import { moveHandle, previewSegments, sculptSegment } from './sculpt';
import { solveHandles } from './spline';
import type { Anchor, BezierSeg } from './types';

const mk = (x: number, y: number, type: 'smooth' | 'corner' = 'smooth'): Anchor => ({
  p: { x, y }, in: { x, y }, out: { x, y }, type, independent: false,
});
const seg = (a: Anchor, b: Anchor): BezierSeg => ({ p0: a.p, c1: a.out, c2: b.in, p3: b.p });
const path = solveHandles([mk(0, 0), mk(10, 15), mk(25, 5), mk(40, 20)], false);
const cross = (a: Anchor): number =>
  (a.in.x - a.p.x) * (a.out.y - a.p.y) - (a.in.y - a.p.y) * (a.out.x - a.p.x);
const hl = (a: Anchor, w: 'in' | 'out'): number => Math.hypot(a[w].x - a.p.x, a[w].y - a.p.y);

describe('sculptSegment', () => {
  it('moves B(t) onto the target and keeps end anchors fixed', () => {
    const target = { x: 20, y: 30 };
    const r = sculptSegment(path, false, 1, 0.4, target);
    const p = evalSegment(seg(r[1]!, r[2]!), 0.4);
    expect(p.x).toBeCloseTo(target.x, 6);
    expect(p.y).toBeCloseTo(target.y, 6);
    for (let i = 0; i < path.length; i++) expect(r[i]!.p).toEqual(path[i]!.p);
  });

  it('keeps adjacent smooth handles collinear and preserves their length', () => {
    const r = sculptSegment(path, false, 1, 0.5, { x: 18, y: 28 });
    expect(Math.abs(cross(r[1]!))).toBeLessThan(1e-9);
    expect(Math.abs(cross(r[2]!))).toBeLessThan(1e-9);
    expect(hl(r[1]!, 'in')).toBeCloseTo(hl(path[1]!, 'in'), 9);
    expect(hl(r[2]!, 'out')).toBeCloseTo(hl(path[2]!, 'out'), 9);
  });

  it('clamps t to [0.05, 0.95]', () => {
    const r = sculptSegment(path, false, 0, 0, { x: 5, y: 5 });
    const p = evalSegment(seg(r[0]!, r[1]!), 0.05);
    expect(p.x).toBeCloseTo(5, 6);
    expect(p.y).toBeCloseTo(5, 6);
  });

  it('returns input for an invalid segment index', () => {
    expect(sculptSegment(path, false, 3, 0.5, { x: 0, y: 0 })).toBe(path);
  });
});

describe('moveHandle', () => {
  it('moves only that handle and marks independent when mirror is off', () => {
    const r = moveHandle(path, 1, 'out', { x: 30, y: 30 }, false);
    expect(r[1]!.out).toEqual({ x: 30, y: 30 });
    expect(r[1]!.in).toEqual(path[1]!.in);
    expect(r[1]!.independent).toBe(true);
    expect(r[0]).toBe(path[0]);
  });

  it('mirrors the opposite handle collinear, keeping its length', () => {
    const r = moveHandle(path, 1, 'in', { x: 4, y: 20 }, true);
    expect(Math.abs(cross(r[1]!))).toBeLessThan(1e-9);
    expect(hl(r[1]!, 'out')).toBeCloseTo(hl(path[1]!, 'out'), 9);
    const dot =
      (r[1]!.in.x - r[1]!.p.x) * (r[1]!.out.x - r[1]!.p.x) +
      (r[1]!.in.y - r[1]!.p.y) * (r[1]!.out.y - r[1]!.p.y);
    expect(dot).toBeLessThan(0);
    expect(r[2]).toBe(path[2]);
  });

  it('does not mirror on corner anchors', () => {
    const c = [mk(0, 0), mk(10, 10, 'corner'), mk(20, 0)];
    const r = moveHandle(c, 1, 'out', { x: 15, y: 15 }, true);
    expect(r[1]!.in).toEqual(c[1]!.in);
  });
});

describe('previewSegments', () => {
  it('equals the last two segments of the committed path', () => {
    const cursor = { x: 55, y: 10 };
    const committed = solveHandles([...path, mk(cursor.x, cursor.y)], false);
    const n = committed.length;
    const expected = [seg(committed[n - 3]!, committed[n - 2]!), seg(committed[n - 2]!, committed[n - 1]!)];
    expect(previewSegments(path, false, cursor)).toEqual(expected);
  });

  it('returns one segment for a single anchor and none for empty', () => {
    expect(previewSegments([mk(0, 0)], false, { x: 5, y: 5 })).toHaveLength(1);
    expect(previewSegments([], false, { x: 5, y: 5 })).toHaveLength(0);
  });
});
