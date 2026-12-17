import { describe, expect, it } from 'vitest';
import { drawSnapGuides } from '../render/snapOverlay';
import type { Page } from '../scene/types';
import { collectCandidates, snapBox } from './snapping';

const page = (over: Partial<Page> = {}): Page => ({
  id: 'p1', name: 'P', x: 0, y: 0, w: 1000, h: 800,
  grid: { margins: { t: 0, r: 0, b: 0, l: 0 }, columns: 1, gutter: 0 }, ...over,
});

describe('snapping', () => {
  it('snaps left edge to the page edge within 6 screen px', () => {
    const c = collectCandidates([page()], []);
    const r = snapBox({ x: 4, y: 300, w: 50, h: 50 }, c, 1);
    expect(r.dx).toBe(-4);
    expect(r.box.x).toBe(0);
    expect(r.dy).toBe(0);
    expect(r.guides).toHaveLength(1);
    expect(r.guides[0]).toMatchObject({ axis: 'x', pos: 0 });
  });

  it('leaves the position unchanged when nothing is in range', () => {
    const c = collectCandidates([page()], []);
    const box = { x: 100, y: 100, w: 50, h: 50 };
    const r = snapBox(box, c, 1);
    expect(r.box).toEqual(box);
    expect(r.guides).toEqual([]);
  });

  it('scales the threshold with zoom', () => {
    const c = collectCandidates([page()], []);
    expect(snapBox({ x: 4, y: 300, w: 50, h: 50 }, c, 2).dx).toBe(0); // 4 units = 8 px
    expect(snapBox({ x: 2, y: 300, w: 50, h: 50 }, c, 2).dx).toBe(-2);
  });

  it('snaps the center to another object center and picks the nearest candidate', () => {
    const c = collectCandidates([], [{ x: 200, y: 200, w: 100, h: 100 }]);
    const r = snapBox({ x: 223, y: 400, w: 50, h: 50 }, c, 1); // center 248 vs 250, left 223 vs none
    expect(r.dx).toBe(2);
    expect(r.guides[0]).toMatchObject({ axis: 'x', pos: 250 });
  });

  it('snaps to grid column lines', () => {
    const p = page({ grid: { margins: { t: 0, r: 0, b: 0, l: 100 }, columns: 1, gutter: 0 } });
    const r = snapBox({ x: 103, y: 300, w: 50, h: 50 }, collectCandidates([p], []), 1);
    expect(r.box.x).toBe(100);
  });

  it('snaps both axes independently', () => {
    const c = collectCandidates([page()], []);
    const r = snapBox({ x: 3, y: 745, w: 50, h: 50 }, c, 1); // bottom 795 vs 800
    expect(r.dx).toBe(-3);
    expect(r.dy).toBe(5);
    expect(r.guides).toHaveLength(2);
  });

  it('draws guides as thin rects and nothing for none', () => {
    const rects: number[][] = [];
    const ctx = { fillStyle: '', globalAlpha: 1, save() {}, restore() {}, fillRect: (...a: number[]) => rects.push(a) };
    drawSnapGuides(ctx, [], 1);
    expect(rects).toHaveLength(0);
    drawSnapGuides(ctx, [{ axis: 'x', pos: 10, from: 0, to: 100 }], 2);
    expect(rects).toEqual([[9.75, 0, 0.5, 100]]);
  });
});
