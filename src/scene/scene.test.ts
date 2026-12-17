import { describe, expect, it } from 'vitest';
import { newId } from './ids';
import { applyToPoint, identity, invert, multiply, scaling, translation } from './matrix';
import type { Matrix } from './types';

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 9));

describe('matrix', () => {
  it('identity leaves points unchanged', () => {
    expect(applyToPoint(identity(), { x: 3, y: -4 })).toEqual({ x: 3, y: -4 });
  });

  it('multiply applies the right operand first', () => {
    const m = multiply(translation(10, 0), scaling(2, 2));
    expect(applyToPoint(m, { x: 1, y: 1 })).toEqual({ x: 12, y: 2 });
  });

  it('invert undoes the transform', () => {
    const m: Matrix = [2, 1, -1, 3, 5, 7];
    const inv = invert(m)!;
    close(multiply(m, inv), identity());
    const p = applyToPoint(inv, applyToPoint(m, { x: 4, y: 9 }));
    expect(p.x).toBeCloseTo(4);
    expect(p.y).toBeCloseTo(9);
  });

  it('invert returns null for singular matrices', () => {
    expect(invert([1, 2, 2, 4, 0, 0])).toBeNull();
  });
});

describe('ids', () => {
  it('generates distinct ids', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newId()));
    expect(ids.size).toBe(1000);
  });
});
