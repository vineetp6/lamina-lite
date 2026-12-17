import { describe, expect, it } from 'vitest';
import { solveHandles } from './quickPenSolver';
import type { Anchor, NodeType } from './types';

const mk = (x: number, y: number, type: NodeType = 'smooth', independent = false): Anchor => ({
  p: { x, y }, in: { x, y }, out: { x, y }, type, independent,
});

const finite = (as: Anchor[]) =>
  as.every((a) => [a.p, a.in, a.out].every((v) => Number.isFinite(v.x) && Number.isFinite(v.y)));

function collinearOpposite(a: Anchor) {
  const ix = a.in.x - a.p.x, iy = a.in.y - a.p.y;
  const ox = a.out.x - a.p.x, oy = a.out.y - a.p.y;
  expect(Math.abs(ix * oy - iy * ox)).toBeLessThan(1e-9);
  expect(ix * ox + iy * oy).toBeLessThanOrEqual(1e-12);
}

describe('solveHandles', () => {
  const pts = [mk(0, 0), mk(10, 20), mk(30, 15), mk(50, 40), mk(70, 0)];

  it('gives interior smooth anchors collinear opposite handles (open)', () => {
    const r = solveHandles(pts, false);
    for (let i = 1; i < r.length - 1; i++) collinearOpposite(r[i]!);
    expect(finite(r)).toBe(true);
  });

  it('keeps positions and does not mutate input', () => {
    const copy = JSON.stringify(pts);
    const r = solveHandles(pts, false);
    expect(JSON.stringify(pts)).toBe(copy);
    r.forEach((a, i) => expect(a.p).toEqual(pts[i]!.p));
  });

  it('is smooth at the seam of a closed path', () => {
    const r = solveHandles(pts, true);
    r.forEach(collinearOpposite);
    expect(r[0]!.in).not.toEqual(r[0]!.p);
  });

  it('reproduces a straight line for collinear points', () => {
    const r = solveHandles([mk(0, 0), mk(10, 0), mk(20, 0)], false);
    r.forEach((a) => {
      expect(a.in.y).toBeCloseTo(0);
      expect(a.out.y).toBeCloseTo(0);
    });
  });

  it('gives corner anchors zero-length handles', () => {
    const a = [mk(0, 0), mk(10, 20, 'corner'), mk(30, 15)];
    a[1]!.in = { x: 1, y: 1 }; a[1]!.out = { x: 2, y: 2 };
    const r = solveHandles(a, false);
    expect(r[1]!.in).toEqual(r[1]!.p);
    expect(r[1]!.out).toEqual(r[1]!.p);
  });

  it('leaves independent handles untouched', () => {
    const a = [mk(0, 0), mk(10, 20, 'corner', true), mk(30, 15)];
    a[1]!.in = { x: 3, y: 4 }; a[1]!.out = { x: 5, y: 6 };
    const r = solveHandles(a, false);
    expect(r[1]!).toEqual(a[1]!);
  });

  it('returns finite output for duplicate points', () => {
    const r = solveHandles([mk(0, 0), mk(0, 0), mk(0, 0), mk(5, 5), mk(5, 5)], false);
    expect(finite(r)).toBe(true);
    expect(finite(solveHandles([mk(1, 1), mk(1, 1), mk(1, 1)], true))).toBe(true);
  });

  it('returns finite output for non-finite coordinates', () => {
    expect(finite(solveHandles([mk(0, 0), mk(NaN, Infinity), mk(4, 4)], false))).toBe(true);
  });

  it('handles paths with fewer than three anchors', () => {
    expect(solveHandles([], false)).toEqual([]);
    const one = solveHandles([mk(3, 4)], false);
    expect(one[0]!.out).toEqual({ x: 3, y: 4 });
    const two = solveHandles([mk(0, 0), mk(30, 0)], false);
    expect(two[0]!.out).toEqual({ x: 10, y: 0 });
    expect(two[1]!.in).toEqual({ x: 20, y: 0 });
    expect(finite(solveHandles([mk(0, 0), mk(30, 0)], true))).toBe(true);
  });
});

