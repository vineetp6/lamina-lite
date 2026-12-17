export interface Viewport {
  panX: number;
  panY: number;
  zoom: number;
}

export interface Point {
  x: number;
  y: number;
}

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 64;

/** Screen = world * zoom + pan. */

export function createViewport(): Viewport {
  return { panX: 0, panY: 0, zoom: 1 };
}

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Translate the workspace by a screen-space delta. */
export function panBy(v: Viewport, dx: number, dy: number): Viewport {
  return { ...v, panX: v.panX + dx, panY: v.panY + dy };
}

/** Multiply zoom by `factor` (clamped), keeping the workspace point under `screenPt` fixed. */
export function zoomAt(v: Viewport, screenPt: Point, factor: number): Viewport {
  const zoom = clampZoom(v.zoom * factor);
  const ratio = zoom / v.zoom;
  return {
    zoom,
    panX: screenPt.x - (screenPt.x - v.panX) * ratio,
    panY: screenPt.y - (screenPt.y - v.panY) * ratio,
  };
}

export function screenToWorld(v: Viewport, p: Point): Point {
  return { x: (p.x - v.panX) / v.zoom, y: (p.y - v.panY) / v.zoom };
}

export function worldToScreen(v: Viewport, p: Point): Point {
  return { x: p.x * v.zoom + v.panX, y: p.y * v.zoom + v.panY };
}
