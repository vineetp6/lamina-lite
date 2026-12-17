import type { Matrix, Vec2, Anchor } from '../scene/types';

/** The subset of CanvasRenderingContext2D the handles overlay needs; easy to fake in tests. */
export interface OverlayContext {
  strokeStyle: unknown;
  fillStyle: unknown;
  lineWidth: number;
  save(): void;
  restore(): void;
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, r: number, start: number, end: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  fill(): void;
  stroke(): void;
}

export interface HandlesOverlayOptions {
  /** Viewport zoom; marker sizes are divided by it so they stay constant on screen. */
  zoom: number;
  /** Index of the anchor to draw highlighted, if any. */
  selectedAnchor?: number | null;
  anchorSize?: number;
  handleRadius?: number;
}

export const ANCHOR_COLOR = '#0a84ff';
export const HANDLE_COLOR = '#0a84ff';

const hasHandle = (a: Anchor, h: Vec2): boolean => h.x !== a.p.x || h.y !== a.p.y;

/**
 * Draws anchors, handle lines and handle knobs of a path (Req 12.2). The context is expected to
 * already carry the viewport transform; `transform` is the path's own matrix into the Workspace.
 * Handles with zero length (corner anchors) are skipped.
 */
export function drawHandlesOverlay(
  ctx: OverlayContext,
  anchors: readonly Anchor[],
  transform: Matrix,
  opts: HandlesOverlayOptions,
): void {
  if (anchors.length === 0) return;
  const zoom = opts.zoom > 0 ? opts.zoom : 1;
  const half = (opts.anchorSize ?? 8) / zoom / 2;
  const radius = (opts.handleRadius ?? 4) / zoom;
  ctx.save();
  ctx.transform(...transform);
  ctx.lineWidth = 1 / zoom;
  ctx.strokeStyle = HANDLE_COLOR;

  ctx.beginPath();
  for (const a of anchors) {
    for (const h of [a.in, a.out]) {
      if (!hasHandle(a, h)) continue;
      ctx.moveTo(a.p.x, a.p.y);
      ctx.lineTo(h.x, h.y);
    }
  }
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  for (const a of anchors) {
    for (const h of [a.in, a.out]) {
      if (!hasHandle(a, h)) continue;
      ctx.beginPath();
      ctx.arc(h.x, h.y, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  anchors.forEach((a, i) => {
    ctx.fillStyle = i === opts.selectedAnchor ? ANCHOR_COLOR : '#ffffff';
    ctx.beginPath();
    ctx.rect(a.p.x - half, a.p.y - half, half * 2, half * 2);
    ctx.fill();
    ctx.stroke();
  });
  ctx.restore();
}
