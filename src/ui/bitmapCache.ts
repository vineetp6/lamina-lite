/** Decoded-image cache for the renderer and raster export, keyed by asset hash. Memory only. */
import type { AssetStore } from '../io/assets';
import type { AssetRef } from '../scene/types';
import type { CachedImage, ImageCache } from '../render/renderer';

export class BitmapCache implements ImageCache {
  private readonly images = new Map<string, CachedImage>();
  private readonly loading = new Set<string>();

  get(hash: string): CachedImage | undefined {
    return this.images.get(hash);
  }

  size(hash: string): { width: number; height: number } | undefined {
    const img = this.images.get(hash);
    return img ? { width: img.width, height: img.height } : undefined;
  }

  /** Decodes any assets not yet cached. Calls `onReady` after each new image is available. */
  sync(refs: Record<string, AssetRef>, assets: AssetStore, onReady: () => void): void {
    for (const [hash, ref] of Object.entries(refs)) {
      if (this.images.has(hash) || this.loading.has(hash)) continue;
      const bytes = assets.getBytes(hash);
      if (!bytes) continue;
      this.loading.add(hash);
      createImageBitmap(new Blob([bytes as BlobPart], { type: ref.mime }))
        .then((bmp) => {
          this.images.set(hash, { source: bmp, width: bmp.width, height: bmp.height });
          onReady();
        })
        .catch(() => { /* undecodable: the renderer skips it */ })
        .finally(() => this.loading.delete(hash));
    }
  }

  clear(): void {
    for (const img of this.images.values()) (img.source as ImageBitmap).close?.();
    this.images.clear();
  }
}
