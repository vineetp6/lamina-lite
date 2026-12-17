import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

describe('tooling smoke test', () => {
  it('runs vitest with fast-check', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (a, b) => a + b === b + a),
      { numRuns: 100 },
    );
    expect(true).toBe(true);
  });
});
