import type { History } from '../history/history';
import { identity, multiply, translation } from '../scene/matrix';
import type { SceneStore } from '../scene/store';
import type { Id, ImageObj, Matrix, Vec2 } from '../scene/types';
import { isClipFrame } from '../render/clip';

// Vector clipping masks (Req 19.1-19.4). The frame stays a normal Object in the
// Scene Graph; the image only references it via clipFrameId. Asset bytes are never touched.

export type ClipResult = { ok: true } | { ok: false; error: string };

export interface ClipContext {
  store: SceneStore;
  history: History;
}

function getImage(store: SceneStore, id: Id): ImageObj | null {
  const n = store.get(id);
  return n && 'type' in n && n.type === 'image' ? (n as ImageObj) : null;
}

const fail = (error: string): ClipResult => ({ ok: false, error });
const run = (ctx: ClipContext, label: string, id: Id, set: Record<string, unknown>): ClipResult => {
  try {
    ctx.history.run(label, [{ op: 'update', id, set }]);
    return { ok: true };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'Edit failed');
  }
};

/** Clips an image to a Path or Primitive frame as one Command (Req 19.1). */
export function applyClippingFrame(ctx: ClipContext, imageId: Id, frameId: Id): ClipResult {
  const img = getImage(ctx.store, imageId);
  if (!img) return fail('Target is not an image');
  if (imageId === frameId) return fail('An image cannot clip itself');
  if (!isClipFrame(ctx.store.get(frameId))) return fail('Clipping frame must be a path or shape');
  return run(ctx, 'Apply clipping frame', imageId, { clipFrameId: frameId });
}

/**
 * Releases the clip as one Command (Req 19.4). The image is restored in full as its own
 * Object at the position it was shown, and the frame remains a separate Object.
 */
export function releaseClippingFrame(ctx: ClipContext, imageId: Id): ClipResult {
  const img = getImage(ctx.store, imageId);
  if (!img) return fail('Target is not an image');
  if (img.clipFrameId === null) return fail('Image has no clipping frame');
  return run(ctx, 'Release clipping frame', imageId, {
    clipFrameId: null,
    transform: multiply(img.transform, img.imageTransform),
    imageTransform: identity(),
  });
}

export interface ImageAdjustment {
  /** Pan in the image's local space. */
  dx?: number;
  dy?: number;
  /** Zoom factor, greater than 0. */
  scale?: number;
  /** Rotation in radians. */
  rotate?: number;
  /** Pivot for zoom and rotate, in the image's local space. Defaults to the local origin. */
  pivot?: Vec2;
}

/** Pans, zooms or rotates the image inside its frame via imageTransform; the frame is unchanged (Req 19.2, 19.3). */
export function adjustImageInFrame(ctx: ClipContext, imageId: Id, adj: ImageAdjustment): ClipResult {
  const img = getImage(ctx.store, imageId);
  if (!img) return fail('Target is not an image');
  if (img.clipFrameId === null) return fail('Image has no clipping frame');
  const { dx = 0, dy = 0, scale = 1, rotate = 0, pivot = { x: 0, y: 0 } } = adj;
  if (![dx, dy, scale, rotate, pivot.x, pivot.y].every(Number.isFinite) || scale <= 0) return fail('Invalid adjustment');
  const cos = Math.cos(rotate) * scale;
  const sin = Math.sin(rotate) * scale;
  const rs: Matrix = [cos, sin, -sin, cos, 0, 0];
  let delta = multiply(translation(pivot.x, pivot.y), multiply(rs, translation(-pivot.x, -pivot.y)));
  delta = multiply(translation(dx, dy), delta);
  return run(ctx, 'Adjust image in frame', imageId, { imageTransform: multiply(delta, img.imageTransform) });
}
