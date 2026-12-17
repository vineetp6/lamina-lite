import type { SnapGuide } from '../tools/snapping';

/** Canvas subset used by the snap overlay (fillRect only, so any RenderContext satisfies it). */
export interface SnapOverlayContext {
  fillStyle: unknown;
  globalAlpha: number;
  save(): void;
  restore(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
}

const GUIDE_COLOR = '#ff3b6b';

/**
 * Draws snap guide lines in Workspace space (viewport transform applied), 1 screen pixel wide.
 * The host calls this after the scene while a drag is snapping.
 */
export function drawSnapGuides(ctx: SnapOverlayContext, guides: SnapGuide[], zoom: number): void {
  if (guides.length === 0) return;
  const px = 1 / (zoom > 0 ? zoom : 1);
  ctx.save();
  ctx.fillStyle = GUIDE_COLOR;
  ctx.globalAlpha = 1;
  for (const g of guides) {
    if (g.axis === 'x') ctx.fillRect(g.pos - px / 2, g.from, px, g.to - g.from);
    else ctx.fillRect(g.from, g.pos - px / 2, g.to - g.from, px);
  }
  ctx.restore();
}
