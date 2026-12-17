import { computeGuides, hasGuides } from '../scene/grid';
import type { Page } from '../scene/types';

/** Canvas subset used by the grid overlay (fillRect only, so any RenderContext satisfies it). */
export interface GridOverlayContext {
  fillStyle: unknown;
  globalAlpha: number;
  save(): void;
  restore(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
}

const MARGIN_COLOR = '#0d99ff';
const COLUMN_COLOR = '#ff3b6b';

/**
 * Draws a Page's margin, column and gutter guides in Workspace space (viewport transform applied).
 * Lines are 1 screen pixel wide. Draws nothing for a default grid.
 */
export function drawGridOverlay(ctx: GridOverlayContext, page: Page, zoom: number): void {
  if (!hasGuides(page.grid)) return;
  const g = computeGuides(page);
  const px = 1 / (zoom > 0 ? zoom : 1);
  ctx.save();
  // Column and gutter bands.
  ctx.fillStyle = COLUMN_COLOR;
  ctx.globalAlpha = 0.08;
  for (const c of g.columns) ctx.fillRect(c.x, c.y, c.w, c.h);
  // Margin outline.
  ctx.fillStyle = MARGIN_COLOR;
  ctx.globalAlpha = 0.9;
  const m = g.margin;
  ctx.fillRect(m.x, m.y, m.w, px);
  ctx.fillRect(m.x, m.y + m.h - px, m.w, px);
  ctx.fillRect(m.x, m.y, px, m.h);
  ctx.fillRect(m.x + m.w - px, m.y, px, m.h);
  // Column and gutter edges.
  ctx.fillStyle = COLUMN_COLOR;
  ctx.globalAlpha = 0.6;
  for (const x of g.columnLines) ctx.fillRect(x - px / 2, m.y, px, m.h);
  ctx.restore();
}
