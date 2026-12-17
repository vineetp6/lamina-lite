import type { AssetRef } from '../scene/types';

/** Hex SHA-256 of the given bytes. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface AddAssetResult {
  hash: string;
  ref: AssetRef;
  /** True when identical bytes were already stored. */
  deduped: boolean;
}

/**
 * Content-addressed asset store. Each distinct byte content is held once.
 * Metadata lives in `refs` (pass Document.assets to keep them in sync);
 * bytes live in an in-memory map.
 */
export class AssetStore {
  private readonly bytes = new Map<string, Uint8Array>();

  constructor(public readonly refs: Record<string, AssetRef> = {}) {}

  async addAsset(bytes: Uint8Array, mime: string, name?: string): Promise<AddAssetResult> {
    const hash = await sha256Hex(bytes);
    const existing = this.refs[hash];
    if (existing && this.bytes.has(hash)) {
      return { hash, ref: existing, deduped: true };
    }
    // Bytes missing (e.g. refs loaded from a file): attach them without duplicating the ref.
    this.bytes.set(hash, bytes.slice());
    if (existing) return { hash, ref: existing, deduped: false };
    const ref: AssetRef = { hash, mime, ...(name !== undefined ? { name } : {}) };
    this.refs[hash] = ref;
    return { hash, ref, deduped: false };
  }

  /** Attach already-hashed bytes (e.g. from a loaded file) without re-hashing. */
  setBytes(hash: string, bytes: Uint8Array): void {
    this.bytes.set(hash, bytes.slice());
  }

  getBytes(hash: string): Uint8Array | undefined {
    return this.bytes.get(hash);
  }

  has(hash: string): boolean {
    return this.bytes.has(hash) && hash in this.refs;
  }

  get size(): number {
    return Object.keys(this.refs).length;
  }

  /** Remove assets whose hash is not in `referenced`. Returns removed hashes. */
  removeUnreferenced(referenced: Iterable<string>): string[] {
    const keep = new Set(referenced);
    const removed: string[] = [];
    for (const hash of new Set([...Object.keys(this.refs), ...this.bytes.keys()])) {
      if (keep.has(hash)) continue;
      delete this.refs[hash];
      this.bytes.delete(hash);
      removed.push(hash);
    }
    return removed;
  }
}
