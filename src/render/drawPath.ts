import type { Anchor } from '../solver/types';

/** The subset of CanvasRenderingContext2D path drawing needs; easy to fake in tests. */
export interface PathContext {
  beginPath(): void;
  moveTo(x: number, y: number): void;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): void;
  closePath(): void;
}

/**
 * Appends the path described by `anchors` to the current path of `ctx`.
 * Segment i runs from anchor i to i+1 using `out` of the first and `in` of the second
 * as control points. A closed path adds a final segment back to anchor 0 and closes.
 */
export function tracePath(ctx: PathContext, anchors: readonly Anchor[], closed: boolean, begin = true): void {
  if (begin) ctx.beginPath();
  const first = anchors[0];
  if (!first) return;
  ctx.moveTo(first.p.x, first.p.y);
  const count = closed ? anchors.length : anchors.length - 1;
  for (let i = 0; i < count; i++) {
    const a = anchors[i];
    const b = anchors[(i + 1) % anchors.length];
    if (!a || !b) continue;
    ctx.bezierCurveTo(a.out.x, a.out.y, b.in.x, b.in.y, b.p.x, b.p.y);
  }
  if (closed && anchors.length > 1) ctx.closePath();
}
