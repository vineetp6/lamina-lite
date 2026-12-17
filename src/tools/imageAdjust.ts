import type { History } from '../history/history';
import { clampCrop } from '../render/filters';
import type { SceneStore } from '../scene/store';
import type { BlendMode, Id, ImageAdjust, ImageObj, Rect } from '../scene/types';

// History-based setters for image Adjustments, blend mode and Crop (Req 20, 21).
// Each call is one Command. Crop never touches the asset: the full image is kept (Req 21.4).

export const BLEND_MODES: readonly BlendMode[] = ['normal', 'multiply', 'screen', 'overlay'];

export interface AdjustLimits { min: number; max: number }
export const ADJUST_LIMITS: Record<keyof ImageAdjust, AdjustLimits> = {
  brightness: { min: 0, max: 3 },
  contrast: { min: 0, max: 3 },
  saturation: { min: 0, max: 3 },
  blur: { min: 0, max: 100 },
};

/** Clamps an adjustment value to its slider range. Non-finite input yields the default. */
export function clampAdjust(key: keyof ImageAdjust, value: number): number {
  const { min, max } = ADJUST_LIMITS[key];
  if (!Number.isFinite(value)) return key === 'blur' ? 0 : 1;
  return Math.min(max, Math.max(min, value));
}

function imageOf(store: SceneStore, id: Id): ImageObj {
  const n = store.get(id);
  if (!n || !('type' in n) || n.type !== 'image') throw new Error(`Node ${id} is not an Image`);
  return n as ImageObj;
}

/** Updates some Adjustments on an image as one Command. Returns the stored values. */
export function setAdjustments(history: History, store: SceneStore, id: Id, props: Partial<ImageAdjust>): ImageAdjust {
  const img = imageOf(store, id);
  const next: ImageAdjust = { ...img.adjust };
  for (const k of Object.keys(props) as (keyof ImageAdjust)[]) {
    if (props[k] !== undefined) next[k] = clampAdjust(k, props[k]!);
  }
  history.run('Change adjustments', [{ op: 'update', id, set: { adjust: next } }]);
  return next;
}

/** Sets the blend mode of an Object or Layer as one Command (Req 20.1, 20.2). */
export function setBlendMode(history: History, store: SceneStore, id: Id, mode: BlendMode): void {
  if (!store.get(id)) throw new Error(`Node ${id} not found`);
  if (!BLEND_MODES.includes(mode)) throw new Error(`Unknown blend mode ${mode}`);
  history.run('Change blend mode', [{ op: 'update', id, set: { blend: mode } }]);
}

/**
 * Sets (or clears with null) an image's crop as one Command. The rect is in image pixels and is
 * clamped inside the image (Req 21.4, 21.5). `imageSize` is the natural size of the asset.
 */
export function setCrop(history: History, store: SceneStore, id: Id, rect: Rect | null, imageSize: { width: number; height: number }): Rect | null {
  imageOf(store, id);
  const crop = rect ? clampCrop(rect, imageSize.width, imageSize.height) : null;
  history.run(crop ? 'Crop image' : 'Reset crop', [{ op: 'update', id, set: { crop } }]);
  return crop;
}
