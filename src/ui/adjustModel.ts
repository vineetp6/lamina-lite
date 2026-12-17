import type { History } from '../history/history';
import type { SceneStore } from '../scene/store';
import type { BlendMode, Id, ImageAdjust, ImageObj, Rect } from '../scene/types';
import { ADJUST_LIMITS, setAdjustments, setBlendMode, setCrop } from '../tools/imageAdjust';

// Testable logic behind AdjustPanel.

export type SliderKey = keyof ImageAdjust;
export const SLIDERS: { key: SliderKey; label: string; step: number }[] = [
  { key: 'brightness', label: 'Brightness', step: 0.05 },
  { key: 'contrast', label: 'Contrast', step: 0.05 },
  { key: 'saturation', label: 'Saturation', step: 0.05 },
  { key: 'blur', label: 'Blur', step: 0.5 },
];
export const sliderRange = (key: SliderKey) => ADJUST_LIMITS[key];

export function imageNode(store: SceneStore, id: Id | undefined): ImageObj | null {
  const n = id ? store.get(id) : undefined;
  return n && 'type' in n && n.type === 'image' ? (n as ImageObj) : null;
}

/** Blend mode of any selected object or layer, or null if the id is unknown. */
export function blendOf(store: SceneStore, id: Id | undefined): BlendMode | null {
  const n = id ? (store.get(id) as { blend?: BlendMode } | undefined) : undefined;
  return n?.blend ?? null;
}

export function applySlider(h: History, s: SceneStore, id: Id, key: SliderKey, value: number): ImageAdjust {
  return setAdjustments(h, s, id, { [key]: value });
}

export const applyBlend = setBlendMode;

/** Parses the four crop inputs. Returns null if any is not a number. */
export function parseCropInputs(x: string, y: string, w: string, h: string): Rect | null {
  const v = [x, y, w, h].map((t) => (t.trim() === '' ? NaN : Number(t)));
  return v.every(Number.isFinite) ? { x: v[0]!, y: v[1]!, w: v[2]!, h: v[3]! } : null;
}

/** Applies crop from text inputs. Returns the stored crop, or undefined if input was invalid. */
export function applyCropInputs(
  h: History, s: SceneStore, id: Id, inputs: [string, string, string, string], imageSize: { width: number; height: number },
): Rect | null | undefined {
  const r = parseCropInputs(...inputs);
  return r ? setCrop(h, s, id, r, imageSize) : undefined;
}
