import { computeGuides } from '../scene/grid';
import type { Page } from '../scene/types';

// Snapping Engine (Req 23.3, 23.4). Pure: no DOM, Canvas or React imports.

export interface SnapRect { x: number; y: number; w: number; h: number }

/** Screen-pixel snap distance. */
export const SNAP_THRESHOLD_PX = 6;

/** A candidate line at `pos` on its axis, spanning `min`..`max` on the other axis. */
export interface SnapLine { pos: number; min: number; max: number }

export interface SnapCandidates {
  /** Vertical lines (constant x). */
  xs: SnapLine[];
  /** Horizontal lines (constant y). */
  ys: SnapLine[];
}

/** A guide line to render: vertical when axis is 'x' (constant x = pos), horizontal when 'y'. */
export interface SnapGuide { axis: 'x' | 'y'; pos: number; from: number; to: number }

export interface SnapResult {
  /** Offset to add to the moving box so it lands on the snapped lines (0 when none in range). */
  dx: number;
  dy: number;
  /** The box after applying dx, dy. */
  box: SnapRect;
  guides: SnapGuide[];
}

/**
 * Collects candidate lines from Page grids (margins, columns, gutters), Page edges and other
 * Objects' edges and centers. `objectRects` are the other Objects' Workspace bounds (excluding the moving ones).
 */
export function collectCandidates(pages: Page[], objectRects: SnapRect[]): SnapCandidates {
  const xs: SnapLine[] = [];
  const ys: SnapLine[] = [];
  for (const p of pages) {
    xs.push({ pos: p.x, min: p.y, max: p.y + p.h }, { pos: p.x + p.w, min: p.y, max: p.y + p.h });
    ys.push({ pos: p.y, min: p.x, max: p.x + p.w }, { pos: p.y + p.h, min: p.x, max: p.x + p.w });
    const g = computeGuides(p);
    const m = g.margin;
    for (const x of [m.x, m.x + m.w, ...g.columnLines, ...g.gutterLines]) xs.push({ pos: x, min: m.y, max: m.y + m.h });
    for (const y of [m.y, m.y + m.h]) ys.push({ pos: y, min: m.x, max: m.x + m.w });
  }
  for (const r of objectRects) {
    for (const x of [r.x, r.x + r.w / 2, r.x + r.w]) xs.push({ pos: x, min: r.y, max: r.y + r.h });
    for (const y of [r.y, r.y + r.h / 2, r.y + r.h]) ys.push({ pos: y, min: r.x, max: r.x + r.w });
  }
  return { xs, ys };
}

interface AxisHit { delta: number; line: SnapLine }

/** Nearest (by distance) candidate to any of the `points`, within `threshold`. Ties keep the first found. */
function nearest(points: number[], lines: SnapLine[], threshold: number): AxisHit | null {
  let best: AxisHit | null = null;
  let bestDist = Infinity;
  for (const pt of points) {
    for (const line of lines) {
      const d = Math.abs(line.pos - pt);
      if (d <= threshold && d < bestDist) {
        bestDist = d;
        best = { delta: line.pos - pt, line };
      }
    }
  }
  return best;
}

/**
 * Snaps a moving bounding box (left, center, right edges and top, middle, bottom edges) to the nearest
 * candidate per axis within 6 screen pixels (6 / zoom Workspace units). Axes are independent; an axis
 * with no candidate in range is unchanged.
 */
export function snapBox(box: SnapRect, candidates: SnapCandidates, zoom: number): SnapResult {
  const threshold = SNAP_THRESHOLD_PX / (Number.isFinite(zoom) && zoom > 0 ? zoom : 1);
  const hx = nearest([box.x, box.x + box.w / 2, box.x + box.w], candidates.xs, threshold);
  const hy = nearest([box.y, box.y + box.h / 2, box.y + box.h], candidates.ys, threshold);
  const dx = hx ? hx.delta : 0;
  const dy = hy ? hy.delta : 0;
  const out: SnapRect = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h };
  const guides: SnapGuide[] = [];
  if (hx) {
    guides.push({ axis: 'x', pos: hx.line.pos, from: Math.min(hx.line.min, out.y), to: Math.max(hx.line.max, out.y + out.h) });
  }
  if (hy) {
    guides.push({ axis: 'y', pos: hy.line.pos, from: Math.min(hy.line.min, out.x), to: Math.max(hy.line.max, out.x + out.w) });
  }
  return { dx, dy, box: out, guides };
}
