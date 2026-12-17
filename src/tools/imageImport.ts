import type { History } from '../history/history';
import type { AssetStore } from '../io/assets';
import { newId } from '../scene/ids';
import { translation } from '../scene/matrix';
import type { SceneStore } from '../scene/store';
import { DEFAULT_IMAGE_ADJUST, type Id, type ImageObj, type Vec2 } from '../scene/types';

// Drag-and-drop image import (Req 18.1, 18.2). No DOM access: decoding is injected.

export const SUPPORTED_IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type SupportedImageMime = (typeof SUPPORTED_IMAGE_MIMES)[number];

export interface ImageFileLike {
  name: string;
  type: string;
  bytes: Uint8Array;
}

export interface ImportContext {
  store: SceneStore;
  history: History;
  assets: AssetStore;
  layerId: Id;
  pageId: Id;
  /** Returns the pixel size of the encoded image. Rejecting means the image is undecodable. */
  decodeSize: (bytes: Uint8Array, mime: string) => Promise<{ width: number; height: number }>;
}

export type ImportResult =
  | { ok: true; node: ImageObj; deduped: boolean }
  | { ok: false; error: string };

const startsWith = (b: Uint8Array, sig: readonly number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, at: number, s: string) => [...s].every((c, i) => b[at + i] === c.charCodeAt(0));

/** Detects PNG, JPEG or WebP from magic bytes. Returns null for anything else. */
export function sniffImageMime(b: Uint8Array): SupportedImageMime | null {
  if (b.length >= 8 && startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (b.length >= 3 && startsWith(b, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (b.length >= 12 && ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return 'image/webp';
  return null;
}

const normalizeMime = (t: string): string => {
  const m = t.toLowerCase();
  return m === 'image/jpg' ? 'image/jpeg' : m;
};

/**
 * Imports a dropped file as an Image Object centered on `dropPoint`, as one Command.
 * Unsupported or undecodable files return an error and leave the Scene Graph unchanged.
 */
export async function importImageFile(file: ImageFileLike, dropPoint: Vec2, ctx: ImportContext): Promise<ImportResult> {
  const declared = normalizeMime(file.type);
  const sniffed = sniffImageMime(file.bytes);
  if (!(SUPPORTED_IMAGE_MIMES as readonly string[]).includes(declared) || sniffed === null || sniffed !== declared) {
    return { ok: false, error: `Unsupported file type: ${file.name || file.type || 'unknown'}. Use PNG, JPG or WebP.` };
  }

  let size: { width: number; height: number };
  try {
    size = await ctx.decodeSize(file.bytes, sniffed);
  } catch {
    return { ok: false, error: `Could not read image: ${file.name}` };
  }
  if (!(size.width > 0) || !(size.height > 0) || !Number.isFinite(size.width) || !Number.isFinite(size.height)) {
    return { ok: false, error: `Could not read image: ${file.name}` };
  }

  const added = await ctx.assets.addAsset(file.bytes, sniffed, file.name);
  const node: ImageObj = {
    id: newId('img'),
    pageId: ctx.pageId,
    transform: translation(dropPoint.x - size.width / 2, dropPoint.y - size.height / 2),
    opacity: 1,
    blend: 'normal',
    type: 'image',
    assetId: added.hash,
    crop: null,
    imageTransform: [1, 0, 0, 1, 0, 0],
    clipFrameId: null,
    adjust: { ...DEFAULT_IMAGE_ADJUST },
  };
  try {
    ctx.history.run('Import image', [
      { op: 'add', node, parentId: ctx.layerId, index: ctx.store.childrenOf(ctx.layerId).length },
    ]);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not add image' };
  }
  return { ok: true, node, deduped: added.deduped };
}
