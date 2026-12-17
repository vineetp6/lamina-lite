import type { BlendMode, ImageAdjust, Rect } from '../scene/types';

// Pure helpers for blend modes, Adjustments and Crop (Req 20, 21).

export type CompositeOperation = 'source-over' | 'multiply' | 'screen' | 'overlay';

const COMPOSITE: Record<BlendMode, CompositeOperation> = {
  normal: 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay',
};

/** Maps a blend mode to a Canvas globalCompositeOperation (Req 20.1, 20.2). */
export function blendToComposite(mode: BlendMode): CompositeOperation {
  return COMPOSITE[mode] ?? 'source-over';
}

const num = (n: number) => String(Math.round(n * 1e4) / 1e4);

/**
 * Builds a Canvas filter string. Returns 'none' when all values are defaults;
 * otherwise only non-default functions appear, once each (Req 21.2, 21.3).
 */
export function buildFilterString(adjust: ImageAdjust): string {
  const parts: string[] = [];
  if (adjust.brightness !== 1) parts.push(`brightness(${num(adjust.brightness)})`);
  if (adjust.contrast !== 1) parts.push(`contrast(${num(adjust.contrast)})`);
  if (adjust.saturation !== 1) parts.push(`saturate(${num(adjust.saturation)})`);
  if (adjust.blur !== 0) parts.push(`blur(${num(adjust.blur)}px)`);
  return parts.length ? parts.join(' ') : 'none';
}

/** Minimal context needed to draw a (cropped) image. */
export interface ImageDrawContext {
  drawImage(image: unknown, dx: number, dy: number, dw: number, dh: number): void;
  drawImage(image: unknown, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
}

/**
 * Draws an image at the origin. With a crop, only that source rect is drawn, at its own pixel size
 * (Req 21.4). The full asset is untouched.
 */
export function drawImageWithCrop(
  ctx: ImageDrawContext, source: unknown, width: number, height: number, crop: Rect | null,
): void {
  if (!crop) { ctx.drawImage(source, 0, 0, width, height); return; }
  const c = clampCrop(crop, width, height);
  if (c.w <= 0 || c.h <= 0) return;
  ctx.drawImage(source, c.x, c.y, c.w, c.h, 0, 0, c.w, c.h);
}

/** Clamps a crop rectangle fully inside the image bounds (Req 21.5). */
export function clampCrop(rect: Rect, imageW: number, imageH: number): Rect {
  const W = Math.max(0, Number.isFinite(imageW) ? imageW : 0);
  const H = Math.max(0, Number.isFinite(imageH) ? imageH : 0);
  const fin = (n: number) => (Number.isFinite(n) ? n : 0);
  const x0 = Math.min(W, Math.max(0, fin(rect.x)));
  const y0 = Math.min(H, Math.max(0, fin(rect.y)));
  const x1 = Math.min(W, Math.max(x0, fin(rect.x) + Math.max(0, fin(rect.w))));
  const y1 = Math.min(H, Math.max(y0, fin(rect.y) + Math.max(0, fin(rect.h))));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
