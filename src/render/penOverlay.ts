import type { Anchor } from '../solver/types';
import { tracePath } from './drawPath';
import type { PathContext } from './drawPath';
import type { QuickPenState } from '../tools/quickPen';

/** Canvas subset used by the overlay; a CanvasRenderingContext2D satisfies it. */
export interface PenOverlayContext extends PathContext {
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  save(): void;
  restore(): void;
  setLineDash(segments: number[]): void;
  stroke(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  lineTo(x: number, y: number): void;
}

const ACCENT = '#0d99ff';
const ANCHOR_PX = 6;

/**
 * Draws the Quick Pen overlay in Workspace space (viewport transform already applied):
 * in-progress path, dashed rubber-band preview, highlighted segment, anchors and,
 * with Ctrl/Cmd held, handles. Sizes are divided by `zoom` to stay constant on screen.
 */
export function drawPenOverlay(ctx: PenOverlayContext, state: Readonly<QuickPenState>, zoom: number): void {
  if (state.mode === 'idle' && state.anchors.length === 0) return;
  const px = 1 / zoom;
  ctx.save();
  ctx.lineWidth = px;
  ctx.strokeStyle = ACCENT;

  if (state.mode === 'drawing' && state.anchors.length > 1) {
    ctx.setLineDash([]);
    tracePath(ctx, state.anchors, false);
    ctx.stroke();
  }

  if (state.previewSegments.length > 0) {
    ctx.setLineDash([4 * px, 4 * px]);
    ctx.beginPath();
    for (const s of state.previewSegments) {
      ctx.moveTo(s.p0.x, s.p0.y);
      ctx.bezierCurveTo(s.c1.x, s.c1.y, s.c2.x, s.c2.y, s.p3.x, s.p3.y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const h = state.highlight;
  if (h && state.anchors.length > 1) {
    const n = state.anchors.length;
    const a = state.anchors[h.segIndex];
    const b = state.anchors[(h.segIndex + 1) % n];
    if (a && b) {
      ctx.lineWidth = 3 * px;
      ctx.beginPath();
      ctx.moveTo(a.p.x, a.p.y);
      ctx.bezierCurveTo(a.out.x, a.out.y, b.in.x, b.in.y, b.p.x, b.p.y);
      ctx.stroke();
      ctx.lineWidth = px;
    }
  }

  if (state.showHandles) drawHandles(ctx, state.anchors, px);

  const size = ANCHOR_PX * px;
  state.anchors.forEach((a, i) => {
    const selected = i === state.selectedAnchor;
    ctx.fillStyle = selected ? ACCENT : '#ffffff';
    ctx.fillRect(a.p.x - size / 2, a.p.y - size / 2, size, size);
    ctx.strokeRect(a.p.x - size / 2, a.p.y - size / 2, size, size);
  });
  ctx.restore();
}

function drawHandles(ctx: PenOverlayContext, anchors: readonly Anchor[], px: number): void {
  const size = 4 * px;
  for (const a of anchors) {
    for (const h of [a.in, a.out]) {
      if (h.x === a.p.x && h.y === a.p.y) continue;
      ctx.beginPath();
      ctx.moveTo(a.p.x, a.p.y);
      ctx.lineTo(h.x, h.y);
      ctx.stroke();
      ctx.fillStyle = ACCENT;
      ctx.fillRect(h.x - size / 2, h.y - size / 2, size, size);
    }
  }
}
